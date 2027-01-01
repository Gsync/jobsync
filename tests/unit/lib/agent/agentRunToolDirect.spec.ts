import { tool, type ModelMessage, type UIMessage, type UIMessageStreamWriter } from "ai";
import { z } from "zod";
import { directCallFor, reasonlessCancelFor, recordToolProgress, runToolDirect } from "@/lib/agent/turn/runToolDirect";
import { buildAddQuestionTool } from "@/lib/agent/tools/addQuestion";
import type { AgentToolName } from "@/lib/agent/registry";
import { AGENT_TOOL_PROGRESS_PART_TYPE, directInvokeParts, heldQuestionInvokeParts, quizInvokeParts, quizSaveInvokeParts } from "@/models/agent.model";

const { bank } = vi.hoisted(() => ({ bank: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() } }));
vi.mock("@/lib/db", () => ({ default: { question: bank } }));

// The tool reports progress, then the turn is cancelled before it returns.
async function runCancelled(toolName: AgentToolName, output: unknown) {
  const chunks: unknown[] = [];
  const writer = { write: (chunk) => chunks.push(chunk), merge: vi.fn(), onError: undefined } as UIMessageStreamWriter;
  const progress = recordToolProgress(writer);
  const controller = new AbortController();
  const tools = {
    [toolName]: tool({
      inputSchema: z.object({}),
      execute: async (_input, { toolCallId }) => {
        progress.writer.write({ type: AGENT_TOOL_PROGRESS_PART_TYPE, id: toolCallId, data: { steps: ["a"] } });
        progress.writer.write({ type: AGENT_TOOL_PROGRESS_PART_TYPE, id: toolCallId, data: { steps: ["a", "save"] } });
        controller.abort();
        return output;
      },
    }),
  };
  const run = await runToolDirect({
    call: { toolName, toolCallId: "c1", input: {} },
    tools, toolApproval: {} as never, writer, lastProgress: progress.lastProgress,
    messages: [], abortSignal: controller.signal, onError: String,
  });
  return { run, chunks };
}

const okReview = { status: "ok", resumeId: "r1", title: "Engineer", scores: {}, body: "Good." };

it("awaits an async approval gate", async () => {
  const execute = vi.fn(async () => ({ created: true }));
  const messages: ModelMessage[] = [{ role: "user", content: "Add this job" }];
  const writer = { write: vi.fn(), merge: vi.fn(), onError: undefined } as UIMessageStreamWriter;
  const result = await runToolDirect({
    call: { toolName: "add_job", toolCallId: "c1", input: {} },
    tools: { add_job: tool({ inputSchema: z.object({}), execute }) },
    toolApproval: { add_job: async () => "user-approval" },
    writer, lastProgress: () => undefined, messages,
    abortSignal: new AbortController().signal, onError: String,
  });

  expect(result).toEqual({ messages });
  expect(execute).not.toHaveBeenCalled();
});

describe("a direct call that returns after cancellation", () => {
  it.each([
    ["add_job", { created: true, jobId: "j1", resolutions: [] }],
    ["add_job", { created: false, duplicateOf: { id: "j0", title: "Engineer", company: "Acme" }, resolutions: [] }],
    ["review_resume", { ...okReview, saved: true }],
    ["add_question", { items: [
      { index: 0, question: "A?", status: "merged", mode: "append" }, { index: 1, question: "B?", status: "failed" },
    ] }],
    ["add_question", { items: [{ index: 0, question: "A?", status: "saved" }] }],
  ] as const)("commits a completed %s write %j", async (toolName, output) => {
    const { run, chunks } = await runCancelled(toolName, output);
    expect(chunks.at(-1)).toEqual({ type: "abort" });
    expect(run.committed).toEqual({
      toolName, toolCallId: "c1", input: {}, output, progress: { steps: ["a", "save"] },
    });
  });

  it.each([
    ["review_resume", { status: "generation_failed", title: "Engineer", reason: "The review stopped." }],
    ["match_job", { ...okReview, saved: false, saveError: "db down" }],
    ["generate_cover_letter", { status: "no_job" }],
    ["start_quiz", { status: "ok", jobTitle: "Engineer", company: "Acme", questionCount: 4, requested: 10 }],
    ["add_job", { created: false, resolutions: [], validationError: "company: Required" }],
    ["add_question", { items: [
      { index: 0, question: "A?", status: "similar" }, { index: 1, question: "B?", status: "exists" },
      { index: 2, question: "C?", status: "invalid" }, { index: 3, question: "D?", status: "skipped" },
    ] }],
  ] as const)("does not commit %s output %j", async (toolName, output) => {
    const { run, chunks } = await runCancelled(toolName, output);
    expect(chunks.at(-1)).toEqual({ type: "abort" });
    expect(run).toEqual({});
  });
});

