import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { AgentToolPart } from "@/components/agent/AgentToolPart";
import { newQuizProgress, reduceQuiz, type QuizAction } from "@/lib/quiz/progress";
import { quizInvokeParts } from "@/models/agent.model";
import type { QuizPartData, QuizProgress, QuizQuestion } from "@/models/quiz.model";

type Session = { data: QuizPartData; progress: QuizProgress; done: boolean };

const sendMessage = vi.fn();
let session: Session | undefined;
let isLastMessage = true;
let request: UIMessage["parts"] = [];
let busy = false;
let preflight = { checked: true, ok: true };

// The provider's quiz value, run by the real reducer
function useFakeChat() {
  const [stored, setStored] = useState<QuizProgress>();
  const progress = stored ?? session?.progress;
  return {
    quiz: {
      read: () => session && { ...session, progress: progress! },
      act: (_messageId: string, _id: string, action: QuizAction) => {
        const { data: { questions, target }, done } = session!;
        setStored(reduceQuiz(progress!, action, { questions, target, done }));
      },
      banked: new Set<string>(),
    },
    messages: isLastMessage
      ? [{ id: "m0", role: "user", parts: request }, { id: "m1", role: "assistant", parts: [{ type: "tool-start_quiz", toolCallId: "c1" }] }]
      : [{ id: "m2", role: "user", parts: [] }],
    busy,
    preflight,
    sendMessage,
  };
}

vi.mock("@/components/agent/AgentChatProvider", () => ({ useAgentChat: () => useFakeChat() }));

const job = { id: "j1", title: "Frontend Engineer", company: "Acme" };

const question = (n: number, overrides: Partial<QuizQuestion> = {}): QuizQuestion => ({
  question: `Question text ${n}?`,
  options: [`right ${n}`, `wrong ${n}`, `other ${n}`, `last ${n}`],
  correct: 0,
  explanation: `Because of reason ${n}.`,
  topic: `Topic ${n}`,
  difficulty: "Medium",
  skills: ["JavaScript"],
  ...overrides,
});

const questions = (count: number) => Array.from({ length: count }, (_, i) => question(i + 1));

function quiz(
  list: QuizQuestion[],
  { done = false, target = 10, progress }: { done?: boolean; target?: number; progress?: Partial<QuizProgress> } = {},
): Session {
  return {
    data: { job, target, questions: list },
    progress: { ...newQuizProgress(target), ...progress },
    done,
  };
}

const running = () => ({ type: "tool-start_quiz", toolCallId: "c1", state: "input-available", input: {} });
const finished = (output: Record<string, unknown>) => ({ ...running(), state: "output-available", output });
const ok = (count: number, extra: Record<string, unknown> = {}) =>
  finished({ status: "ok", jobTitle: job.title, company: job.company, questionCount: count, requested: 10, ...extra });

function view(part: object = running(), steps?: string[]) {
  return <AgentToolPart messageId="m1" part={part as any} steps={steps} running onRespond={vi.fn()} />;
}

const heading = (n: number) => screen.getByRole("heading", { name: `Question text ${n}?` });
const radio = (name: string) => screen.getByRole("radio", { name: new RegExp(name) });
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

async function answer(option: string) {
  await userEvent.click(radio(option));
  await press("Submit");
}

beforeEach(() => {
  vi.clearAllMocks();
  session = undefined;
  isLastMessage = true;
  request = [];
  busy = false;
  preflight = { checked: true, ok: true };
});

const NOTE = "Questions and answers are AI-generated and can be wrong.";

