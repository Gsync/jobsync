import { Chat } from "@ai-sdk/react";
import {
  isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type ToolUIPart, type UIMessage,
} from "ai";
import { getDemoAiTargets } from "@/actions/demo.actions";
import { getJobDetails } from "@/actions/job.actions";
import { getDefaultResumeId, getResumeById } from "@/actions/profile.actions";
import { AGENT_SUGGESTIONS } from "@/lib/agent/suggestions";
import { DEMO_QUIZ_JOB_URL, DEMO_QUIZ_QUESTIONS } from "@/lib/demo/chat/quiz";
import { SAMPLE_JOB_INPUT, SAMPLE_POSTING, SAMPLE_QUESTION } from "@/lib/demo/chat/samples";
import { DemoChatTransport } from "@/lib/demo/chat/transport";
import { quizPartOf } from "@/lib/quiz/parts";
import { AgentAddJobPasteTurnSchema, AgentAddQuestionSchema } from "@/models/agent.schema";
import {
  AGENT_NESTED_STREAM_PART_TYPE, AGENT_PASTE_PART_TYPE, DEMO_SUGGESTIONS_PART_TYPE, directInvokeParts,
  quizInvokeParts, quizSaveInvokeParts,
} from "@/models/agent.model";
import { QUIZ_PART_TYPE, type QuizPartData } from "@/models/quiz.model";

vi.mock("@/actions/demo.actions", () => ({ getDemoAiTargets: vi.fn() }));
vi.mock("@/actions/job.actions", () => ({ getJobDetails: vi.fn() }));
vi.mock("@/actions/profile.actions", () => ({ getDefaultResumeId: vi.fn(), getResumeById: vi.fn() }));

const matched = (id: string, title: string, body: string) => ({
  id,
  JobTitle: { label: title },
  Company: { label: "Acme" },
  resumeId: "r1",
  Resume: { id: "r1", title: "Full Stack" },
  matchData: JSON.stringify({
    matchScore: 81, recommendation: "strong match", body, resumeId: "r1", resumeTitle: "Full Stack", analyzed: true,
  }),
  CoverLetter: { id: `cl-${id}`, title: `Letter for ${title}`, content: `<p>Dear team,</p><p>I am the ${title}.<br>Sam</p>` },
});
const JOBS: Record<string, unknown> = {
  j1: matched("j1", "Developer", "## Summary\nA strong fit for the portal team."),
  j2: matched("j2", "Analyst", "## Summary\nA weaker fit for the data team."),
  quiz: { ...matched("quiz", "Full Stack Developer", ""), jobUrl: DEMO_QUIZ_JOB_URL },
  bare: { ...matched("bare", "Tester", ""), matchData: null, CoverLetter: null },
  prerank: { ...matched("prerank", "Tester", ""), matchData: JSON.stringify({ prerankScore: 3, analyzed: false }) },
};
const review = (body: string) =>
  JSON.stringify({ overall: 82, impact: 85, clarity: 80, atsCompatibility: 84, body });
const RESUMES: Record<string, unknown> = {
  r1: { id: "r1", title: "Full Stack", reviewData: review("## Summary\nThe default resume.") },
  r2: { id: "r2", title: "Frontend", reviewData: review("## Summary\nThe open resume.") },
  r3: { id: "r3", title: "Backend", reviewData: null },
};
const TARGETS = {
  match: { id: "j1", label: "Developer at Acme" },
  coverLetter: { id: "j2", label: "Analyst at Acme" },
  review: { id: "r1", label: "Full Stack" },
  quiz: { id: "quiz", label: "Full Stack Developer at Acme" },
};
const jobLink = (target: { id: string; label: string }) =>
  ({ kind: "link", label: target.label, href: `/dashboard/myjobs/${target.id}` });

