import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResultsView } from "@/components/agent/agent-quiz-card/ResultsView";
import { DemoProvider } from "@/context/DemoContext";
import { newQuizProgress, reduceQuiz, type QuizAction } from "@/lib/quiz/progress";
import { buildQuizAnswer } from "@/lib/quiz/savedAnswer";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import { quizInvokeParts, quizSaveInvokeParts } from "@/models/agent.model";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

const sendMessage = vi.fn();
let banked = new Set<string>();
let busy = false;
let preflight = { checked: true, ok: true };

vi.mock("@/components/agent/AgentChatProvider", () => ({
  useAgentChat: () => ({ quiz: { banked }, busy, preflight, sendMessage }),
}));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateId: () => "click_1",
}));

const question = (n: number): QuizQuestion => ({
  question: `Question text ${n}?`,
  options: [`right ${n}`, `wrong ${n}`, `other ${n}`, `last ${n}`],
  correct: 0,
  explanation: `Because of reason ${n}.`,
  topic: `Topic ${n}`,
  difficulty: "Medium",
  skills: [`Skill ${n}`],
});
const questions = [1, 2, 3, 4].map(question);
const saved = (q: QuizQuestion) => ({ question: q.question, answer: buildQuizAnswer(q), tags: q.skills });

const results: QuizProgress = {
  ...newQuizProgress(10),
  phase: "results",
  total: 4,
  answers: [{ q: 0, pick: 1 }, { q: 1, pick: 1 }, { q: 2, pick: 1 }, { q: 3, pick: 0 }],
  missed: [0, 1, 2],
};

function Harness() {
  const [progress, setProgress] = useState(results);
  const act = (action: QuizAction) =>
    setProgress((now) => reduceQuiz(now, action, { questions, target: 10, done: true }));
  return <ResultsView jobId="j1" questions={questions} progress={progress} headingRef={null} act={act} />;
}

const addButton = () => screen.getByRole("button", { name: /to question bank/ });
const box = (n: number) => screen.getByRole("checkbox", { name: `Question text ${n}?` });
const more = () => screen.getByRole("button", { name: "5 more questions" });
const bank = (...numbers: number[]) => {
  banked = new Set(numbers.map((n) => normalizeQuestionText(`Question text ${n}?`)));
};

beforeEach(() => {
  vi.clearAllMocks();
  banked = new Set();
  busy = false;
  preflight = { checked: true, ok: true };
});

describe("missed questions", () => {
  it("lists every miss ticked, and the button follows the ticks", async () => {
    render(<Harness />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    [1, 2, 3].forEach((n) => expect(box(n)).toBeChecked());
    expect(addButton()).toHaveTextContent("Add 3 to question bank");

    await userEvent.click(box(2));
    expect(addButton()).toHaveTextContent("Add 2 to question bank");
    await userEvent.click(box(1));
    await userEvent.click(box(3));
    expect(addButton()).toBeDisabled();
  });

  it("sends the ticked questions once, even on a double click", async () => {
    render(<Harness />);
    await userEvent.click(box(2));
    await userEvent.dblClick(addButton());
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      parts: quizSaveInvokeParts("Add 2 to question bank", [saved(questions[0]), saved(questions[2])], "click_1"),
    });
  });

  it("can send again once the assistant has finished", async () => {
    const { rerender } = render(<Harness />);
    await userEvent.click(addButton());
    busy = true;
    rerender(<Harness />);
    busy = false;
    rerender(<Harness />);
    await userEvent.click(addButton());
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  // A held, skipped or failed item is never in banked
  it("marks saved ones as added and keeps the rest on offer", () => {
    bank(1);
    render(<Harness />);
    expect(screen.getByText("Added")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(addButton()).toHaveTextContent("Add 2 to question bank");
  });

  it("hides the offer when nothing is left to add", () => {
    bank(1, 2, 3);
    render(<Harness />);
    expect(screen.getAllByText("Added")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /to question bank/ })).not.toBeInTheDocument();
  });

  it.each([
    ["the assistant is busy", () => { busy = true; }],
    ["there is no AI model", () => { preflight = { checked: true, ok: false }; }],
  ])("disables adding and 5 more while %s", (_name, arrange) => {
    arrange();
    render(<Harness />);
    expect(addButton()).toBeDisabled();
    expect(more()).toBeDisabled();
  });
});

describe("5 more questions", () => {
  it("asks for more on the quiz's own job", async () => {
    render(<Harness />);
    await userEvent.click(more());
    expect(sendMessage).toHaveBeenCalledWith({
      parts: quizInvokeParts("5 more questions", { jobId: "j1", more: true }),
    });
  });

  it("is hidden in the demo", () => {
    render(<DemoProvider enabled><Harness /></DemoProvider>);
    expect(screen.queryByRole("button", { name: "5 more questions" })).not.toBeInTheDocument();
  });
});
