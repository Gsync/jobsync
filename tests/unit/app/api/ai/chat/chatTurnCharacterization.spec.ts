import { asSchema, InvalidToolInputError, NoSuchToolError, type ToolSet, type UIMessage } from "ai";
import { numCtxFor } from "@/lib/ai/numCtx";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/ai/chat/route";
import { AGENT_PASTE_PART_TYPE, quizInvokeParts, type QuizRequest } from "@/models/agent.model";
import { APP_CONSTANTS } from "@/lib/constants";
import { repairStringifiedInput } from "@/lib/agent/turn/repairToolInput";
import { stubConsumedPastes } from "@/lib/agent/memory/paste";

const { save, update, load, startUsage, createJob, resolveResume, resolveJob, bank } = vi.hoisted(() => ({
  bank: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  resolveResume: vi.fn(async (..._args: unknown[]) => ({ status: "no_resumes" })),
  resolveJob: vi.fn(async (..._args: unknown[]) => ({ status: "no_job" })),
  save: vi.fn(async (..._args: any[]) => ({ success: true, conversationId: "conv-1" })), update: vi.fn(), load: vi.fn(async () => ({ success: true, data: [] as unknown[] })),
  startUsage: vi.fn(() => ({ markFirstToken: vi.fn(), finish: vi.fn() })), createJob: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ default: { question: bank } }));
vi.mock("@/lib/jobs/createJobFromNames", () => ({ createJobFromNames: createJob }));
vi.mock("@/lib/agent/steps/jobLookup", () => ({
  resolveJobForAgent: resolveJob,
  findChatAddedJobId: () => undefined,
}));
vi.mock("@/lib/agent/steps/resumeLookup", () => ({
  resolveResumeForAgent: resolveResume,
}));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "user-1" } }) }));
vi.mock("@/lib/ai/rate-limiter", () => ({ checkRateLimit: () => ({ allowed: true }) }));
vi.mock("@/lib/ai/providers", () => ({ getModel: async () => ({ id: "fake-model" }) }));
vi.mock("@/lib/ai/aiConfig", () => ({
  resolveAiConfig: async () => ({
    ok: true,
    config: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: numCtxFor("chat") },
  }),
}));
vi.mock("@/actions/agentChat.actions", () => ({
  getChatConversation: load,
  saveChatConversation: save,
  updateChatConversation: update,
}));
vi.mock("@/lib/aiUsage/tracker", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/aiUsage/tracker")>(),
  startAiCall: startUsage,
}));
vi.mock("@/lib/agent/memory/paste.server", async (importOriginal) => {
  const { truncateForModel, ...rest } = await importOriginal<typeof import("@/lib/agent/memory/paste.server")>();
  return { ...rest, truncateForModel: (text: string) => truncateForModel(text, "CHARACTERIZE0001") };
});

type TurnArgs = {
  instructions: string;
  tools: ToolSet;
  messages: unknown[];
  temperature?: number;
  providerOptions: unknown;
  toolApproval?: Record<string, unknown>;
  stopWhen: unknown[];
  repairToolCall?: unknown;
};

const streamText = vi.fn((_args: TurnArgs) => ({ stream: new ReadableStream() }));
type UIStreamArgs = { onError: (error: unknown) => string };
const toUIMessageStream = vi.fn(
  (_args: UIStreamArgs) => new ReadableStream({ start: (controller) => controller.close() }),
);
vi.mock("ai", async (importOriginal) => ({
  ...await importOriginal<typeof import("ai")>(),
  streamText: (args: TurnArgs) => streamText(args),
  toUIMessageStream: (args: UIStreamArgs) => toUIMessageStream(args),
}));

function capture(args: TurnArgs) {
  return {
    instructions: args.instructions,
    tools: Object.entries(args.tools).map(([name, tool]) => ({
      name, description: tool.description, inputSchema: asSchema(tool.inputSchema).jsonSchema,
    })),
    messages: args.messages,
    temperature: args.temperature,
    providerOptions: args.providerOptions,
    toolApprovalKeys: Object.keys(args.toolApproval ?? {}),
    stopWhenCount: args.stopWhen.length,
  };
}

