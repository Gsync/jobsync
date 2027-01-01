import { buildAgentTools } from "@/lib/agent/tools";
import { buildStartQuizTool } from "@/lib/agent/tools/startQuiz";
import { resolveJobForAgent } from "@/lib/agent/steps/jobLookup";
import { TECHNICAL_QUIZ_SYSTEM_PROMPT } from "@/lib/ai/prompts/technical-quiz";
import { APP_CONSTANTS, TEMPERATURES } from "@/lib/constants";
import type { QuizPartData } from "@/models/quiz.model";

vi.mock("@/lib/agent/steps/jobLookup", () => ({ resolveJobForAgent: vi.fn() }));

const startAiCall = vi.fn((..._args: unknown[]) => ({ markFirstToken: vi.fn(), finish: vi.fn() }));
vi.mock("@/lib/aiUsage/tracker", () => ({ startAiCall: (...args: unknown[]) => startAiCall(...args) }));

const streamText = vi.fn();
vi.mock("ai", async (importOriginal) => ({
  ...await importOriginal<typeof import("ai")>(),
  streamText: (...args: unknown[]) => streamText(...args),
}));

const findJob = resolveJobForAgent as unknown as ReturnType<typeof vi.fn>;
const writer = { write: vi.fn(), merge: vi.fn(), onError: undefined };

const DESCRIPTION = "Build and run TypeScript services on Postgres. ".repeat(10).trim();
const job = (over = {}) => ({
  status: "ok",
  job: {
    id: "job-1", description: DESCRIPTION,
    JobTitle: { label: "Backend Engineer" }, Company: { label: "Acme" }, ...over,
  },
});

const ask = (n: number) => `What is thing number ${n}?`;
const block = (n: number) => `### Question
Topic: Things
Difficulty: Easy
Skills: Testing
Question: ${ask(n)}
Options:
- A) first
- B) second
- C) third
- D) fourth
Explanation: It follows from the definition.
Correct: B
`;
const blocks = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => block(from + i));

// Getters, so a rejection exists only once awaited
function streamOf(chunks: string[], end: { reason?: string; error?: Error; wait?: () => void } = {}) {
  return {
    textStream: (async function* () {
      yield* chunks;
      end.wait?.();
    })(),
    get finishReason() {
      return end.error ? Promise.reject(end.error) : Promise.resolve(end.reason ?? "stop");
    },
    get usage() {
      return Promise.resolve(undefined);
    },
  };
}
const streams = (...results: ReturnType<typeof streamOf>[]) =>
  results.forEach((result) => streamText.mockReturnValueOnce(result));

const ctx = (over = {}) => ({
  userId: "session-user",
  pageJobId: "job-1",
  askedFor: vi.fn((): string[] => []),
  model: { id: "fake-model" } as any,
  provider: "ollama",
  modelName: "qwen3.5:9b",
  writer: writer as any,
  guard: { running: false, elapsedMs: 0 },
  ...over,
});
const run = (context: any = ctx(), { input = {}, abortSignal }: { input?: unknown; abortSignal?: AbortSignal } = {}): Promise<any> =>
  (buildStartQuizTool(context) as any).execute(input, { toolCallId: "call-1", messages: [], abortSignal });

const written = (type: string) => writer.write.mock.calls.map(([part]) => part).filter((part) => part.type === type);
const quizzes = () => written("data-quiz").map((part) => part.data as QuizPartData);
const lastTexts = () => quizzes().at(-1)!.questions.map((question) => question.question);
const promptOf = (call: number): string => streamText.mock.calls[call][0].prompt;
const asked = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ask(from + i));