const deniedTurn = (approval: Record<string, unknown>, extraParts: unknown[] = []) => ({
  id: "m2",
  role: "assistant",
  parts: [
    { type: "step-start" },
    { type: "tool-add_job", toolCallId: "c1", state: "approval-responded",
      input: { company: "Acme", jobTitle: "Eng" }, approval: { id: "a1", ...approval } },
    ...extraParts,
  ],
}) as UIMessage;

describe("reasonlessCancelFor", () => {
  it.each([
    ["no reason", { approved: false }],
    ["an empty reason", { approved: false, reason: "" }],
    ["a whitespace reason", { approved: false, reason: "  \n" }],
  ])("ends the turn for a Cancel with %s", (_label, approval) => {
    expect(reasonlessCancelFor(deniedTurn(approval))).toBe("c1");
  });

  it("leaves a Cancel with a reason to the model", () => {
    expect(reasonlessCancelFor(deniedTurn({ approved: false, reason: "Wrong company" }))).toBeUndefined();
  });

  it("leaves a non-text reason to the model instead of throwing", () => {
    expect(reasonlessCancelFor(deniedTurn({ approved: false, reason: 42 }))).toBeUndefined();
  });

  it("ignores a Confirm", () => {
    expect(reasonlessCancelFor(deniedTurn({ approved: true }))).toBeUndefined();
  });

  it("ignores a step with a second tool call", () => {
    const second = { type: "tool-get_resume", toolCallId: "c2", state: "input-available", input: {} };
    expect(reasonlessCancelFor(deniedTurn({ approved: false }, [second]))).toBeUndefined();
  });

  it("ignores a denial in an earlier step", () => {
    const message = deniedTurn({ approved: false }, [{ type: "step-start" }, { type: "text", text: "ok" }]);
    expect(reasonlessCancelFor(message)).toBeUndefined();
  });

  it("ignores a user message and no message", () => {
    expect(reasonlessCancelFor({ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] })).toBeUndefined();
    expect(reasonlessCancelFor(undefined)).toBeUndefined();
  });
});

describe("a quiz click", () => {
  const callOf = (parts: unknown) => directCallFor({ id: "k1", role: "user", parts } as UIMessage);
  const clickData = (data: Record<string, unknown>) => [{ type: "data-direct-invoke", data: { toolName: "start_quiz", ...data } }];

  it("sends the job beside the tool's input, never inside it", () => {
    expect(quizInvokeParts("5 more questions", { jobId: "job-1", more: true })).toEqual([
      { type: "text", text: "5 more questions" },
      { type: "data-direct-invoke", data: { toolName: "start_quiz", input: {}, jobId: "job-1", more: true } },
    ]);
  });

  it("returns the button's request beside an empty input", () => {
    expect(callOf(quizInvokeParts("5 more questions", { jobId: "job-1", more: true }))).toMatchObject({
      toolName: "start_quiz", input: {}, quiz: { jobId: "job-1", more: true },
    });
  });

  it("leaves the job out when the suggestion names none", () => {
    expect(callOf(directInvokeParts("Technical quiz", "start_quiz"))?.quiz).toEqual({});
  });

  it.each([["empty", ""], ["a number", 7], ["null", null], ["an object", { id: "job-1" }]])(
    "turns a job id that is %s into an empty one, so it never falls back", (_label, jobId) => {
      expect(callOf(clickData({ jobId }))?.quiz).toEqual({ jobId: "" });
    },
  );

  it("ignores a job placed in the input", () => {
    expect(callOf(clickData({ input: { jobId: "job-1", more: true } }))).toMatchObject({ input: {}, quiz: {} });
  });

  it("reads a request for start_quiz only", () => {
    const parts = [{ type: "data-direct-invoke", data: { toolName: "match_job", input: {}, jobId: "job-1", more: true } }];
    expect(callOf(parts)).not.toHaveProperty("quiz");
  });
});

describe("a quiz save click", () => {
  const questions = [{ question: "Why Postgres?", answer: "Joins and constraints." }];
  const clickData = (data: Record<string, unknown>) =>
    ({ id: "k1", role: "user", parts: [{ type: "data-direct-invoke", data }] }) as UIMessage;

  it("marks the held-question shape as coming from a quiz", () => {
    expect(quizSaveInvokeParts("Add 1 to question bank", questions, "click_1")).toEqual([
      { type: "text", text: "Add 1 to question bank" },
      { type: "data-direct-invoke", data: {
        toolName: "add_question", toolCallId: "click_1", input: { questions }, fromQuiz: true,
      } },
    ]);
  });

  it("is read beside the input", () => {
    const call = directCallFor({ id: "k1", role: "user", parts: quizSaveInvokeParts("Add", questions, "click_1") });
    expect(call).toMatchObject({ toolName: "add_question", toolCallId: "click_1", fromQuiz: true });
  });

  it("is not read from the input", () => {
    const input = { questions, fromQuiz: true, similarAsNew: true };
    expect(directCallFor(clickData({ toolName: "add_question", toolCallId: "click_1", input })))
      .not.toHaveProperty("fromQuiz");
  });

  it("is read for add_question only", () => {
    expect(directCallFor(clickData({ toolName: "match_job", input: {}, fromQuiz: true })))
      .not.toHaveProperty("fromQuiz");
  });
});

