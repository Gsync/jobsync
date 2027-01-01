import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { UIMessage } from "ai";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/dashboard/myjobs",
}));
vi.mock("@/actions/agentChat.actions", () => ({
  clearChatConversation: vi.fn(async () => ({ success: true })),
  saveChatConversation: vi.fn(async () => ({ success: true })),
  saveQuizMessage: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/actions/userSettings.actions", () => ({
  getUserSettings: vi.fn(async () => ({
    success: true,
    data: { settings: { ai: { provider: "deepseek", model: "deepseek-chat" } } },
  })),
}));
vi.mock("@/actions/demo.actions", () => ({ getDemoAiTargets: vi.fn() }));
vi.mock("@/actions/job.actions", () => ({ getJobDetails: vi.fn() }));
vi.mock("@/actions/profile.actions", () => ({ getDefaultResumeId: vi.fn(), getResumeById: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toastInfo: vi.fn() }));

import { clearChatConversation, saveQuizMessage } from "@/actions/agentChat.actions";
import { AgentChatProvider, useAgentChat } from "@/components/agent/AgentChatProvider";
import { DemoProvider } from "@/context/DemoContext";
import { RightRailProvider, useRightRail } from "@/context/RightRailContext";
import { SidebarProvider } from "@/context/SidebarContext";
import { quizPartOf, quizProgressOf } from "@/lib/quiz/parts";
import type { QuizAction } from "@/lib/quiz/progress";
import { toastInfo } from "@/lib/toast";
import { quizInvokeParts } from "@/models/agent.model";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

const RIGHT = 1;
const WRONG = 0;

const question = (n: number): QuizQuestion => ({
  question: `Question number ${n}?`,
  options: ["a", "b", "c", "d"],
  correct: RIGHT,
  explanation: "Because.",
  topic: "Topic",
  difficulty: "Easy",
  skills: ["Skill"],
});
const quizPart = (id: string, count: number) => ({
  type: "data-quiz" as const,
  id,
  data: {
    job: { id: "j1", title: "Engineer", company: "Acme" },
    target: 10,
    questions: Array.from({ length: count }, (_, i) => question(i)),
  },
});
const okResult = (count: number) =>
  ({ status: "ok", jobTitle: "Engineer", company: "Acme", questionCount: count, requested: 10 });
const user = (id: string) => ({ id, role: "user", parts: [{ type: "text", text: "Technical quiz" }] }) as UIMessage;
const savedQuiz = (id: string, callId: string, progress?: Partial<QuizProgress>) => ({
  id,
  role: "assistant",
  parts: [
    { type: "tool-start_quiz", toolCallId: callId, state: "output-available", input: {}, output: okResult(10) },
    quizPart(callId, 10),
    ...(progress ? [{ type: "data-quiz-progress", id: callId, data: {
      rev: 1, phase: "question", answers: [], total: 10, missed: [], unticked: [], ...progress,
    } }] : []),
  ],
}) as UIMessage;

