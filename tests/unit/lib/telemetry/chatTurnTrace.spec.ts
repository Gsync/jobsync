import { APICallError, simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { encodePhoenixSpan } from "@/lib/telemetry/openInference";
import { AGENT_PASTE_PART_TYPE, directInvokeParts, heldQuestionInvokeParts } from "@/models/agent.model";
import {
  chunkModel, drain, finishPart, hangingModel, queuedSpans, runTurn, textParts, textReply, toolCallReply, unfinishedReply,
} from "./chatTurnHarness";
import { loadTelemetry, mockFetchOk } from "./helpers";

const { preprocessResume, getModel, save, update, createJob, resolveResume, resolveJob, bank, startUsage } = vi.hoisted(() => ({
  bank: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  resolveResume: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ status: "no_resumes" })),
  resolveJob: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ status: "no_job" })),
  preprocessResume: vi.fn(), getModel: vi.fn(),
  save: vi.fn(async (..._args: unknown[]) => ({ success: true, conversationId: "conv-1" })),
  update: vi.fn(), createJob: vi.fn(),
  startUsage: vi.fn(() => ({ markFirstToken: vi.fn(), finish: vi.fn() })),
}));
vi.mock("@/lib/db", () => ({
  default: { question: bank, company: { findFirst: vi.fn(async () => null) } },
}));
vi.mock("@/lib/jobs/createJobFromNames", () => ({ createJobFromNames: createJob }));
vi.mock("@/lib/agent/steps/jobLookup", () => ({
  resolveJobForAgent: resolveJob,
  findChatAddedJobId: () => undefined,
}));
vi.mock("@/lib/agent/steps/resumeLookup", () => ({ resolveResumeForAgent: resolveResume }));
vi.mock("@/lib/ai/tools/preprocessing", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ai/tools/preprocessing")>(),
  preprocessResume,
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "user-1" } }) }));
vi.mock("@/lib/ai/rate-limiter", () => ({ checkRateLimit: () => ({ allowed: true }) }));
vi.mock("@/lib/ai/providers", () => ({ getModel }));
vi.mock("@/lib/ai/aiConfig", () => ({
  resolveAiConfig: async () => ({
    ok: true, config: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: 16384 },
  }),
}));
vi.mock("@/actions/agentChat.actions", () => ({
  getChatConversation: async () => ({ success: true, data: [] }),
  saveChatConversation: save,
  updateChatConversation: update,
}));
vi.mock("@/lib/aiUsage/tracker", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/aiUsage/tracker")>(),
  startAiCall: startUsage,
}));

const OPENOBSERVE = { endpoint: "http://homelab:5080/api/default" };
const PHOENIX = { phoenix: "http://homelab:6006" };

const user = (text: string): UIMessage => ({ id: "u1", role: "user", parts: [{ type: "text", text }] });

// Aborts once the model has sent some text
function abortMidStream() {
  let controller: AbortController | undefined;
  return {
    model: hangingModel(() => controller?.abort()),
    onStart: (started: AbortController) => { controller = started; },
  };
}

const failingModel = (error: Error) => new MockLanguageModelV4({ doStream: async () => { throw error; } });