function openChat(pathname = "/dashboard", delayMs = 0) {
  vi.stubGlobal("window", { location: { pathname } });
  const transport = new DemoChatTransport({ delayMs });
  const send = vi.spyOn(transport, "sendMessages");
  const streamed: string[] = [];
  const quizSizes: number[] = [];
  const chat = new Chat<UIMessage>({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onData: (part) => {
      if (part.type === AGENT_NESTED_STREAM_PART_TYPE) streamed.push((part.data as { delta: string }).delta);
      if (part.type === QUIZ_PART_TYPE) quizSizes.push((part.data as QuizPartData).questions.length);
    },
  });
  return { chat, send, streamedText: () => streamed.join(""), quizSizes };
}

const say = (chat: Chat<UIMessage>, text: string) =>
  chat.sendMessage({ parts: [{ type: "text", text }] });
const toolPart = (chat: Chat<UIMessage>) => chat.lastMessage!.parts.find(isToolUIPart) as ToolUIPart;
const suggestions = (chat: Chat<UIMessage>) =>
  (chat.lastMessage!.parts.find((part) => part.type === DEMO_SUGGESTIONS_PART_TYPE) as { data: { items: unknown[] } })
    ?.data.items;
const replyText = (chat: Chat<UIMessage>) =>
  chat.lastMessage!.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

async function addSampleJob() {
  const opened = openChat();
  await opened.chat.sendMessage({
    parts: [
      { type: "text", text: "Add a job" },
      {
        type: AGENT_PASTE_PART_TYPE,
        data: { id: "p1", text: SAMPLE_POSTING, chars: SAMPLE_POSTING.length, truncated: false },
      },
    ],
  });
  return opened;
}

beforeEach(() => {
  vi.mocked(getJobDetails).mockImplementation(async (id) => ({ success: true, job: JOBS[id] ?? null }));
  vi.mocked(getResumeById).mockImplementation(async (id) => ({ success: true, data: RESUMES[id] ?? null }));
  vi.mocked(getDefaultResumeId).mockResolvedValue("r1");
  vi.mocked(getDemoAiTargets).mockResolvedValue({ success: true, data: TARGETS });
});
afterEach(() => vi.unstubAllGlobals());

describe("saved results", () => {
  it.each([
    ["j1", "A strong fit for the portal team."],
    ["j2", "A weaker fit for the data team."],
  ])("plays the saved match of job %s", async (id, sentence) => {
    const { chat, streamedText } = openChat(`/dashboard/myjobs/${id}`);
    await chat.sendMessage({ parts: directInvokeParts("Match a job", "match_job") });

    expect(toolPart(chat)).toMatchObject({
      type: "tool-match_job",
      state: "output-available",
      output: {
        status: "ok", saved: true, jobId: id, resumeId: "r1", resumeTitle: "Full Stack",
        scores: { matchScore: 81, recommendation: "strong match" },
        body: expect.stringContaining(sentence),
      },
    });
    expect(streamedText()).toContain(sentence);
  });

  it.each([
    ["j1", "Dear team,\n\nI am the Developer.\nSam"],
    ["j2", "Dear team,\n\nI am the Analyst.\nSam"],
  ])("plays the letter linked to job %s, as text instead of its saved HTML", async (id, body) => {
    const { chat, streamedText } = openChat(`/dashboard/myjobs/${id}`);
    await chat.sendMessage({ parts: directInvokeParts("Generate cover letter", "generate_cover_letter") });

    expect(toolPart(chat)).toMatchObject({
      type: "tool-generate_cover_letter",
      state: "output-available",
      output: { status: "ok", saved: true, jobId: id, coverLetterId: `cl-${id}`, body },
    });
    expect(streamedText()).toBe(body);
  });

  it.each([
    ["the open resume", "/dashboard/profile/resume/r2", "r2", "The open resume."],
    ["the default resume elsewhere", "/dashboard", "r1", "The default resume."],
  ])("plays the saved review of %s", async (_name, pathname, id, sentence) => {
    const { chat } = openChat(pathname);
    await chat.sendMessage({ parts: directInvokeParts("Review resume", "review_resume") });

    expect(toolPart(chat)).toMatchObject({
      type: "tool-review_resume",
      state: "output-available",
      output: {
        status: "ok", saved: true, resumeId: id,
        scores: { overall: 82, impact: 85, clarity: 80, atsCompatibility: 84 },
        body: expect.stringContaining(sentence),
      },
    });
  });
});