describe("start_quiz agent tool", () => {
  beforeEach(() => {
    streamText.mockReset();
    findJob.mockResolvedValue(job());
  });
  afterEach(() => vi.useRealTimers());

  it("is built with the open page's job", async () => {
    findJob.mockResolvedValue({ status: "no_job" });
    const tools = buildAgentTools({ ...ctx(), nestedGuard: ctx().guard, pageContext: { jobId: "job-7" }, quizAsked: () => [] } as any);
    await (tools.start_quiz as any).execute({}, { toolCallId: "call-1", messages: [] });
    expect(findJob).toHaveBeenCalledWith("session-user", "job-7");
  });

  it("returns ten questions from one AI call, with none of their text in the result", async () => {
    streams(streamOf(blocks(1, 10)));
    const result = await run();
    expect(result).toEqual({
      status: "ok", jobTitle: "Backend Engineer", company: "Acme", questionCount: 10, requested: 10,
    });
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(lastTexts()).toEqual(asked(1, 10));
  });

  it("writes the job before any question, then one more question each time", async () => {
    streams(streamOf(blocks(1, 10)));
    await run();
    expect(quizzes()[0]).toEqual({
      job: { id: "job-1", title: "Backend Engineer", company: "Acme" }, target: 10, questions: [],
    });
    expect(quizzes().map((quiz) => quiz.questions.length)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(written("data-quiz").every((part) => part.id === "call-1" && !part.transient)).toBe(true);
    expect(written("data-nested-stream")).toEqual([]);
  });

  it("sends the prompt, the wrapped posting and the chat's context size", async () => {
    streams(streamOf(blocks(1, 10)));
    await run();
    const args = streamText.mock.calls[0][0];
    expect(args.instructions).toBe(TECHNICAL_QUIZ_SYSTEM_PROMPT);
    expect(args.temperature).toBe(TEMPERATURES.ANALYSIS);
    expect(args.providerOptions.ollama.options.num_ctx).toBe(APP_CONSTANTS.AGENT_CHAT_NUM_CTX);
    expect(args.tools).toBeUndefined();
    expect(args.prompt).toMatch(/<<<JOB_POSTING_\w+>>>\nBuild and run TypeScript/);
    expect(args.prompt).toContain("exactly 10 question blocks");
  });

  it("ignores a userId and jobId in the model's input", async () => {
    streams(streamOf(blocks(1, 10)));
    await run(ctx(), { input: { userId: "attacker", jobId: "someone-elses-job", more: true } });
    expect(findJob.mock.calls).toEqual([["session-user", "job-1"]]);
    expect(quizzes()[0].target).toBe(10);
  });

  it("uses the button's job instead of the open page's", async () => {
    streams(streamOf(blocks(1, 10)));
    await run(ctx({ request: { jobId: "job-9" } }));
    expect(findJob.mock.calls).toEqual([["session-user", "job-9"]]);
  });

  it.each([
    ["no_job", { pageJobId: undefined }, job()],
    ["job_not_found", {}, { status: "no_job" }],
    ["no_description", {}, job({ description: "N/A" })],
    ["description_too_long", {}, job({ description: "word ".repeat(APP_CONSTANTS.QUIZ_DESCRIPTION_MAX_CHARS) })],
  ])("returns %s without an AI call or a quiz", async (status, over, lookup) => {
    findJob.mockResolvedValue(lookup);
    expect((await run(ctx(over))).status).toBe(status);
    expect(streamText).not.toHaveBeenCalled();
    expect(quizzes()).toEqual([]);
  });

  it("asks a second call for exactly the missing three, listing the seven already asked", async () => {
    streams(streamOf(blocks(1, 7)), streamOf(blocks(8, 10)));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 10 });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(promptOf(1)).toContain("exactly 3 question blocks");
    for (const text of asked(1, 7)) expect(promptOf(1)).toContain(`- ${text}`);
    expect(lastTexts()).toEqual(asked(1, 10));
  });

  it("makes no third call when the second also falls short", async () => {
    streams(streamOf(blocks(1, 7)), streamOf(blocks(8, 8)));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 8, requested: 10 });
    expect(streamText).toHaveBeenCalledTimes(2);
  });

  it("avoids the questions this job's earlier quizzes used", async () => {
    streams(streamOf(blocks(1, 10)), streamOf(blocks(11, 11)));
    const askedFor = vi.fn(() => [ask(1)]);
    await run(ctx({ askedFor }));
    expect(askedFor).toHaveBeenCalledWith("job-1");
    expect(promptOf(0)).toContain(`- ${ask(1)}`);
    expect(promptOf(1)).toContain(`- ${ask(1)}`);
    expect(lastTexts()).toEqual(asked(2, 11));
  });

  it("lists only the newest earlier questions, but still drops a repeat of an older one", async () => {
    streams(streamOf([block(1), ...blocks(41, 50)]));
    await run(ctx({ askedFor: () => asked(1, 40) }));
    expect(promptOf(0).match(/- What is thing number/g)).toHaveLength(30);
    expect(promptOf(0)).toContain(`- ${ask(40)}`);
    expect(promptOf(0)).not.toContain(`- ${ask(10)}`);
    expect(lastTexts()).toEqual(asked(41, 50));
  });

  it("gives the second call only what is left of the time limit", async () => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(AbortSignal, "timeout");
    streams(streamOf(blocks(1, 7), { wait: () => vi.advanceTimersByTime(100_000) }), streamOf(blocks(8, 10)));
    await run();
    expect(timeout.mock.calls).toEqual([[240_000], [140_000]]);
    timeout.mockRestore();
  });

  it("makes no second call when no time is left", async () => {
    vi.useFakeTimers();
    streams(streamOf(blocks(1, 7), { wait: () => vi.advanceTimersByTime(240_000) }));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 7 });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("makes a second call after a length cutoff, without joining the cut question to it", async () => {
    streams(streamOf([...blocks(1, 6), block(7).slice(0, 90)], { reason: "length" }), streamOf(blocks(8, 11)));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 10 });
    expect(promptOf(1)).toContain("exactly 4 question blocks");
    expect(lastTexts()).toEqual([...asked(1, 6), ...asked(8, 11)]);
  });

  it.each(["error", "other"])("makes no second call when the first ends with %s", async (reason) => {
    streams(streamOf(blocks(1, 6), { reason }));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 6, requested: 10 });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("makes no second call after a provider error", async () => {
    streams(streamOf(blocks(1, 6), { error: new Error("connect ECONNREFUSED 127.0.0.1:11434") }));
    expect(await run()).toMatchObject({ status: "ok", questionCount: 6 });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("makes no second call when the user stopped the first", async () => {
    const controller = new AbortController();
    streams(streamOf(blocks(1, 6), { wait: () => controller.abort(), error: new Error("aborted") }));
    await run(ctx(), { abortSignal: controller.signal });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("makes no second call when Stop lands just after the first finished", async () => {
    const controller = new AbortController();
    streams(streamOf(blocks(1, 6), { wait: () => controller.abort() }));
    await run(ctx(), { abortSignal: controller.signal });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("keeps the finished questions when Stop lands during the second call", async () => {
    const controller = new AbortController();
    streams(
      streamOf(blocks(1, 7)),
      streamOf(blocks(8, 8), { wait: () => controller.abort(), error: new Error("aborted") }),
    );
    expect(await run(ctx(), { abortSignal: controller.signal })).toMatchObject({ status: "ok", questionCount: 8 });
    expect(streamText).toHaveBeenCalledTimes(2);
    expect(lastTexts()).toEqual(asked(1, 8));
  });

  it("makes no AI call while another generation is running", async () => {
    const result = await run(ctx({ guard: { running: true, elapsedMs: 0 } }));
    expect(result).toMatchObject({ status: "generation_failed", busy: true });
    expect(streamText).not.toHaveBeenCalled();
    expect(written("data-tool-progress").at(-1).data.steps).toEqual(["job"]);
  });

  describe("when the time limit fires", () => {
    beforeEach(() => void vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort()));
    afterEach(() => vi.mocked(AbortSignal.timeout).mockRestore());

    it("keeps the four questions that arrived", async () => {
      streams(streamOf(blocks(1, 4), { error: new Error("timed out") }));
      expect(await run()).toMatchObject({ status: "ok", questionCount: 4 });
      expect(streamText).toHaveBeenCalledTimes(1);
    });

    it("reports a timeout when none arrived", async () => {
      streams(streamOf([], { error: new Error("timed out") }));
      expect(await run()).toMatchObject({ status: "generation_failed", timedOut: true });
    });
  });

  it("fails with fixed text when neither call gives a usable question", async () => {
    streams(streamOf(["Sorry, no questions."]), streamOf([], { error: new Error("connect ECONNREFUSED 127.0.0.1") }));
    const result = await run();
    expect(result).toEqual({ status: "generation_failed", jobTitle: "Backend Engineer", reason: expect.any(String) });
    expect(JSON.stringify(result)).not.toContain("ECONNREFUSED");
    expect(streamText).toHaveBeenCalledTimes(2);
  });

  it("writes five questions for a 5 more set", async () => {
    streams(streamOf(blocks(1, 5)));
    expect(await run(ctx({ request: { jobId: "job-1", more: true } }))).toMatchObject({ questionCount: 5, requested: 5 });
    expect(promptOf(0)).toContain("exactly 5 question blocks");
    expect(quizzes()[0].target).toBe(5);
  });

  it("records each call as a technical quiz", async () => {
    streams(streamOf(blocks(1, 7)), streamOf(blocks(8, 10)));
    await run();
    expect(startAiCall.mock.calls.map(([start]) => start)).toEqual([
      expect.objectContaining({ userId: "session-user", feature: "technical_quiz" }),
      expect.objectContaining({ userId: "session-user", feature: "technical_quiz" }),
    ]);
  });

  it("reports the writing step once across both calls", async () => {
    streams(streamOf(blocks(1, 7)), streamOf(blocks(8, 10)));
    await run();
    expect(written("data-tool-progress").at(-1).data.steps).toEqual(["job", "generate"]);
  });
});