// The first turn cold-imports the agent graph, slow on the CI agent
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Recorded before Phoenix chat detail existed; these must never change
describe("OpenObserve-only output", () => {
  it("is one turn record for a text answer", async () => {
    const { spans, turn } = await runTurn({ env: OPENOBSERVE, messages: [user("hi")], chunks: [textReply("Hello.")] });
    expect(spans.map((s) => s.name)).toEqual(["agent.chat.turn"]);
    expect(turn.error).toBe(false);
    expect(Object.keys(turn.attrs).sort()).toMatchInlineSnapshot(`
      [
        "gen_ai.request.model",
        "gen_ai.request.temperature",
        "gen_ai.response.finish_reasons",
        "gen_ai.system",
        "gen_ai.usage.input_tokens",
        "gen_ai.usage.output_tokens",
        "gen_ai.usage.total_tokens",
        "jobsync.aborted",
        "jobsync.history_dropped",
        "jobsync.max_step_output_tokens",
        "jobsync.max_step_prompt_tokens",
        "jobsync.message_chars",
        "jobsync.message_count",
        "jobsync.ollama.num_ctx",
        "jobsync.outcome",
        "jobsync.paste_chars",
        "jobsync.prefix_changed",
        "jobsync.shared_prefix_chars",
        "jobsync.surface",
        "jobsync.system_chars",
        "jobsync.tool_chars",
        "jobsync.user_id",
      ]
    `);
  });

  it("is one turn record for a tool call and an answer", async () => {
    const { spans, turn } = await runTurn({
      env: OPENOBSERVE, messages: [user("what is on my resume?")],
      chunks: [toolCallReply("get_resume", {}), textReply("You have no resumes.")],
    });
    expect(resolveResume).toHaveBeenCalledTimes(1);
    expect(spans.map((s) => s.name)).toEqual(["agent.chat.turn"]);
    expect(turn.error).toBe(false);
    expect(Object.keys(turn.attrs).sort()).toMatchInlineSnapshot(`
      [
        "gen_ai.request.model",
        "gen_ai.request.temperature",
        "gen_ai.response.finish_reasons",
        "gen_ai.system",
        "gen_ai.usage.input_tokens",
        "gen_ai.usage.output_tokens",
        "gen_ai.usage.total_tokens",
        "jobsync.aborted",
        "jobsync.history_dropped",
        "jobsync.max_step_output_tokens",
        "jobsync.max_step_prompt_tokens",
        "jobsync.message_chars",
        "jobsync.message_count",
        "jobsync.ollama.num_ctx",
        "jobsync.outcome",
        "jobsync.paste_chars",
        "jobsync.prefix_changed",
        "jobsync.shared_prefix_chars",
        "jobsync.surface",
        "jobsync.system_chars",
        "jobsync.tool",
        "jobsync.tool_chars",
        "jobsync.tool_state",
        "jobsync.user_id",
      ]
    `);
  });

  it("is one turn record without an error for a turn aborted mid-stream", async () => {
    const { spans, turn, stream } = await runTurn({ env: OPENOBSERVE, messages: [user("hi")], ...abortMidStream() });
    expect(stream).toContain("Half an");
    expect(stream).toContain('"type":"abort"');
    expect(spans.map((s) => s.name)).toEqual(["agent.chat.turn"]);
    expect(turn.error).toBe(false);
    expect(Object.keys(turn.attrs).sort()).toMatchInlineSnapshot(`
      [
        "gen_ai.request.model",
        "gen_ai.request.temperature",
        "gen_ai.system",
        "jobsync.aborted",
        "jobsync.history_dropped",
        "jobsync.message_chars",
        "jobsync.message_count",
        "jobsync.ollama.num_ctx",
        "jobsync.outcome",
        "jobsync.paste_chars",
        "jobsync.prefix_changed",
        "jobsync.shared_prefix_chars",
        "jobsync.surface",
        "jobsync.system_chars",
        "jobsync.tool_chars",
        "jobsync.user_id",
      ]
    `);
  });
});

describe("the session id", () => {
  const turnWith = (env: typeof OPENOBSERVE | typeof PHOENIX, conversationId?: string) =>
    runTurn({ env, conversationId, messages: [user("hi")], chunks: [textReply("Hello.")] });

  it("is the conversation's id with Phoenix on", async () => {
    const { turn } = await turnWith(PHOENIX, "conv-1");
    expect(turn.attrs["session.id"]).toBe("conv-1");
  });

  it("reaches the turn from the chat route", async () => {
    mockFetchOk();
    await loadTelemetry(PHOENIX);
    getModel.mockResolvedValueOnce(chunkModel([textReply("Hello.")]));
    const { POST } = await import("@/app/api/ai/chat/route");
    const request = { json: async () => ({ messages: [user("hi")] }), signal: new AbortController().signal };
    const response = await POST(request as Parameters<typeof POST>[0]);
    await drain(response.body!);
    const turn = queuedSpans(PHOENIX).find((s) => s.name === "agent.chat.turn");
    expect(turn?.attrs["session.id"]).toBe("conv-1");
  });

  it("is left out when the conversation could not be saved", async () => {
    const { turn, stream } = await turnWith(PHOENIX);
    expect(turn.attrs).not.toHaveProperty(["session.id"]);
    expect(stream).toContain("Hello.");
  });

  it("is left out with OpenObserve only", async () => {
    const { turn } = await turnWith(OPENOBSERVE, "conv-1");
    expect(turn.attrs).not.toHaveProperty(["session.id"]);
  });
});

