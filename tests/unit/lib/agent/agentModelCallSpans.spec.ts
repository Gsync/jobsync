import type { LanguageModelCallEndEvent, LanguageModelCallStartEvent } from "ai";
import { queuedSpans } from "../telemetry/chatTurnHarness";
import { loadTelemetry, mockFetchOk, type TelemetryEnv } from "../telemetry/helpers";

const PHOENIX = { phoenix: "http://homelab:6006" };

const startEvent = {
  instructions: "SYSTEM", messages: [{ role: "user", content: "hi" }],
} as unknown as LanguageModelCallStartEvent;

const endEvent = (finishReason = "tool-calls") => ({
  finishReason,
  usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  content: [
    { type: "text", text: "Let me " },
    { type: "text", text: "look." },
    { type: "tool-call", toolCallId: "c1", toolName: "get_resume", input: { a: 1 } },
  ],
}) as unknown as LanguageModelCallEndEvent;

async function setUp(env: TelemetryEnv = PHOENIX) {
  mockFetchOk();
  const { span } = await loadTelemetry(env);
  const { traceModelCalls } = await import("@/lib/agent/turn/modelCallSpans");
  const turn = span.startSpan("agent.chat.turn");
  const calls = traceModelCalls(turn, { provider: "ollama", model: "qwen3.5:9b", temperature: 0.1, numCtx: 16384 });
  return { turn, calls, spans: () => queuedSpans(env) };
}

describe("traceModelCalls", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("records usage and the finish reason inside the turn", async () => {
    const { turn, calls, spans } = await setUp();
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallEnd!(endEvent());
    expect(spans()).toEqual([expect.objectContaining({
      name: "agent.chat.model_call", parentSpanId: turn.spanId, traceId: turn.traceId, error: false,
      attrs: {
        "gen_ai.system": "ollama",
        "gen_ai.request.model": "qwen3.5:9b",
        "gen_ai.request.temperature": 0.1,
        "jobsync.ollama.num_ctx": 16384,
        "jobsync.surface": "agent.chat",
        "gen_ai.usage.input_tokens": 10,
        "gen_ai.usage.output_tokens": 5,
        "gen_ai.usage.total_tokens": 15,
        "gen_ai.response.finish_reasons": "tool-calls",
      },
    })]);
  });

  it("records the messages, text and tool calls with capture on", async () => {
    const { calls, spans } = await setUp({ ...PHOENIX, captureContent: true });
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallEnd!(endEvent());
    expect(spans()[0]!.attrs).toMatchObject({
      "gen_ai.prompt": { system: "SYSTEM", prompt: [{ role: "user", content: "hi" }] },
      "gen_ai.completion": "Let me look.",
      "gen_ai.response.tool_calls": [expect.objectContaining({ toolName: "get_resume", input: { a: 1 } })],
    });
  });

  it("marks a call that finished with an error as failed", async () => {
    const { calls, spans } = await setUp();
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallEnd!(endEvent("error"));
    expect(spans()).toEqual([expect.objectContaining({ error: true, errorMessage: "error" })]);
  });

  it("closes the first call as failed when a retry starts", async () => {
    const { calls, spans } = await setUp();
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallEnd!(endEvent());
    const [first, second] = spans();
    expect(spans()).toHaveLength(2);
    expect(first).toMatchObject({ error: true, errorMessage: "retried" });
    expect(first!.attrs).not.toHaveProperty(["gen_ai.usage.total_tokens"]);
    expect(second).toMatchObject({ error: false, attrs: { "gen_ai.usage.total_tokens": 15 } });
  });

  it.each([
    ["a thrown error", new Error("boom"), "boom"],
    ["a status word", "stopped", "stopped"],
  ])("endOpen closes an unfinished call with %s", async (_name, failure, message) => {
    const { calls, spans } = await setUp();
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    calls.endOpen(failure);
    expect(spans()).toEqual([expect.objectContaining({ error: true, errorMessage: message })]);
  });

  it("endOpen does nothing when no call is open", async () => {
    const { calls, spans } = await setUp();
    calls.endOpen("ok");
    await calls.callbacks.onLanguageModelCallStart!(startEvent);
    await calls.callbacks.onLanguageModelCallEnd!(endEvent());
    calls.endOpen("ok");
    expect(spans()).toEqual([expect.objectContaining({ error: false })]);
  });

  it("returns no callbacks with Phoenix off", async () => {
    const { calls, spans } = await setUp({ endpoint: "http://homelab:5080/api/default" });
    expect(calls.callbacks).toEqual({});
    calls.endOpen("stopped");
    expect(spans()).toEqual([]);
  });
});