const user = (id: string, text: string) => ({ id, role: "user", parts: [{ type: "text", text }] });
const posting = "Senior TypeScript engineer needed. ".repeat(74).slice(0, 2500);
const paste = {
  id: "u1", role: "user",
  parts: [
    { type: "text", text: "add this job" },
    { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: posting, chars: posting.length, truncated: false } },
  ],
};
const jobsPage = { route: "/dashboard/myjobs" };
const approvalTurn = (approval: { id: string; approved: boolean; reason?: string }) => ({
  pageContext: jobsPage,
  messages: [paste, {
    id: "a1", role: "assistant",
    parts: [{
      type: "tool-add_job", toolCallId: "c1", state: "approval-responded",
      input: { company: "Acme", jobTitle: "Engineer" }, approval,
    }],
  }],
});
const resumeText = "Skills: TypeScript, SQL.";
const turns = {
  plain: {
    pageContext: { route: "/dashboard/myjobs/job-1", jobId: "job-1" },
    messages: [user("u1", "How well do I match this job?")],
  },
  paste: { pageContext: jobsPage, messages: [paste] },
  "tool-history": {
    pageContext: { route: "/dashboard/profile/resume/r1", resumeId: "r1" },
    messages: [
      user("u1", "What skills are on my resume?"),
      {
        id: "a1", role: "assistant",
        parts: [
          { type: "reasoning", text: "Read the open resume." },
          {
            type: "tool-get_resume", toolCallId: "c1", state: "output-available", input: {},
            output: { status: "ok", resumeId: "r1", title: "Engineer", resumeText, chars: resumeText.length, truncated: false, source: "page" },
          },
          { type: "text", text: "Your resume lists TypeScript and SQL." },
        ],
      },
      user("u2", "Which of those are strongest?"),
    ],
  },
  "approval-denied": approvalTurn({ id: "ap1", approved: false, reason: "Wrong company" }),
};

describe("model input for a chat turn", () => {
  it.each(Object.entries(turns))("%s", async (name, body) => {
    const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
      method: "POST", body: JSON.stringify(body),
    }));
    expect(response.status).toBe(200);
    expect(streamText).toHaveBeenCalledTimes(1);
    const turn = capture(streamText.mock.calls[0]![0]);
    if (name === "approval-denied") {
      const messages = JSON.stringify(turn.messages);
      expect(messages).not.toContain("<page-context>");
      expect(messages.split("<<<PASTED_")).toHaveLength(2);
    }
    await expect(JSON.stringify(turn, null, 2)).toMatchFileSnapshot(`./fixtures/chat-turn.${name}.json`);
  });
});

async function postTurn(body: unknown) {
  const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
    method: "POST", body: JSON.stringify(body),
  }));
  expect(response.status).toBe(200);
  return response.text();
}

it.each([true, false])("finishes the confirmed write directly (created=%s)", async (created) => {
  createJob.mockResolvedValue({ created, resolutions: [], jobId: "j1" });
  const stream = await postTurn(approvalTurn({ id: "ap1", approved: true }));
  expect(createJob).toHaveBeenCalledTimes(1);
  expect(streamText).not.toHaveBeenCalled();
  expect(startUsage).not.toHaveBeenCalled();
  expect(stream).toContain('"type":"tool-output-available"');
  expect(save.mock.lastCall?.[0][1]).toMatchObject({
    id: "a1", parts: [{ toolCallId: "c1", state: "output-available", output: { created } }],
  });
});