const POSTING = "Senior TypeScript engineer needed. ".repeat(60);
const paste: UIMessage = { id: "u1", role: "user", parts: [
  { type: "text", text: "add this job" },
  { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: POSTING, chars: POSTING.length, truncated: false } },
] };
const JOB = { company: "Acme", jobTitle: "Engineer" };
const confirmed = { id: "a1", role: "assistant", parts: [{
  type: "tool-add_job", toolCallId: "c1", state: "approval-responded", input: JOB, approval: { id: "ap1", approved: true },
}] } as UIMessage;
const reviewButton: UIMessage = { id: "u1", role: "user", parts: directInvokeParts("Review", "review_resume", "Engineering") };
const heldClick: UIMessage = { id: "u1", role: "user", parts: heldQuestionInvokeParts(
  "Append", [{ question: "Why Postgres?", answer: "Joins and constraints.", mergeInto: { questionId: "t", mode: "append" } }], "click_1",
) };

function toolSpansOf(spans: Awaited<ReturnType<typeof runTurn>>["spans"]) {
  return spans.filter((s) => s.name.startsWith("agent.tool."));
}

describe("a tool run in Phoenix", () => {
  beforeEach(() => {
    createJob.mockResolvedValue({ created: true, resolutions: [], jobId: "j1" });
    bank.findMany.mockResolvedValue([
      { id: "t", question: "Why Postgres?", answer: "<p>Integrity.</p>", createdVia: "chat", tags: [] },
    ]);
    bank.update.mockResolvedValue({ id: "t" });
  });

  it.each([
    ["the model", "get_resume", { messages: [user("my resume?")], chunks: [toolCallReply("get_resume", {}), textReply("None.")] }],
    ["a button", "review_resume", { messages: [reviewButton] }],
    ["a held-question click", "add_question", { messages: [heldClick] }],
    ["an approval", "add_job", { messages: [paste, confirmed], pastedText: POSTING }],
  ])("started by %s is one span inside the turn", async (_by, name, turnOptions) => {
    const { spans, turn } = await runTurn({ env: PHOENIX, ...turnOptions });
    expect(toolSpansOf(spans)).toEqual([expect.objectContaining({
      name: `agent.tool.${name}`, parentSpanId: turn.spanId, traceId: turn.traceId, error: false,
      attrs: { "tool.name": name },
    })]);
    expect(createJob).toHaveBeenCalledTimes(name === "add_job" ? 1 : 0);
  });

  it("is marked failed when it throws, and the turn still gets the error", async () => {
    const error = new Error("lookup down");
    resolveResume.mockRejectedValueOnce(error);
    const { spans } = await runTurn({
      env: PHOENIX, messages: [user("review it")], chunks: [toolCallReply("review_resume", {})],
    });
    expect(toolSpansOf(spans)).toEqual([expect.objectContaining({ error: true, errorMessage: "lookup down" })]);
    expect(startUsage.mock.results[0]!.value.finish.mock.calls[0][0].error).toBe(error);
  });

  it("is marked failed by its result", async () => {
    resolveResume.mockRejectedValueOnce(new Error("lookup down"));
    const { spans } = await runTurn({
      env: PHOENIX, messages: [user("my resume?")], chunks: [toolCallReply("get_resume", {}), textReply("Sorry.")],
    });
    expect(toolSpansOf(spans)).toEqual([expect.objectContaining({
      error: true, errorMessage: "Reading it failed. Try again, or open it from the Profile page.",
    })]);
  });

  it("holds its generation", async () => {
    resolveResume.mockResolvedValueOnce({ status: "ok", resume: { id: "r1", title: "Engineering" }, source: "named" });
    preprocessResume.mockResolvedValueOnce({ success: true, data: { normalizedText: "Skills: SQL." } });
    const { spans } = await runTurn({ env: PHOENIX, messages: [reviewButton], chunks: [textReply("Good.")] });
    const generation = spans.find((s) => s.name === "agent.nested.review_resume");
    expect(generation?.parentSpanId).toBe(toolSpansOf(spans)[0]?.spanId);
  });

  it("has no span while it waits for approval", async () => {
    const { spans, stream } = await runTurn({
      env: PHOENIX, messages: [paste], pastedText: POSTING, chunks: [toolCallReply("add_job", JOB)],
    });
    expect(stream).toContain('"type":"tool-approval-request"');
    expect(toolSpansOf(spans)).toEqual([]);
  });

  it.each([
    [true, { "tool.name": "get_resume", "input.value": { resumeTitle: "Mine" }, "output.value": { status: "no_resumes" } }],
    [false, { "tool.name": "get_resume" }],
  ])("holds its input and output only with capture on (%s)", async (captureContent, attrs) => {
    const { spans } = await runTurn({
      env: { ...PHOENIX, captureContent }, messages: [user("my resume?")],
      chunks: [toolCallReply("get_resume", { resumeTitle: "Mine" }), textReply("None.")],
    });
    expect(toolSpansOf(spans)[0]?.attrs).toEqual(attrs);
  });
});