describe("nothing saved to play", () => {
  it.each([
    ["a job without a match", "/dashboard/myjobs/bare"],
    ["a job that was only pre-ranked", "/dashboard/myjobs/prerank"],
    ["an unknown job", "/dashboard/myjobs/gone"],
    ["no job open", "/dashboard/tasks"],
  ])("links %s to the matched job", async (_name, pathname) => {
    const { chat } = openChat(pathname);
    await chat.sendMessage({ parts: directInvokeParts("Match a job", "match_job") });

    expect(toolPart(chat)).toBeUndefined();
    expect(replyText(chat)).not.toBe("");
    expect(suggestions(chat)).toEqual([jobLink(TARGETS.match)]);
  });

  it("links a job without a letter to one that has it", async () => {
    const { chat } = openChat("/dashboard/myjobs/bare");
    await chat.sendMessage({ parts: directInvokeParts("Generate cover letter", "generate_cover_letter") });
    expect(suggestions(chat)).toEqual([jobLink(TARGETS.coverLetter)]);
  });

  it("links an unreviewed resume to a reviewed one", async () => {
    const { chat } = openChat("/dashboard/profile/resume/r3");
    await chat.sendMessage({ parts: directInvokeParts("Review resume", "review_resume") });
    expect(suggestions(chat)).toEqual([
      { kind: "link", label: "Full Stack", href: "/dashboard/profile/resume/r1" },
    ]);
  });
});

describe("technical quiz", () => {
  it("plays the prepared quiz on its job's page, one question at a time", async () => {
    const { chat, quizSizes } = openChat("/dashboard/myjobs/quiz");
    await chat.sendMessage({ parts: quizInvokeParts("Technical quiz", {}) });

    expect(quizSizes).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const { toolCallId, ...part } = toolPart(chat);
    expect(part).toMatchObject({
      type: "tool-start_quiz",
      state: "output-available",
      output: {
        status: "ok", jobTitle: "Full Stack Developer", company: "Acme", questionCount: 10, requested: 10,
      },
    });
    expect(quizPartOf(chat.lastMessage!, toolCallId)).toEqual({
      job: { id: "quiz", title: "Full Stack Developer", company: "Acme" },
      target: 10,
      questions: DEMO_QUIZ_QUESTIONS,
    });
  });

  it.each([
    ["another job", "/dashboard/myjobs/j1"],
    ["no job open", "/dashboard/tasks"],
  ])("links %s to the quiz's job", async (_name, pathname) => {
    const { chat } = openChat(pathname);
    await chat.sendMessage({ parts: quizInvokeParts("Technical quiz", {}) });

    expect(toolPart(chat)).toBeUndefined();
    expect(replyText(chat)).not.toBe("");
    expect(suggestions(chat)).toEqual([jobLink(TARGETS.quiz)]);
  });

  it("saves no missed question and says so", async () => {
    const { chat } = openChat("/dashboard/myjobs/quiz");
    const questions = [{ question: "What is a closure?", answer: "A function with its scope.", tags: ["JavaScript"] }];
    await chat.sendMessage({ parts: quizSaveInvokeParts("Add 1 to question bank", questions, "add-1") });

    expect(toolPart(chat)).toMatchObject({
      type: "tool-add_question",
      toolCallId: "add-1",
      state: "output-available",
      input: { questions },
      output: { items: [], error: "Changes aren't saved in the demo." },
    });
    expect(suggestions(chat)).toBeUndefined();
  });
});