const POSTGRES = "Why Postgres?";
const appendQuestions = [{ question: POSTGRES, answer: "Joins and constraints.", mergeInto: { questionId: "t", mode: "append" as const } }];
const clickWith = (data: unknown) => ({ id: "k1", role: "user", parts: [
  { type: "text", text: `Append the answer for “${POSTGRES}” to “${POSTGRES}”` },
  { type: "data-direct-invoke", data },
] }) as UIMessage;
const CHOICE_FAILED = "This choice couldn't be applied. Reply with what you'd like to do.";

async function runClick(message: UIMessage) {
  const chunks: any[] = [];
  const writer = { write: (chunk) => chunks.push(chunk), merge: vi.fn(), onError: undefined } as UIMessageStreamWriter;
  const call = directCallFor(message)!;
  const run = await runToolDirect({
    call, tools: { add_question: buildAddQuestionTool({ userId: "user-1", writer }) },
    toolApproval: {} as never, writer, lastProgress: () => undefined,
    messages: [], abortSignal: new AbortController().signal, onError: String,
  });
  return { call, run, chunks };
}

describe("a held-question click", () => {
  beforeEach(() => {
    bank.findMany.mockResolvedValue([
      { id: "t", question: POSTGRES, answer: "<p>Relational integrity.</p>", createdVia: "chat", tags: [] },
    ]);
    bank.update.mockResolvedValue({ id: "t" });
  });

  it("builds readable text beside an add_question direct invoke", () => {
    expect(heldQuestionInvokeParts("Append it", appendQuestions, "click_1")).toEqual([
      { type: "text", text: "Append it" },
      { type: "data-direct-invoke", data: {
        toolName: "add_question", toolCallId: "click_1", input: { questions: appendQuestions },
      } },
    ]);
  });

  it.each(["click_1", "a".repeat(64)])("runs the real tool under the client id %s and appends", async (id) => {
    const { call, run, chunks } = await runClick({
      id: "k1", role: "user", parts: heldQuestionInvokeParts("Append it", appendQuestions, id),
    });
    expect(call.toolCallId).toBe(id);
    // Carried even uncancelled: a disconnect can still land before onEnd
    expect(run.committed).toMatchObject({
      toolName: "add_question", toolCallId: id, output: { items: [{ status: "merged" }] },
    });
    expect(bank.update).toHaveBeenCalledTimes(1);
    expect(chunks).toContainEqual(expect.objectContaining({
      type: "tool-output-available", toolCallId: id,
      output: expect.objectContaining({ items: [expect.objectContaining({ status: "merged", mode: "append" })] }),
    }));
    expect(chunks.at(-1)).toEqual({ type: "finish", finishReason: "stop" });
  });

  const failedChunks = (toolCallId: string) => [
    { type: "start" },
    { type: "tool-input-error", toolCallId, toolName: "add_question", input: {}, errorText: CHOICE_FAILED },
    { type: "finish", finishReason: "error" },
  ];

  it.each([
    ["no questions", { questions: [] }],
    ["21 questions", { questions: Array.from({ length: 21 }, (_, i) => ({ question: `Question number ${i}?` })) }],
    ["a question with no text", { questions: [{ answer: "Joins and constraints." }] }],
    ["no input", undefined],
  ])("ends a click with %s on the fixed error, running nothing", async (_label, input) => {
    const { run, chunks } = await runClick(clickWith({ toolName: "add_question", toolCallId: "click_1", input }));
    expect(run).toEqual({});
    expect(bank.findMany).not.toHaveBeenCalled();
    expect(chunks).toEqual(failedChunks("click_1"));
  });

  it.each([
    ["missing", undefined], ["blank", ""], ["a number", 7], ["65 characters", "a".repeat(65)], ["spaced", "click 1"],
  ])("ends a click whose id is %s on the fixed error under a fresh id", async (_label, toolCallId) => {
    const { call, run, chunks } = await runClick(clickWith({
      toolName: "add_question", toolCallId, input: { questions: appendQuestions },
    }));
    expect(call.toolCallId).not.toBe(toolCallId);
    expect(call.toolCallId).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(run).toEqual({});
    expect(bank.findMany).not.toHaveBeenCalled();
    expect(chunks).toEqual(failedChunks(call.toolCallId));
  });
});