describe("a model call in Phoenix", () => {
  type Spans = Awaited<ReturnType<typeof runTurn>>["spans"];
  const modelCalls = (spans: Spans) => spans.filter((s) => s.name === "agent.chat.model_call");
  const totalTokens = (spans: Spans) => spans.map(encodePhoenixSpan)
    .reduce((n, s) => n + Number(s.attributes["llm.token_count.total"] ?? 0), 0);

  it("is one span per call, and the tokens are counted once", async () => {
    const { spans, turn } = await runTurn({
      env: PHOENIX, messages: [user("my resume?")], chunks: [toolCallReply("get_resume", {}), textReply("None.")],
    });
    expect(modelCalls(spans)).toHaveLength(2);
    expect(modelCalls(spans).map((s) => s.parentSpanId)).toEqual([turn.spanId, turn.spanId]);
    expect(totalTokens(spans)).toBe(30);
  });

  it("is failed as stopped when the turn is aborted mid-stream", async () => {
    const { spans } = await runTurn({ env: PHOENIX, messages: [user("hi")], ...abortMidStream() });
    expect(modelCalls(spans)).toEqual([expect.objectContaining({ error: true, errorMessage: "stopped" })]);
  });

  it("is failed as interrupted when the stream has no finish part", async () => {
    const { spans } = await runTurn({ env: PHOENIX, messages: [user("hi")], chunks: [unfinishedReply("Half an")] });
    expect(modelCalls(spans)).toEqual([expect.objectContaining({ error: true, errorMessage: "interrupted" })]);
  });

  it("is failed with the provider's message when the provider throws", async () => {
    const { spans } = await runTurn({ env: PHOENIX, messages: [user("hi")], model: failingModel(new Error("bad key")) });
    expect(modelCalls(spans)).toEqual([expect.objectContaining({ error: true, errorMessage: "bad key" })]);
  });

  it("is two spans when the SDK retries, the first failed", async () => {
    const replies = [
      () => { throw new APICallError({
        message: "busy", url: "http://model", requestBodyValues: {}, statusCode: 503, isRetryable: true,
        responseHeaders: { "retry-after-ms": "1" },
      }); },
      () => simulateReadableStream({ chunks: [{ type: "stream-start" as const, warnings: [] }, ...textReply("Hello.")] }),
    ];
    const model = new MockLanguageModelV4({ doStream: async () => ({ stream: replies.shift()!() }) });
    const { spans } = await runTurn({ env: PHOENIX, messages: [user("hi")], model });
    expect(modelCalls(spans)).toEqual([
      expect.objectContaining({ error: true, errorMessage: "retried" }),
      expect.objectContaining({ error: false }),
    ]);
    expect(totalTokens(spans)).toBe(15);
  });
});