// Stop, Clear and closing the tab all cancel while the write may be running.
describe("a confirmed write that finishes after cancellation", () => {
  async function startCancelledWrite() {
    let finishWrite!: () => void;
    createJob.mockImplementationOnce((_input, _userId, report: (step: string) => void) => {
      report("resolve");
      return new Promise((resolve) => {
        finishWrite = () => resolve({ created: true, resolutions: [], jobId: "j1" });
      });
    });
    const controller = new AbortController();
    const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
      method: "POST", body: JSON.stringify(approvalTurn({ id: "ap1", approved: true })), signal: controller.signal,
    }));
    await vi.waitFor(() => expect(createJob).toHaveBeenCalledTimes(1));
    return { response, controller, finishWrite };
  }

  function expectRecordedWrite() {
    const saved = update.mock.lastCall?.[0];
    expect(saved[1]).toMatchObject({
      id: "a1", parts: [
        { type: "data-tool-progress", id: "c1", data: { steps: ["resolve"] } },
        { toolCallId: "c1", state: "output-available", output: { created: true } },
      ],
    });
    expect(saved[0].parts[1].data.consumed).toBe(true);
    // Only write-on-receipt upserts, so a Clear in between stays deleted.
    expect(save).toHaveBeenCalledTimes(1);
  }

  it("records the result when the signal aborts mid-write", async () => {
    const { response, controller, finishWrite } = await startCancelledWrite();
    const body = response.text();
    controller.abort();
    finishWrite();
    await body;
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expectRecordedWrite();
  });

  it("records the result when the connection closes mid-write", async () => {
    const { response, controller, finishWrite } = await startCancelledWrite();
    controller.abort();
    const cancelled = response.body!.cancel();
    finishWrite();
    await cancelled;
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expectRecordedWrite();
  });
});

// Stop leaves the browser holding the approval with no result.
it("keeps a result committed after Stop when the next message arrives", async () => {
  const { messages: [, approved] } = approvalTurn({ id: "ap1", approved: true });
  const finished = { ...approved, parts: [{
    ...approved.parts[0], state: "output-available", output: { created: true, resolutions: [], jobId: "j1" },
  }] };
  load.mockResolvedValueOnce({ success: true, data: [paste, finished] });
  await postTurn({ pageContext: jobsPage, messages: [paste, approved, user("u2", "Thanks")] });
  expect(save.mock.calls[0]![0][1]).toEqual(finished);
  expect(createJob).not.toHaveBeenCalled();
  expect(JSON.stringify(streamText.mock.calls[0]![0].messages)).toContain('"type":"tool-result"');
});

it("continues after validation with the executed result in the final tool message", async () => {
  createJob.mockRejectedValue(new Error("write failed"));
  await postTurn(approvalTurn({ id: "ap1", approved: true }));
  expect(createJob).toHaveBeenCalledTimes(1);
  expect(streamText).toHaveBeenCalledTimes(1);
  const messages = streamText.mock.calls[0]![0].messages;
  await expect(JSON.stringify(messages, null, 2)).toMatchFileSnapshot("./fixtures/chat-turn.validation-retry.json");
});

it.each(["review_resume", "match_job", "generate_cover_letter"])("streams the %s picker call directly", async (toolName) => {
  const stream = await postTurn({ messages: [{ id: "pick", role: "user", parts: [
    { type: "text", text: "Use Engineering" },
    { type: "data-direct-invoke", data: { toolName, input: { resumeTitle: "Engineering" } } },
  ] }] });
  expect(streamText).not.toHaveBeenCalled();
  expect(startUsage).not.toHaveBeenCalled();
  expect(stream).toContain('"type":"tool-input-available"');
  expect(stream).toContain('"type":"tool-output-available"');
  expect(save.mock.lastCall?.[0][1].parts).toContainEqual(expect.objectContaining({
    type: `tool-${toolName}`, state: "output-available", input: { resumeTitle: "Engineering" },
  }));
});

const untitledInvoke = (toolName: string) => ({ id: "go", role: "user", parts: [
  { type: "text", text: "Review this" }, { type: "data-direct-invoke", data: { toolName, input: {} } },
] });

it("reviews the page's resume when the direct invoke has no title", async () => {
  await postTurn({
    pageContext: { route: "/dashboard/profile/resume/older", resumeId: "older" },
    messages: [untitledInvoke("review_resume")],
  });
  expect(streamText).not.toHaveBeenCalled();
  expect(resolveResume).toHaveBeenCalledWith("user-1", { title: undefined, pageResumeId: "older" });
});

