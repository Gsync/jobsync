import type { UIMessage } from "ai";
import { windowMessages } from "@/lib/agent/memory/window";
import { APP_CONSTANTS } from "@/lib/constants";
import { summarizeQuizzes } from "@/lib/quiz/modelSummary";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

const question = (n: number, extra: Partial<QuizQuestion> = {}): QuizQuestion => ({
  question: `What is ${n}?`, options: ["a", "b", "c", "d"], correct: 1, explanation: `Because ${n}.`,
  topic: "Testing", difficulty: "Easy", skills: ["Testing"], ...extra,
});
const output = { status: "ok", jobTitle: "Engineer", company: "Acme", questionCount: 10, requested: 10 };
const toolPart = (type: string, result: unknown, id = "c1") =>
  ({ type, toolCallId: id, state: "output-available", input: {}, output: result });
const quizMessage = (questions: QuizQuestion[], progress?: QuizProgress, result: unknown = output) => ({
  id: "a1", role: "assistant",
  parts: [
    { type: "data-quiz", id: "c1", data: { job: { id: "job-1", title: "Engineer", company: "Acme" }, target: 10, questions } },
    toolPart("tool-start_quiz", result),
    ...(progress ? [{ type: "data-quiz-progress", id: "c1", data: progress }] : []),
  ],
}) as UIMessage;
const summaryOf = (message: UIMessage) => {
  const [summary] = summarizeQuizzes([message]);
  return (summary.parts.find((part) => part.type === "tool-start_quiz") as { output: any }).output;
};
const progress = (extra: Partial<QuizProgress>): QuizProgress => ({
  rev: 9, phase: "results", answers: [], total: 10, missed: [], unticked: [], ...extra,
});
const allMissed = (questions: QuizQuestion[]) => progress({
  answers: questions.map((_, q) => ({ q, pick: 0 })), missed: questions.map((_, q) => q),
});
const tokens = (value: unknown) => JSON.stringify(value).length / APP_CONSTANTS.AGENT_CHAT_CHARS_PER_TOKEN;

const ten = Array.from({ length: 10 }, (_, n) => question(n));

describe("summarizeQuizzes", () => {
  it("gives the score and each missed question with both answers", () => {
    const questions = [question(0), question(1, { code: { text: "let x = 3;", language: "js" } })];
    const answers = [{ q: 0, pick: 1 }, { q: 1, pick: 2 }];
    expect(summaryOf(quizMessage(questions, progress({ answers, missed: [1] })))).toEqual({
      ...output,
      finished: true, answered: 2, correct: 1,
      missed: [{
        question: "What is 1?", code: "let x = 3;", userAnswer: "c", correctAnswer: "b", explanation: "Because 1.",
      }],
    });
  });

  it("says when a missed question was answered correctly later", () => {
    const retried = progress({ round: [0], answers: [{ q: 0, pick: 1 }], missed: [0] });
    const [missed] = summaryOf(quizMessage(ten, retried)).missed;
    expect(missed).toMatchObject({ question: "What is 0?", correctOnRetry: true });
    expect(missed).not.toHaveProperty("userAnswer");
  });

  it("says a quiz is unfinished and leaves out questions not yet answered", () => {
    const summary = summaryOf(quizMessage(ten, progress({
      phase: "question", answers: [{ q: 0, pick: 0 }, { q: 1, pick: 1 }], missed: [0],
    })));
    expect(summary).toMatchObject({ finished: false, answered: 2, correct: 1 });
    const sent = JSON.stringify(summary);
    expect(sent).toContain("What is 0?");
    for (let n = 1; n < 10; n++) expect(sent).not.toContain(`What is ${n}?`);
  });

  it("treats a quiz without progress as not started", () => {
    expect(summaryOf(quizMessage(ten))).toEqual({ ...output, finished: false, answered: 0, correct: 0, missed: [] });
  });

  it("skips a missed question the quiz does not hold", () => {
    expect(summaryOf(quizMessage([question(0)], progress({ missed: [7] }))).missed).toEqual([]);
  });

  it("keeps ten typical misses under 1,800 tokens", () => {
    const typical = Array.from({ length: 10 }, (_, n) => question(n, {
      question: `In React ${n}, what does the dependency array of useEffect control when a component renders again?`,
      code: { text: "useEffect(() => {\n  load(id);\n}, [id]);", language: "tsx" },
      options: Array.from({ length: 4 }, (_, o) => `${o} The effect runs again only when one of its values changes`),
      explanation: "React compares each value with the one from the previous render and runs the effect again only when at least one is different. An empty array means it runs once.",
    }));
    expect(tokens(summaryOf(quizMessage(typical, allMissed(typical))))).toBeLessThan(1800);
  });

  it("keeps ten misses at their longest in the window beside the next message", () => {
    // Quotes and line breaks double in JSON
    const longest = Array.from({ length: 10 }, (_, n) => question(n, {
      question: `${n}`.padEnd(500, "q"),
      code: { text: '"\n'.repeat(2000), language: "js" },
      options: Array.from({ length: 4 }, (_, o) => `${o}`.padEnd(4000, "o")),
      explanation: "e".repeat(4000),
    }));
    const messages = summarizeQuizzes([
      { id: "u1", role: "user", parts: [{ type: "text", text: "quiz me" }] },
      quizMessage(longest, allMissed(longest)),
      { id: "u2", role: "user", parts: [{ type: "text", text: "explain the ones I got wrong" }] },
    ]);
    expect(windowMessages(messages)).toHaveLength(3);
    const [missed] = summaryOf(quizMessage(longest, allMissed(longest))).missed;
    expect(missed.code).toHaveLength(600);
    expect(missed.userAnswer).toHaveLength(200);
    expect(missed.correctAnswer).toHaveLength(200);
    expect(missed.explanation).toHaveLength(200);
  });

  it("never cuts an emoji in half", () => {
    const summary = summaryOf(quizMessage(
      [question(0, { explanation: `${"e".repeat(198)}${"😀".repeat(9)}` })],
      progress({ answers: [{ q: 0, pick: 0 }], missed: [0] }),
    ));
    expect(summary.missed[0].explanation.isWellFormed()).toBe(true);
  });

  it("leaves other tools and quizzes that produced nothing untouched", () => {
    const review = { id: "a2", role: "assistant", parts: [toolPart("tool-review_resume", { status: "ok" })] } as UIMessage;
    const failed = quizMessage([], undefined, { status: "generation_failed", jobTitle: "Engineer", reason: "No." });
    const noQuizPart = { id: "a3", role: "assistant", parts: [toolPart("tool-start_quiz", output)] } as UIMessage;
    expect(summarizeQuizzes([review, failed, noQuizPart])).toEqual([review, failed, noQuizPart]);
  });

  it("does not change the stored messages", () => {
    const message = quizMessage(ten, allMissed(ten));
    const before = structuredClone(message);
    summarizeQuizzes([message]);
    expect(message).toEqual(before);
  });
});