describe("the turn's status in Phoenix", () => {
  const badClick: UIMessage = { id: "u1", role: "user", parts: heldQuestionInvokeParts("Append", [], "click_1") };

  beforeEach(() => {
    bank.findMany.mockResolvedValue([
      { id: "t", question: "Why Postgres?", answer: "<p>Integrity.</p>", createdVia: "chat", tags: [] },
    ]);
    bank.update.mockResolvedValue({ id: "t" });
  });

  it.each([
    ["a text answer", { messages: [user("hi")], chunks: [textReply("Hello.")] }],
    ["a pending approval", { messages: [paste], pastedText: POSTING, chunks: [toolCallReply("add_job", JOB)] }],
    ["a finished button run", { messages: [reviewButton] }],
    ["a good held-question click", { messages: [heldClick] }],
    ["a recovered invalid tool call", {
      messages: [paste], pastedText: POSTING, chunks: [toolCallReply("review_resume", {}), textReply("I can only add it.")],
    }],
  ])("is ok for %s", async (_name, turnOptions) => {
    const { turn } = await runTurn({ env: PHOENIX, ...turnOptions });
    expect(turn.attrs["jobsync.turn.status"]).toBe("ok");
    expect(turn.error).toBe(false);
  });

  it.each([
    ["stopped", "stopped", "an abort", () => ({ messages: [user("hi")], ...abortMidStream() })],
    ["timed_out", "timed_out", "the deadline", () => {
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("late", "TimeoutError")));
      return { messages: [user("hi")], chunks: [textReply("Hello.")] };
    }],
    ["error", "bad key", "a provider that throws", () => ({ messages: [user("hi")], model: failingModel(new Error("bad key")) })],
    ["error", "lookup down", "a button run whose lookup throws", () => {
      resolveResume.mockRejectedValueOnce(new Error("lookup down"));
      return { messages: [reviewButton] };
    }],
    ["error", "error", "a bad held-question click", () => ({ messages: [badClick] })],
    ["error", "content-filter", "a filtered answer", () => ({
      messages: [user("hi")], chunks: [[...textParts("No"), finishPart("content-filter")]],
    })],
    ["truncated", "truncated", "a cut-off answer", () => ({
      messages: [user("hi")], chunks: [[...textParts("Half an"), finishPart("length")]],
    })],
    ["interrupted", "interrupted", "an answer without its finish part", () => ({
      messages: [user("hi")], chunks: [unfinishedReply("Half an")],
    })],
  ])("is %s with the message %s for %s", async (status, message, _name, turnOptions) => {
    const { turn } = await runTurn({ env: PHOENIX, ...turnOptions() });
    expect(turn.attrs["jobsync.turn.status"]).toBe(status);
    expect(turn).toMatchObject({ error: true, errorMessage: message });
  });

  it("is left out with OpenObserve only", async () => {
    const { turn } = await runTurn({ env: OPENOBSERVE, messages: [user("hi")], model: failingModel(new Error("bad key")) });
    expect(turn.attrs).not.toHaveProperty(["jobsync.turn.status"]);
    expect(turn.error).toBe(false);
  });
});

describe("the turn's content in Phoenix", () => {
  const ask = (captureContent: boolean) => runTurn({
    env: { ...PHOENIX, captureContent }, messages: [user("SECRET QUESTION")], chunks: [textReply("SECRET ANSWER")],
  });

  it("is on the turn with capture on", async () => {
    const { turn } = await ask(true);
    expect(turn.attrs).toMatchObject({ "input.value": "SECRET QUESTION", "output.value": "SECRET ANSWER" });
  });

  it("is nowhere with capture off", async () => {
    const { spans, turn } = await ask(false);
    expect(turn.attrs).not.toHaveProperty(["input.value"]);
    expect(turn.attrs).not.toHaveProperty(["output.value"]);
    expect(JSON.stringify(spans)).not.toContain("SECRET");
  });
});

it("a wait for Confirm and its Confirm are two traces in one session", async () => {
  createJob.mockResolvedValue({ created: true, resolutions: [], jobId: "j1" });
  const shared = { env: PHOENIX, conversationId: "conv-1", pastedText: POSTING };
  const asked = await runTurn({ ...shared, messages: [paste], chunks: [toolCallReply("add_job", JOB)] });
  expect(createJob).not.toHaveBeenCalled();
  const ran = await runTurn({ ...shared, messages: [paste, confirmed] });
  expect(createJob).toHaveBeenCalledTimes(1);
  expect([asked.turn.attrs["session.id"], ran.turn.attrs["session.id"]]).toEqual(["conv-1", "conv-1"]);
  expect(ran.turn.traceId).not.toBe(asked.turn.traceId);
});