it.each(["match_job", "generate_cover_letter"])(
  "streams the %s call directly when the invoke has no title", async (toolName) => {
    resolveJob.mockResolvedValueOnce({ status: "ok", job: { id: "job-1", resumeId: null } } as never);
    const stream = await postTurn({
      pageContext: { route: "/dashboard/myjobs/job-1", jobId: "job-1" },
      messages: [untitledInvoke(toolName)],
    });
    expect(streamText).not.toHaveBeenCalled();
    expect(stream).toContain('"type":"tool-output-available"');
    expect(resolveResume).toHaveBeenCalledWith("user-1", expect.objectContaining({ title: undefined }));
  },
);

it.each(["match_job", "generate_cover_letter", "start_quiz"])(
  "returns no_job directly for %s off a job page", async (toolName) => {
    const stream = await postTurn({ messages: [untitledInvoke(toolName)] });
    expect(streamText).not.toHaveBeenCalled();
    expect(stream).toContain('"status":"no_job"');
  },
);

describe("a quiz button", () => {
  const quizClick = (request: QuizRequest) => ({ id: "go", role: "user", parts: quizInvokeParts("Technical quiz", request) });

  it("uses its own job, not the open page's, with no model turn", async () => {
    const stream = await postTurn({
      pageContext: { route: "/dashboard/myjobs/job-1", jobId: "job-1" }, messages: [quizClick({ jobId: "job-9" })],
    });
    expect(streamText).not.toHaveBeenCalled();
    expect(resolveJob.mock.calls).toEqual([["user-1", "job-9"]]);
    expect(stream).toContain('"status":"job_not_found"');
  });

  // The windowed copy the model gets would have dropped this quiz
  it("avoids questions from a quiz the model's history no longer holds", async () => {
    resolveJob.mockResolvedValueOnce({ status: "ok", job: {
      id: "job-9", description: "Build TypeScript services on Postgres. ".repeat(12),
      JobTitle: { label: "Engineer" }, Company: { label: "Acme" },
    } } as never);
    streamText.mockReturnValueOnce({
      textStream: (async function* () {})(), finishReason: Promise.resolve("other"), usage: Promise.resolve(undefined),
    } as never);
    const question = {
      question: "What is a closure?", options: ["a", "b", "c", "d"], correct: 0, explanation: "Because.",
      topic: "JS", difficulty: "Easy", skills: ["JS"],
    };
    const oldQuiz = { id: "a0", role: "assistant", parts: [{ type: "data-quiz", id: "q1", data: {
      job: { id: "job-9", title: "Engineer", company: "Acme" }, target: 10, questions: [question],
    } }, { type: "text", text: "Here is your quiz." }] };
    const later = Array.from({ length: APP_CONSTANTS.AGENT_CHAT_HISTORY_MESSAGES + 5 }, (_, i) => user(`u${i}`, `Message ${i}`));
    await postTurn({ messages: [user("first", "Quiz me"), oldQuiz, ...later, quizClick({ jobId: "job-9", more: true })] });
    const { prompt } = streamText.mock.calls[0]![0] as unknown as { prompt: string };
    expect(prompt).toContain("- What is a closure?");
    expect(prompt).toContain("exactly 5 question blocks");
  });
});

// A direct run has no model step, so its saved message must still replay as a
// tool call and result for the follow-up to discuss.
it("replays a direct run's result to the model on a follow-up", async () => {
  const invoke = untitledInvoke("match_job");
  await postTurn({ messages: [invoke] });
  const [, ran] = save.mock.lastCall![0];
  streamText.mockClear();

  await postTurn({ messages: [invoke, ran, user("u2", "What should I do next?")] });
  expect(streamText).toHaveBeenCalledTimes(1);
  const messages = streamText.mock.calls[0]![0].messages;
  expect(messages.slice(0, 4)).toMatchObject([
    { role: "user", content: [{ type: "text", text: "Review this" }] },
    { role: "assistant", content: [{ type: "tool-call", toolName: "match_job" }] },
    { role: "tool", content: [{
      type: "tool-result", toolName: "match_job",
      output: { type: "json", value: { status: "no_job" } },
    }] },
    { role: "user", content: [{ type: "text", text: "What should I do next?" }] },
  ]);
});

