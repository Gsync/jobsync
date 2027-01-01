import type { QueuedSpan } from "@/lib/telemetry/otlp";
import { queuedSpans } from "./chatTurnHarness";
import { loadTelemetry, mockFetchOk, type TelemetryEnv } from "./helpers";

const ENDPOINT = "http://homelab:5080/api/default";

const writer = { write: () => {} } as any;

function stubStreamText(chunks: string[], finishReason: string) {
  return {
    textStream: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    finishReason: Promise.resolve(finishReason),
    usage: Promise.resolve({
      inputTokens: 7000,
      inputTokenDetails: {},
      outputTokens: 900,
      outputTokenDetails: {},
      totalTokens: 7900,
    }),
  };
}

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, streamText: vi.fn() };
});

describe("agent.nested span", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("records surface, num_ctx, usage and the caller's input sizes", async () => {
    mockFetchOk();
    const { otlp } = await loadTelemetry({ endpoint: ENDPOINT });
    const { streamText } = await import("ai");
    (streamText as any).mockReturnValue(stubStreamText(["a", "b"], "stop"));
    const { runNestedGeneration } = await import("@/lib/agent/steps/nestedGeneration");

    const result = await runNestedGeneration({
      model: {} as any,
      system: "sys",
      prompt: "resume text",
      temperature: 0.3,
      numCtx: 8192,
      timeoutMs: 1000,
      writer,
      toolCallId: "call-1",
      report: () => {},
      guard: { running: false, elapsedMs: 0 },
      label: "review_resume",
      feature: "resume_review",
      surface: "resume.review",
      provider: "ollama",
      modelName: "qwen3.5:9b",
      userId: "user-1",
      attrs: { "jobsync.input.resume_chars": 14500 },
    });

    expect(result).toEqual({ status: "ok", text: "ab" });
    expect(otlp.getTelemetryStats().queuedSpans).toBe(1);
  });

  it("marks an incomplete generation as an error span", async () => {
    mockFetchOk();
    const { otlp } = await loadTelemetry({ endpoint: ENDPOINT });
    const { streamText } = await import("ai");
    (streamText as any).mockReturnValue(stubStreamText(["a"], "length"));
    const { runNestedGeneration } = await import("@/lib/agent/steps/nestedGeneration");

    const result = await runNestedGeneration({
      model: {} as any,
      system: "sys",
      prompt: "p",
      temperature: 0.3,
      numCtx: 8192,
      timeoutMs: 1000,
      writer,
      toolCallId: "call-1",
      report: () => {},
      guard: { running: false, elapsedMs: 0 },
      label: "review_resume",
      feature: "resume_review",
      surface: "resume.review",
      provider: "ollama",
      modelName: "qwen3.5:9b",
      userId: "user-1",
    });

    expect(result).toEqual({ status: "incomplete", finishReason: "length" });
    expect(otlp.getTelemetryStats().queuedSpans).toBe(1);
  });

  it("still records a span when the guard rejects the call as busy", async () => {
    mockFetchOk();
    const { otlp } = await loadTelemetry({ endpoint: ENDPOINT });
    const { runNestedGeneration } = await import("@/lib/agent/steps/nestedGeneration");

    const result = await runNestedGeneration({
      model: {} as any,
      system: "sys",
      prompt: "p",
      temperature: 0.3,
      numCtx: 8192,
      timeoutMs: 1000,
      writer,
      toolCallId: "call-1",
      report: () => {},
      guard: { running: true, elapsedMs: 0 },
      label: "match_job",
      feature: "job_match",
      surface: "job.match",
      provider: "ollama",
      modelName: "qwen3.5:9b",
      userId: "user-1",
    });

    expect(result).toEqual({ status: "busy" });
    expect(otlp.getTelemetryStats().queuedSpans).toBe(1);
  });
});

describe("a generation that is cut off", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function cutOffSpan(env: TelemetryEnv): Promise<QueuedSpan> {
    mockFetchOk();
    await loadTelemetry(env);
    const { streamText } = await import("ai");
    (streamText as any).mockReturnValue(stubStreamText(["partial ", "text"], "length"));
    const { runNestedGeneration } = await import("@/lib/agent/steps/nestedGeneration");
    await runNestedGeneration({
      model: {} as any,
      system: "sys",
      prompt: "p",
      temperature: 0.3,
      numCtx: 8192,
      timeoutMs: 1000,
      writer,
      toolCallId: "call-1",
      report: () => {},
      guard: { running: false, elapsedMs: 0 },
      label: "review_resume",
      feature: "resume_review",
      surface: "resume.review",
      provider: "ollama",
      modelName: "qwen3.5:9b",
      userId: "user-1",
    });
    return queuedSpans(env)[0]!;
  }

  // Recorded before Phoenix got its tokens; this must never change
  it("sends OpenObserve no tokens and no text", async () => {
    const span = await cutOffSpan({ endpoint: ENDPOINT, captureContent: true });
    expect(Object.keys(span.attrs).sort()).toEqual([
      "gen_ai.prompt",
      "gen_ai.request.model",
      "gen_ai.request.temperature",
      "gen_ai.response.finish_reasons",
      "gen_ai.system",
      "jobsync.nested.status",
      "jobsync.ollama.num_ctx",
      "jobsync.surface",
    ]);
  });

  it.each([
    [false, undefined],
    [true, "partial text"],
  ])("sends Phoenix its tokens, and its text only with capture on (%s)", async (captureContent, text) => {
    const { attrs } = await cutOffSpan({ phoenix: "http://homelab:6006", captureContent });
    expect(attrs).toMatchObject({
      "gen_ai.usage.input_tokens": 7000,
      "gen_ai.usage.output_tokens": 900,
      "gen_ai.usage.total_tokens": 7900,
    });
    expect(attrs["gen_ai.completion"]).toBe(text);
    if (!captureContent) expect(JSON.stringify(attrs)).not.toContain("partial text");
  });
});