describe("AgentQuizCard", () => {
  it("shows the progress steps only until a question arrives", () => {
    session = quiz([]);
    const { rerender } = render(view(running(), ["job"]));
    expect(screen.getByText("Loading job…")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: job.title })).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();

    session = quiz(questions(1));
    rerender(view(running(), ["job", "generate"]));
    expect(screen.queryByText("Loading job…")).not.toBeInTheDocument();
    expect(heading(1)).toHaveFocus();
  });

  it("shows the question with its progress, job and options", async () => {
    session = quiz(questions(3), { progress: { answers: [{ q: 0, pick: 0 }] } });
    render(view());

    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
    expect(screen.getByText("1 correct")).toBeInTheDocument();
    expect(screen.getByText(/Topic 2/)).toHaveTextContent("Medium");
    const group = screen.getByRole("radiogroup", { name: "Question text 2?" });
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(screen.getByRole("link", { name: job.title })).toHaveAttribute("href", "/dashboard/myjobs/j1");
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    // Mounting a saved quiz takes no focus
    expect(heading(2)).not.toHaveFocus();

    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    await userEvent.click(radio("wrong 2"));
    expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
  });

  it("offers End quiz only after the first answer", async () => {
    session = quiz(questions(2));
    render(view());
    expect(screen.queryByRole("button", { name: "End quiz" })).not.toBeInTheDocument();

    await answer("right 1");
    await press("End quiz");
    expect(screen.getByRole("heading", { name: "Quiz complete" })).toHaveFocus();
    expect(screen.getByText("1 of 1 correct")).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("marks a right answer in words and with an icon", async () => {
    session = quiz(questions(2));
    render(view());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    await answer("right 1");
    expect(screen.getByRole("status")).toHaveTextContent("Correct!");
    expect(screen.getByRole("status")).toHaveTextContent("Because of reason 1.");
    expect(screen.getByRole("status").querySelector("svg")).not.toBeNull();
    expect(radio("right 1")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next question" })).toHaveFocus();
  });

  it("marks a wrong answer and names the right one", async () => {
    session = quiz(questions(1), { done: true, target: 1 });
    render(view(ok(1, { requested: 1 })));

    await answer("wrong 1");
    expect(screen.getByRole("status")).toHaveTextContent("Incorrect. The answer is A.");
    expect(radio("right 1")).toHaveAccessibleName(/Correct answer/);
    expect(radio("wrong 1")).toHaveAccessibleName(/Your answer, incorrect/);
    expect(screen.getByRole("button", { name: "View results" })).toBeInTheDocument();
  });

  it("keeps the feedback on screen when Submit is double-clicked", async () => {
    session = quiz(questions(10), { done: true });
    render(view());
    await userEvent.click(radio("wrong 1"));
    await userEvent.dblClick(screen.getByRole("button", { name: "Submit" }));
    expect(screen.getByText(/Because of reason 1/)).toBeInTheDocument();

    await press("Next question");
    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
  });

  it("waits for the next question, then shows and focuses it", async () => {
    session = quiz(questions(1));
    const { rerender } = render(view());
    await answer("right 1");
    await press("Next question");

    expect(screen.getByRole("button", { name: "Preparing next question…" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Correct!");
    expect(screen.getByText("Question 1 of 10")).toBeInTheDocument();

    session = quiz(questions(2));
    rerender(view());
    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
    expect(heading(2)).toHaveFocus();
  });

  it("shows the score, a review and the shortfall, and retries the misses", async () => {
    session = quiz(questions(2), {
      done: true,
      progress: { phase: "results", total: 2, answers: [{ q: 0, pick: 0 }, { q: 1, pick: 1 }], missed: [1] },
    });
    render(view(ok(8)));

    expect(screen.getByText("1 of 2 correct")).toBeInTheDocument();
    expect(screen.getByText("8 questions. The AI couldn't produce the other 2.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retake quiz" })).toBeInTheDocument();
    expect(screen.getByText(/1\. Question text 1\?/)).toBeInTheDocument();
    const missed = screen.getByText(/2\. Question text 2\?/).closest("details")!;
    expect(missed).toHaveTextContent("Your answer: wrong 2");
    expect(missed).toHaveTextContent("Correct answer: right 2");
    expect(missed).toHaveTextContent("Because of reason 2.");

    await press("Retry missed");
    expect(screen.getByText("Question 1 of 1")).toBeInTheDocument();
    expect(heading(2)).toHaveFocus();
  });

  it("hides Retry missed without misses", () => {
    session = quiz(questions(1), {
      done: true,
      progress: { phase: "results", answers: [{ q: 0, pick: 0 }] },
    });
    render(view(ok(10)));
    expect(screen.queryByRole("button", { name: "Retry missed" })).not.toBeInTheDocument();
    expect(screen.queryByText(/couldn't produce/)).not.toBeInTheDocument();
  });

  it("says how many questions arrived before a stop, without blaming the AI", async () => {
    session = quiz(questions(4), { done: true });
    const { rerender } = render(view(ok(4, { stopped: true })));
    expect(screen.getByText("Stopped. 4 questions arrived.")).toBeInTheDocument();

    session = quiz(questions(4), { done: true, progress: { phase: "results", answers: [{ q: 0, pick: 0 }] } });
    rerender(view(ok(4, { stopped: true })));
    expect(screen.queryByText(/couldn't produce/)).not.toBeInTheDocument();
  });

  it("offers View results on the last question of a stopped quiz", async () => {
    session = quiz(questions(1), { done: true });
    render(view(ok(1, { stopped: true })));
    await answer("right 1");
    await press("View results");
    expect(screen.getByRole("heading", { name: "Quiz complete" })).toBeInTheDocument();
  });

  it("shows why no question arrived and tries again for the same job", async () => {
    session = quiz([], { done: true });
    const failed = finished({ status: "generation_failed", jobTitle: job.title, reason: "It timed out." });
    render(view(failed));
    expect(screen.getByText(/It timed out\./)).toBeInTheDocument();

    await press("Try again");
    expect(sendMessage).toHaveBeenCalledWith({ parts: quizInvokeParts("Technical quiz", { jobId: "j1" }) });
  });

  it("tries a 5 more set again as 5 more", async () => {
    session = quiz([], { done: true, target: 5 });
    render(view(finished({ status: "generation_failed", jobTitle: job.title, reason: "x" })));
    await press("Try again");
    expect(sendMessage).toHaveBeenCalledWith({
      parts: quizInvokeParts("Technical quiz", { jobId: "j1", more: true }),
    });
  });

  it.each([
    ["a 5 more click", quizInvokeParts("5 more questions", { jobId: "j2", more: true }), { jobId: "j2", more: true }],
    ["a click with an unusable job id", quizInvokeParts("Technical quiz", { jobId: "" }), { jobId: "" }],
    ["a typed request", [{ type: "text" as const, text: "quiz me" }], {}],
  ])("tries %s again when its job never loaded", async (_name, parts, expected) => {
    request = parts;
    render(view({ ...running(), state: "output-error", errorText: "x" }));
    await press("Try again");
    expect(sendMessage).toHaveBeenCalledWith({ parts: quizInvokeParts("Technical quiz", expected) });
  });

  const failure = () => finished({ status: "generation_failed", jobTitle: job.title, reason: "x" });

  it("offers Try again only on the last message", () => {
    isLastMessage = false;
    render(view(failure()));
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it.each([
    ["while busy", () => { busy = true; }],
    ["with no AI model", () => { preflight = { checked: true, ok: false }; }],
  ])("disables Try again %s", (_name, arrange) => {
    arrange();
    render(view(failure()));
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("asks for a job to be opened", () => {
    render(view(finished({ status: "no_job" })));
    expect(screen.getByText(
      "Open the job you want to be quizzed on first. The questions come from its description.",
    )).toBeInTheDocument();
  });

  it.each([
    [{ status: "job_not_found" }, /couldn't find that job/, false],
    [{ status: "no_description", jobId: "j1", jobTitle: "Engineer" }, /Add the full posting/, true],
    [{ status: "description_too_long", jobId: "j1", jobTitle: "Engineer" }, /Shorten it/, true],
  ])("guides the user on %o", (output, text, linked) => {
    render(view(finished(output)));
    expect(screen.getByText(text)).toBeInTheDocument();
    if (linked) {
      expect(screen.getByRole("link", { name: "Engineer" })).toHaveAttribute("href", "/dashboard/myjobs/j1");
    } else {
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    }
  });

  it("shows AI text as typed, with no link or image", async () => {
    const link = "[see](https://evil.example) ![x](https://evil.example/x.png)";
    session = quiz([question(1, {
      question: `What does \`typeof null\` return? ${link}`,
      options: ["# comment", "1. x", "<b>x</b>", link],
      explanation: `It is an old quirk. ${link} <https://evil.example>`,
      code: { text: `// ${link}\ntypeof null;`, language: "js" },
    })]);
    const { container } = render(view());

    expect(screen.getByText("typeof null", { selector: "code" })).toBeInTheDocument();
    for (const option of ["# comment", "1. x", "<b>x</b>"]) {
      expect(screen.getByText(option)).toBeInTheDocument();
    }
    await answer("# comment");
    expect(screen.getByRole("status")).toHaveTextContent("It is an old quirk.");
    expect(container.querySelector("pre code")).toHaveTextContent("typeof null;");
    expect(container.querySelector("img, b")).toBeNull();
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href")))
      .toEqual(["/dashboard/myjobs/j1"]);
  });
});