it.each([["add_job", {}], ["get_resume", {}], ["constructor", {}], ["review_resume", { resumeTitle: 7 }], ["review_resume", { resumeTitle: "  " }]])(
  "routes an ineligible picker request through chat (%s)", async (toolName, input) => {
    await postTurn({ messages: [{ id: "pick", role: "user", parts: [
      { type: "text", text: "Use Engineering" }, { type: "data-direct-invoke", data: { toolName, input } },
    ] }] });
    expect(createJob).not.toHaveBeenCalled();
    expect(streamText).toHaveBeenCalledTimes(1);
  },
);

it("leaves an approval whose schema input differs from the confirmed action to the SDK", async () => {
  const approval = { id: "ap1", approved: true, inputSchemaInput: { company: "Other", jobTitle: "Engineer" } };
  await postTurn(approvalTurn(approval));
  expect(createJob).not.toHaveBeenCalled();
  expect(streamText).toHaveBeenCalledTimes(1);
});

it("77441d08: repairs a stringified tool argument in place instead of a retry step", async () => {
  await postTurn(turns.plain);
  expect(streamText.mock.calls[0]![0].repairToolCall).toBe(repairStringifiedInput);
});

// The SDK reports an invalid call twice: as the error, then as its message.
describe("the usage record of a turn", () => {
  const recordedError = () => startUsage.mock.results[0]!.value.finish.mock.calls[0]![0].error;
  const reportOnce = (...errors: unknown[]) => toUIMessageStream.mockImplementationOnce(({ onError }) => {
    errors.forEach(onError);
    return new ReadableStream({ start: (controller) => controller.close() });
  });

  it.each([
    ["an inactive tool", new NoSuchToolError({ toolName: "review_resume", availableTools: ["add_job"] })],
    ["bad input", new InvalidToolInputError({ toolName: "add_job", toolInput: "{", cause: new Error("parse") })],
  ])("is not an error when the model recovers from a call to %s", async (_name, error) => {
    reportOnce(error, error.message);
    await postTurn(turns.paste);
    expect(recordedError()).toBeUndefined();
  });

  it("is an error when a tool throws", async () => {
    const error = new Error("tool failed");
    reportOnce(error);
    await postTurn(turns.paste);
    expect(recordedError()).toBe(error);
  });
});

it("settles the running picker card when a lookup throws", async () => {
  resolveResume.mockRejectedValueOnce(new Error("internal lookup detail"));
  const stream = await postTurn({ messages: [{ id: "u1", role: "user", parts: [
    { type: "text", text: "Review Engineering" },
    { type: "data-direct-invoke", data: { toolName: "review_resume", input: { resumeTitle: "Engineering" } } },
  ] }] });
  expect(stream).not.toContain("internal lookup detail");
  expect(save.mock.lastCall?.[0][1].parts).toContainEqual(expect.objectContaining({
    type: "tool-review_resume", state: "output-error",
  }));
  expect(streamText).not.toHaveBeenCalled();
});