describe("adding a job", () => {
  it("asks for approval with a sample the real tool would accept", async () => {
    const { chat } = await addSampleJob();
    expect(toolPart(chat)).toMatchObject({
      type: "tool-add_job", state: "approval-requested", input: SAMPLE_JOB_INPUT,
    });
    expect(AgentAddJobPasteTurnSchema.safeParse(SAMPLE_JOB_INPUT).success).toBe(true);
  });

  it("saves nothing on approval and does not send again", async () => {
    const { chat, send } = await addSampleJob();
    await chat.addToolApprovalResponse({ id: toolPart(chat).approval!.id, approved: true });
    await vi.waitFor(() => expect(toolPart(chat).state).toBe("output-available"));
    await vi.waitFor(() => expect(chat.status).toBe("ready"));

    expect(toolPart(chat).output).toEqual({
      created: false,
      resolutions: [],
      validationError: "changes aren't saved in the demo.",
      displayError: "changes aren't saved in the demo.",
    });
    expect(lastAssistantMessageIsCompleteWithApprovalResponses({ messages: chat.messages })).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("closes the card when the visitor declines, with or without a reason", async () => {
    for (const reason of [undefined, "wrong title"]) {
      const { chat, send } = await addSampleJob();
      await chat.addToolApprovalResponse({ id: toolPart(chat).approval!.id, approved: false, reason });
      await vi.waitFor(() => expect(toolPart(chat).state).toBe("output-denied"));
      await vi.waitFor(() => expect(chat.status).toBe("ready"));
      expect(send).toHaveBeenCalledTimes(2);
    }
  });
});

it("ends the sample question with a note that nothing is saved", async () => {
  const { chat } = openChat();
  await say(chat, SAMPLE_QUESTION.question);

  expect(AgentAddQuestionSchema.safeParse({ questions: [SAMPLE_QUESTION] }).success).toBe(true);
  expect(toolPart(chat)).toMatchObject({
    type: "tool-add_question",
    state: "output-available",
    input: { questions: [SAMPLE_QUESTION] },
    output: { items: [], error: "Changes aren't saved in the demo." },
  });
  expect(replyText(chat)).not.toBe("");
});

it("answers free text with the five suggestions and hands it to no action", async () => {
  const { chat } = openChat("/dashboard/myjobs/j1");
  await say(chat, "zebra-canary-4471");

  expect(replyText(chat)).toBe("This demo plays prepared answers only. Try one of these:");
  expect(suggestions(chat)).toEqual(AGENT_SUGGESTIONS.map((label) => ({ kind: "prompt", label })));
  for (const action of [getJobDetails, getResumeById, getDefaultResumeId, getDemoAiTargets]) {
    expect(JSON.stringify(vi.mocked(action).mock.calls)).not.toContain("zebra-canary-4471");
  }
});

it("stops mid-reply and answers the next message normally", async () => {
  const { chat, streamedText } = openChat("/dashboard/myjobs/j1", 5);
  const playing = chat.sendMessage({ parts: directInvokeParts("Match a job", "match_job") });
  await vi.waitFor(() => expect(streamedText()).not.toBe(""));
  await chat.stop();
  await playing;
  const cutOff = streamedText();

  expect(chat.status).toBe("ready");
  expect(toolPart(chat).state).toBe("input-available");

  await say(chat, "hello");
  expect(suggestions(chat)).toHaveLength(6);
  expect(chat.status).toBe("ready");
  expect(streamedText()).toBe(cutOff);
});

it("closes the stream itself when it is aborted", async () => {
  vi.stubGlobal("window", { location: { pathname: "/dashboard" } });
  const abort = new AbortController();
  const stream = await new DemoChatTransport({ delayMs: 60_000 }).sendMessages({
    trigger: "submit-message", chatId: "c", messageId: undefined, abortSignal: abort.signal,
    messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hello" }] }],
  });
  const read = Array.fromAsync(stream as unknown as AsyncIterable<{ type: string }>);
  abort.abort();
  expect((await read).at(-1)?.type).toBe("abort");
});