// The route's reply, written by the test one chunk at a time
function scriptRoute() {
  const encoder = new TextEncoder();
  const requests: { messages: UIMessage[] }[] = [];
  const replies: ReadableStreamDefaultController<Uint8Array>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(init.body as string));
    const body = new ReadableStream<Uint8Array>({ start: (controller) => { replies.push(controller); } });
    init.signal?.addEventListener("abort", () => {
      replies.at(-1)!.error(new DOMException("Aborted", "AbortError"));
    });
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  }));
  const write = async (...chunks: object[]) => {
    await act(async () => {
      for (const chunk of chunks) replies.at(-1)!.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  return {
    requests,
    write,
    startQuiz: (count: number) => write(
      { type: "start", messageId: "a-new" },
      { type: "tool-input-available", toolCallId: "new", toolName: "start_quiz", input: {} },
      quizPart("new", count),
    ),
    finishQuiz: async (count: number) => {
      await write(
        quizPart("new", count),
        { type: "tool-output-available", toolCallId: "new", output: okResult(count) },
        { type: "finish", finishReason: "stop" },
      );
      await act(async () => replies.at(-1)!.close());
    },
    drop: () => act(async () => replies.at(-1)!.error(new TypeError("network error"))),
  };
}

// The message each test puts its quiz in
const messageOf = (callId: string) => (callId === "new" ? "a-new" : "a1");

function setup(initialMessages: UIMessage[] = [], { demoMode = false } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DemoProvider enabled={demoMode}>
      <SidebarProvider initialExpanded>
        <RightRailProvider>
          <AgentChatProvider initialMessages={initialMessages}>{children}</AgentChatProvider>
        </RightRailProvider>
      </SidebarProvider>
    </DemoProvider>
  );
  const { result } = renderHook(() => ({ ...useAgentChat(), rail: useRightRail() }), { wrapper });
  const chat = () => result.current;
  const send = async () => {
    await act(async () => chat().sendMessage({ parts: quizInvokeParts("Technical quiz", { jobId: "j1" }) }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
  };
  return {
    chat,
    send,
    quiz: (id = "new") => chat().quiz.read(messageOf(id), id),
    run: async (id: string, ...actions: QuizAction[]) => {
      for (const action of actions) await act(async () => chat().quiz.act(messageOf(id), id, action));
    },
    ready: () => waitFor(() => expect(chat().status).toBe("ready")),
    message: (id: string) => chat().messages.find((message) => message.id === id)!,
  };
}

const answer = (option: number): QuizAction[] => [{ type: "pick", option }, { type: "submit" }];
const lastSave = () => vi.mocked(saveQuizMessage).mock.calls.at(-1)![0];

describe("quizzes in AgentChatProvider", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("keeps an answer given while questions are still arriving", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, run, ready, message } = setup();
    await send();
    await route.startQuiz(2);
    expect(quiz()).toMatchObject({ done: false, progress: { answers: [], total: 10 } });

    await run("new", ...answer(WRONG));
    await route.write(quizPart("new", 3));
    expect(quiz()!.data.questions).toHaveLength(3);
    expect(quiz()!.progress).toMatchObject({ phase: "feedback", missed: [0] });
    // The SDK's own copy would overwrite it, and the server saves this reply
    expect(quizProgressOf(message("a-new"), "new")).toBeUndefined();
    expect(saveQuizMessage).not.toHaveBeenCalled();

    await route.finishQuiz(10);
    await ready();
    expect(quizProgressOf(message("a-new"), "new")).toMatchObject({ phase: "feedback", missed: [0] });
    expect(lastSave()).toEqual({ message: message("a-new"), afterMessageId: chat().messages[0].id });
    expect(quiz()!.done).toBe(true);
  });

  it("saves an answer to an older quiz at once, and the running reply doesn't undo it", async () => {
    const route = scriptRoute();
    const { send, quiz, run, ready, message } = setup([user("u1"), savedQuiz("a1", "old")]);
    await send();
    await route.startQuiz(1);

    await run("old", ...answer(RIGHT));
    expect(saveQuizMessage).toHaveBeenCalledTimes(1);
    expect(lastSave()).toEqual({ message: message("a1"), afterMessageId: "u1" });
    expect(quizProgressOf(lastSave().message, "old")).toMatchObject({ answers: [{ q: 0, pick: RIGHT }] });

    await route.finishQuiz(10);
    await ready();
    expect(quizProgressOf(message("a1"), "old")).toMatchObject({ answers: [{ q: 0, pick: RIGHT }] });
    expect(quiz("old")!.progress.answers).toHaveLength(1);
  });

  it("keeps a chosen option without saving it", async () => {
    const { quiz, run } = setup([user("u1"), savedQuiz("a1", "old")]);
    await run("old", { type: "pick", option: 2 });
    expect(quiz("old")!.progress.pick).toBe(2);
    expect(saveQuizMessage).not.toHaveBeenCalled();
  });

  it("keeps two quizzes apart when a provider reuses the tool call id", async () => {
    const { chat, run, message } = setup([
      user("u1"), savedQuiz("a1", "call_0"), user("u2"), savedQuiz("a2", "call_0"),
    ]);
    await run("call_0", ...answer(WRONG));
    await act(async () => answer(RIGHT).forEach((action) => chat().quiz.act("a2", "call_0", action)));

    expect(chat().quiz.read("a1", "call_0")!.progress.answers).toEqual([{ q: 0, pick: WRONG }]);
    expect(chat().quiz.read("a2", "call_0")!.progress.answers).toEqual([{ q: 0, pick: RIGHT }]);
    expect(lastSave()).toEqual({ message: message("a2"), afterMessageId: "u2" });
  });

  it("applies two actions made before a render in order", async () => {
    const { chat, quiz } = setup([user("u1"), savedQuiz("a1", "old")]);
    await act(async () => answer(RIGHT).forEach((action) => chat().quiz.act("a1", "old", action)));
    expect(quiz("old")!.progress).toMatchObject({ phase: "feedback", answers: [{ q: 0, pick: RIGHT }] });
  });

  it("AC10: Stop after 4 questions finishes the quiz, saves it and sends its result with the next message", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, ready, message } = setup();
    await send();
    await route.startQuiz(4);
    await act(async () => { await chat().stop(); });
    await ready();

    const result = { state: "output-available", output: { ...okResult(4), stopped: true } };
    expect(message("a-new").parts).toContainEqual(expect.objectContaining(result));
    expect(quiz()!.done).toBe(true);
    expect(saveQuizMessage).toHaveBeenCalledTimes(1);
    expect(lastSave()).toEqual({ message: message("a-new"), afterMessageId: chat().messages[0].id });

    await act(async () => chat().sendMessage({ parts: [{ type: "text", text: "thanks" }] }));
    await waitFor(() => expect(route.requests).toHaveLength(2));
    expect(route.requests[1].messages[1].parts).toContainEqual(expect.objectContaining(result));
  });

  it("sends the finished quiz with a message that was waiting for the Stop", async () => {
    const route = scriptRoute();
    const { chat, send } = setup();
    await send();
    await route.startQuiz(4);
    await act(async () => chat().sendMessage({ parts: [{ type: "text", text: "next" }] }));
    await act(async () => { await chat().stop(); });
    await waitFor(() => expect(route.requests).toHaveLength(2));
    expect(route.requests[1].messages[1].parts).toContainEqual(expect.objectContaining({
      state: "output-available", output: { ...okResult(4), stopped: true },
    }));
  });

  it("AC19: ending a quiz that is still being written stops the reply and saves the results", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, run, ready, message } = setup();
    await send();
    await route.startQuiz(4);
    await run("new", ...answer(WRONG), { type: "end" });
    await ready();

    const init = vi.mocked(fetch).mock.calls[0][1]!;
    expect(init.signal!.aborted).toBe(true);
    expect(quiz()).toMatchObject({ done: true, progress: { phase: "results", missed: [0] } });
    expect(quizPartOf(message("a-new"), "new")!.questions).toHaveLength(4);
    expect(quizProgressOf(lastSave().message, "new")).toMatchObject({ phase: "results", missed: [0] });
    expect(chat().interruptedTurn).toBe(false);
  });

  it("ending an older quiz leaves another reply running", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, run } = setup([user("u1"), savedQuiz("a1", "old")]);
    await send();
    await route.startQuiz(1);
    await run("old", ...answer(RIGHT), { type: "end" });

    expect(quiz("old")!.progress.phase).toBe("results");
    expect(vi.mocked(fetch).mock.calls[0][1]!.signal!.aborted).toBe(false);
    expect(chat().status).toBe("streaming");
  });

  it.each(["closing the panel", "another panel taking its place"])(
    "R31: %s stops the quiz, and reopening shows the same question",
    async (how) => {
      const route = scriptRoute();
      const { chat, send, quiz, run, ready } = setup();
      // Opened first, so the rail holds a close made before the quiz existed
      await act(async () => chat().open());
      await send();
      await route.startQuiz(4);
      await run("new", ...answer(RIGHT), { type: "next" }, { type: "pick", option: 3 });
      await act(async () => (how === "closing the panel" ? chat().close() : chat().rail.requestOpen("review")));
      await ready();

      expect(chat().isOpen).toBe(false);
      expect(chat().interruptedTurn).toBe(false);
      expect(toastInfo).toHaveBeenCalledWith("Quiz stopped. The questions that arrived are kept.");
      expect(saveQuizMessage).toHaveBeenCalledTimes(1);

      await act(async () => chat().open());
      expect(quiz()).toMatchObject({
        done: true, progress: { phase: "question", answers: [{ q: 0, pick: RIGHT }], pick: 3 },
      });
    },
  );

  it("keeps the questions that arrived before the connection dropped", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, message } = setup();
    await send();
    await route.startQuiz(3);
    await route.drop();
    await waitFor(() => expect(chat().status).toBe("error"));

    expect(quiz()).toMatchObject({ done: true });
    expect(quiz()!.data.questions).toHaveLength(3);
    expect(message("a-new").parts).toContainEqual(
      expect.objectContaining({ output: { ...okResult(3), stopped: true } }),
    );
    expect(saveQuizMessage).toHaveBeenCalledTimes(1);
  });

  it("logs a save that failed and keeps the answer", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(saveQuizMessage).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { quiz, run } = setup([user("u1"), savedQuiz("a1", "old")]);
    await run("old", ...answer(RIGHT));
    expect(quiz("old")!.progress.answers).toHaveLength(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("Clear drops a running quiz and its answers", async () => {
    const route = scriptRoute();
    const { chat, send, quiz, run } = setup([user("u1"), savedQuiz("a1", "old")]);
    await run("old", ...answer(RIGHT));
    await send();
    await route.startQuiz(2);
    await run("new", ...answer(RIGHT));
    expect(chat().quiz.atRisk).toBe(true);

    await act(async () => { await chat().clear(); });
    expect(clearChatConversation).toHaveBeenCalledTimes(1);
    expect(chat().messages).toEqual([]);
    expect([quiz("old"), quiz("new")]).toEqual([undefined, undefined]);
    expect(chat().quiz.atRisk).toBe(false);

    vi.mocked(saveQuizMessage).mockClear();
    await run("old", ...answer(RIGHT));
    expect(chat().messages).toEqual([]);
    expect(saveQuizMessage).not.toHaveBeenCalled();
  });

  it("AC5: a saved chat comes back at question 6 with its score", async () => {
    const answers = [RIGHT, WRONG, RIGHT, RIGHT, RIGHT].map((pick, q) => ({ q, pick }));
    const { quiz, run } = setup([user("u1"), savedQuiz("a1", "old", { rev: 15, answers, missed: [1] })]);
    expect(quiz("old")).toMatchObject({ done: true, progress: { phase: "question", answers, missed: [1] } });

    await run("old", ...answer(RIGHT));
    expect(quizProgressOf(lastSave().message, "old")).toMatchObject({
      rev: 17, answers: [...answers, { q: 5, pick: RIGHT }], missed: [1],
    });
  });

  it("is at risk until every miss is in the question bank", async () => {
    const results = { phase: "results" as const, answers: [{ q: 0, pick: WRONG }, { q: 1, pick: WRONG }], missed: [0, 1] };
    const added = (...items: object[]) => ({
      id: "a2",
      role: "assistant",
      parts: [{ type: "tool-add_question", toolCallId: "add", state: "output-available", input: {}, output: { items } }],
    }) as UIMessage;
    const saved = { index: 1, status: "saved", question: "question number 0" };
    const merged = { index: 2, status: "merged", question: "Question number 1?" };

    const partly = setup([user("u1"), savedQuiz("a1", "old", results), added(saved, { ...merged, status: "skipped" })]);
    expect([...partly.chat().quiz.banked]).toEqual(["question number 0"]);
    expect(partly.chat().quiz.atRisk).toBe(true);

    const all = setup([user("u1"), savedQuiz("a1", "old", results), added(saved, merged)]);
    expect(all.chat().quiz.atRisk).toBe(false);
  });

  it("saves nothing in demo mode", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { quiz, run, message } = setup([user("u1"), savedQuiz("a1", "old")], { demoMode: true });
    await run("old", ...answer(RIGHT), { type: "next" }, { type: "end" });
    expect(quiz("old")!.progress.phase).toBe("results");
    expect(quizProgressOf(message("a1"), "old")!.phase).toBe("results");
    expect(saveQuizMessage).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