describe("a held-question click", () => {
  const POSTGRES = "Why Postgres?";
  const text = `Append the answer for “${POSTGRES}” to “${POSTGRES}”`;
  const savedRow = (createdVia: string | null) =>
    ({ id: "t", question: POSTGRES, answer: "<p>Relational integrity.</p>", createdVia, tags: [] });
  const choice = (mergeInto: unknown, toolCallId: unknown = "click_1") => ({
    toolName: "add_question", toolCallId,
    input: { questions: [{ question: POSTGRES, answer: "Joins and constraints.", mergeInto }] },
  });
  const click = (data: unknown) => ({ id: "k1", role: "user", parts: [
    { type: "text", text }, { type: "data-direct-invoke", data },
  ] });
  const savedTool = () => save.mock.lastCall![0].at(-1).parts.find((p: { type: string }) => p.type === "tool-add_question");

  beforeEach(() => {
    bank.findMany.mockResolvedValue([savedRow("chat")]);
    bank.update.mockResolvedValue({ id: "t" });
  });

  it("appends once with no model, then replays as history on the next turn", async () => {
    const stream = await postTurn({ messages: [click(choice({ questionId: "t", mode: "append" }))] });
    expect(streamText).not.toHaveBeenCalled();
    expect(startUsage).not.toHaveBeenCalled();
    expect(bank.findMany).toHaveBeenCalledTimes(1);
    expect(bank.update).toHaveBeenCalledTimes(1);
    expect(stream).toContain('"toolCallId":"click_1"');
    const [clicked, ran] = save.mock.lastCall![0];
    expect(clicked.parts[0]).toEqual({ type: "text", text });
    expect(savedTool()).toMatchObject({
      toolCallId: "click_1", state: "output-available",
      output: { items: [{ status: "merged", mode: "append" }] },
    });

    await postTurn({ messages: [clicked, ran, user("u2", "What else is in my bank?")] });
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(streamText.mock.calls[0]![0].messages.slice(0, 4)).toMatchObject([
      { role: "user", content: [{ type: "text", text }] },
      { role: "assistant", content: [{ type: "tool-call", toolName: "add_question", toolCallId: "click_1" }] },
      { role: "tool", content: [{
        type: "tool-result", toolCallId: "click_1",
        output: { type: "json", value: { items: [{ status: "merged" }] } },
      }] },
      { role: "user", content: [{ type: "text", text: "What else is in my bank?" }] },
    ]);
  });

  it("shows a fixed line for a target the bank no longer offers, and writes nothing", async () => {
    await postTurn({ messages: [click(choice({ questionId: "gone", mode: "append" }))] });
    expect(streamText).not.toHaveBeenCalled();
    expect(bank.update).not.toHaveBeenCalled();
    expect(bank.create).not.toHaveBeenCalled();
    expect(savedTool().output.items).toEqual([expect.objectContaining({
      status: "invalid", userFacing: true,
      error: "This saved question changed since the choices were shown. Reply with what to do with it.",
    })]);
  });

  it("keeps a refused Replace's own reason", async () => {
    bank.findMany.mockResolvedValue([savedRow(null)]);
    await postTurn({ messages: [click(choice({ questionId: "t", mode: "replace" }))] });
    expect(bank.update).not.toHaveBeenCalled();
    expect(savedTool().output.items).toEqual([expect.objectContaining({
      status: "invalid", userFacing: true, appendOnly: true,
      error: "Only an answer added below the saved one is allowed for this app-created question.",
    })]);
  });

  it.each([
    ["no questions", { toolName: "add_question", toolCallId: "click_1", input: { questions: [] } }],
    ["21 questions", { toolName: "add_question", toolCallId: "click_1", input: {
      questions: Array.from({ length: 21 }, (_, i) => ({ question: `Question number ${i}?` })),
    } }],
    ["a 65-character id", choice({ questionId: "t", mode: "append" }, "a".repeat(65))],
    ["a spaced id", choice({ questionId: "t", mode: "append" }, "click 1")],
  ])("ends a click with %s on the fixed error card", async (_label, data) => {
    await postTurn({ messages: [click(data)] });
    expect(streamText).not.toHaveBeenCalled();
    expect(startUsage).not.toHaveBeenCalled();
    expect(bank.findMany).not.toHaveBeenCalled();
    expect(savedTool()).toMatchObject({
      state: "output-error", errorText: "This choice couldn't be applied. Reply with what you'd like to do.",
    });
  });

  // Stop, Continue and a lost response all re-send the same click id.
  describe("re-sent after its write", () => {
    const ONCALL = "How do you handle on-call incidents?";
    const ANSWER = "Joins and constraints.";
    type Row = ReturnType<typeof savedRow>;
    let rows: Map<string, Row>;
    const applyUpdate = ({ where, data }: { where: { id: string }; data: { answer: string } }) => {
      rows.set(where.id, { ...rows.get(where.id)!, answer: data.answer });
      return { id: where.id };
    };
    const appended = () => rows.get("t")!.answer.split(ANSWER).length - 1;
    const append = choice({ questionId: "t", mode: "append" });
    const batch = { toolName: "add_question", toolCallId: "click_1", input: { questions: [
      { question: POSTGRES, answer: ANSWER, mergeInto: { questionId: "t", mode: "append" } },
      { question: ONCALL, answer: "Runbooks first.", mergeInto: { questionId: "u", mode: "append" } },
    ] } };
    const chunks = (stream: string) => stream.split("\n")
      .filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)));
    const resultIn = (messages: UIMessage[]) => messages.flatMap(m => m.parts)
      .filter(p => p.type === "tool-add_question") as { toolCallId: string; input: unknown; output: unknown }[];

    beforeEach(() => {
      rows = new Map([
        ["t", savedRow("chat")],
        ["u", { id: "u", question: ONCALL, answer: "<p>Page the owner.</p>", createdVia: "chat", tags: [] }],
      ]);
      bank.findMany.mockImplementation(async () => [...rows.values()].map(row => ({ ...row })));
      bank.update.mockImplementation(async (args) => applyUpdate(args));
    });

    // The mutation lands, then the turn is cancelled before the tool returns.
    async function cancelAfterWrite(data: unknown, close: "abort" | "disconnect" = "abort") {
      let finishWrite!: () => void;
      bank.update.mockImplementationOnce(async (args) => {
        const updated = applyUpdate(args);
        await new Promise<void>((resolve) => { finishWrite = resolve; });
        return updated;
      });
      const controller = new AbortController();
      const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
        method: "POST", body: JSON.stringify({ messages: [click(data)] }), signal: controller.signal,
      }));
      await vi.waitFor(() => expect(bank.update).toHaveBeenCalledTimes(1));
      const body = close === "abort" ? response.text() : undefined;
      controller.abort();
      const cancelled = close === "disconnect" ? response.body!.cancel() : undefined;
      finishWrite();
      await (body ?? cancelled);
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      return update.mock.lastCall![0] as UIMessage[];
    }

    async function expectReplayOf(stored: UIMessage[], data: unknown = append) {
      const [result] = resultIn(stored);
      const reads = bank.findMany.mock.calls.length;
      const writes = bank.update.mock.calls.length;
      save.mockClear();
      update.mockClear();
      load.mockResolvedValueOnce({ success: true, data: stored });
      const stream = await postTurn({ messages: [click(data)] });
      expect(bank.findMany).toHaveBeenCalledTimes(reads);
      expect(bank.update).toHaveBeenCalledTimes(writes);
      expect(streamText).not.toHaveBeenCalled();
      expect(startUsage).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(chunks(stream)).toEqual([
        { type: "start", messageId: stored.at(-1)!.id },
        { type: "tool-input-available", toolCallId: "click_1", toolName: "add_question", input: result!.input },
        { type: "tool-output-available", toolCallId: "click_1", output: result!.output },
        { type: "finish", finishReason: "stop" },
      ]);
    }

    it.each(["abort", "disconnect"] as const)("keeps an Append committed before Stop (%s) and replays it on Continue", async (close) => {
      const stored = await cancelAfterWrite(append, close);
      expect(stored).toHaveLength(2);
      expect(resultIn(stored)).toEqual([expect.objectContaining({
        toolCallId: "click_1", state: "output-available", output: expect.objectContaining({
          items: [expect.objectContaining({ status: "merged", mode: "append" })],
        }),
      })]);
      await expectReplayOf(stored);
      expect(appended()).toBe(1);
    });

    it("keeps an Append committed before Stop when a typed message follows", async () => {
      const stored = await cancelAfterWrite(append);
      const [clicked, ran] = stored;
      const stale = { ...ran!, parts: ran!.parts.map(part => part.type === "tool-add_question"
        ? { type: part.type, toolCallId: "click_1", state: "input-available", input: part.input }
        : part) };
      load.mockResolvedValueOnce({ success: true, data: stored });
      await postTurn({ messages: [clicked, stale, user("u2", "Thanks")] });
      expect(save.mock.lastCall![0][1]).toEqual(ran);
      expect(bank.update).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(streamText.mock.calls[0]![0].messages)).toContain('"type":"tool-result","toolCallId":"click_1"');
      expect(appended()).toBe(1);
    });

    it("records a cancelled write update-only, so a Clear in between stays deleted", async () => {
      await cancelAfterWrite(append);
      expect(save).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledTimes(1);
    });

    it("keeps every item of a partly failed batch and replays it", async () => {
      bank.update.mockImplementation(async (args) => {
        if (args.where.id === "u") throw new Error("db down");
        return applyUpdate(args);
      });
      const stored = await cancelAfterWrite(batch);
      expect((resultIn(stored)[0]!.output as { items: { status: string }[] }).items.map(i => i.status))
        .toEqual(["merged", "failed"]);
      await expectReplayOf(stored, batch);
      expect(appended()).toBe(1);
    });

    it("records a write whose tool returned before the connection closed", async () => {
      const controller = new AbortController();
      const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
        method: "POST", body: JSON.stringify({ messages: [click(append)] }), signal: controller.signal,
      }));
      await vi.waitFor(() => expect(bank.update).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      controller.abort();
      await response.body!.cancel();
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      expect(resultIn(update.mock.lastCall![0])).toEqual([
        expect.objectContaining({ toolCallId: "click_1", state: "output-available" }),
      ]);
    });

    it("replays a finished click whose response the browser never got", async () => {
      await postTurn({ messages: [click(append)] });
      await expectReplayOf(save.mock.lastCall![0]);
      expect(appended()).toBe(1);
    });

    it("runs a click whose stored receipt has no result, once", async () => {
      load.mockResolvedValueOnce({ success: true, data: [click(append)] });
      await postTurn({ messages: [click(append)] });
      expect(bank.update).toHaveBeenCalledTimes(1);
      expect(resultIn(save.mock.lastCall![0])).toHaveLength(1);
      expect(appended()).toBe(1);
    });

    it.each([
      ["another tool's stored result", [click(append), { id: "a1", role: "assistant", parts: [
        { type: "tool-add_job", toolCallId: "click_1", state: "output-available", input: {}, output: { created: true } },
      ] }], [click(append)]],
      ["a result only the browser sent", [], [{ id: "a0", role: "assistant", parts: [
        { type: "tool-add_question", toolCallId: "click_1", state: "output-available", input: {}, output: { items: [] } },
      ] }, click(append)]],
    ])("runs the click despite %s", async (_label, stored, messages) => {
      load.mockResolvedValueOnce({ success: true, data: stored });
      await postTurn({ messages });
      expect(bank.update).toHaveBeenCalledTimes(1);
      expect(appended()).toBe(1);
    });

    it("answers a failed stored read with a retryable error, then replays on Continue", async () => {
      await postTurn({ messages: [click(append)] });
      const stored = save.mock.lastCall![0];
      save.mockClear();
      bank.findMany.mockClear();
      load.mockResolvedValueOnce({ success: false, message: "db down" } as never);
      const response = await POST(new NextRequest("http://localhost/api/ai/chat", {
        method: "POST", body: JSON.stringify({ messages: [click(append)] }),
      }));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Couldn't load your chat to apply this choice. Try again in a moment." });
      expect(bank.findMany).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(streamText).not.toHaveBeenCalled();
      await expectReplayOf(stored);
      expect(appended()).toBe(1);
    });
  });

  // The held turn's add_question consumed the chip, so a click reads no paste.
  it("sees no live paste behind the held turn it answers", async () => {
    const posting = `${POSTGRES} Tell us about your database choices. `.repeat(60);
    const chip = { id: "u0", role: "user", parts: [
      { type: "text", text: "save these" },
      { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: posting, chars: posting.length, truncated: false } },
    ] };
    const held = { id: "a0", role: "assistant", parts: [{ type: "step-start" }, {
      type: "tool-add_question", toolCallId: "c0", state: "output-available", input: { questions: [{ question: POSTGRES }] },
      output: { items: [{ index: 0, question: POSTGRES, status: "exists" }] },
    }] };
    const history = stubConsumedPastes([chip, held] as UIMessage[]);
    await postTurn({ messages: [...history, click(choice({ questionId: "t", mode: "append" }))] });
    expect(bank.update).toHaveBeenCalledTimes(1);
    expect(savedTool().output).not.toHaveProperty("paste");
  });
});
