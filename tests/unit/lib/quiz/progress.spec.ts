import {
  newQuizProgress, offeredMisses, quizAtRisk, quizScore, quizView, reduceQuiz, retryRound,
  type QuizAction, type QuizContext,
} from "@/lib/quiz/progress";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

// Option 1 is right in every question
const question = (n: number): QuizQuestion => ({
  question: `What is ${n}?`, options: ["a", "b", "c", "d"], correct: 1, explanation: "Because.",
  topic: "Testing", difficulty: "Easy", skills: ["Testing"],
});
const RIGHT = 1;
const WRONG = 0;

const ctx = (count: number, done = false, target = 10): QuizContext => ({
  questions: Array.from({ length: count }, (_, n) => question(n)), target, done,
});
const finished = (count: number) => ctx(count, true);

const run = (progress: QuizProgress, context: QuizContext, ...actions: QuizAction[]) =>
  actions.reduce((state, action) => reduceQuiz(state, action, context), progress);
const answer = (progress: QuizProgress, context: QuizContext, ...picks: number[]) =>
  picks.reduce((state, option) => run(state, context,
    { type: "pick", option }, { type: "submit" }, { type: "next" }), progress);

const start = newQuizProgress(10);
const NONE = new Set<string>();

describe("quizView", () => {
  it("prepares until a question arrives, and fails when none will", () => {
    expect(quizView(start, ctx(0))).toBe("preparing");
    expect(quizView(start, finished(0))).toBe("failed");
    expect(quizView(start, ctx(1))).toBe("question");
  });

  it("waits past the last question, then shows the next one with no action", () => {
    const ahead = answer(start, ctx(2), RIGHT, RIGHT);
    expect(quizView(ahead, ctx(2))).toBe("waiting");
    expect(quizView(ahead, ctx(3))).toBe("question");
  });

  it("goes from waiting to the results when no more are coming", () => {
    const ahead = answer(start, ctx(2), RIGHT, RIGHT);
    expect(quizView(ahead, finished(2))).toBe("results");
  });

  it("shows the results after the last question even while the reply is still open", () => {
    expect(quizView(answer(start, ctx(10), ...Array(10).fill(RIGHT)), ctx(10))).toBe("results");
  });

  it.each([
    ["on a question", run(answer(start, ctx(2), RIGHT), ctx(2), { type: "pick", option: 2 }), "question"],
    ["on feedback", run(start, ctx(2), { type: "pick", option: 2 }, { type: "submit" }), "feedback"],
  ] as const)("does not change %s when questions arrive or generation ends", (_label, progress, view) => {
    for (const later of [ctx(2), ctx(8), finished(8)]) expect(quizView(progress, later)).toBe(view);
  });
});

describe("reduceQuiz", () => {
  it("keeps the total until the user moves on", () => {
    const feedback = run(start, finished(8), { type: "pick", option: RIGHT }, { type: "submit" });
    expect(feedback.total).toBe(10);
    expect(run(feedback, finished(8), { type: "next" }).total).toBe(8);
    expect(run(feedback, finished(8), { type: "end" }).total).toBe(8);
    expect(run(feedback, ctx(8), { type: "next" }).total).toBe(10);
  });

  it("drops the total on a retake after waiting ran into the end", () => {
    const waited = answer(start, ctx(8), ...Array(8).fill(RIGHT));
    expect(waited.total).toBe(10);
    expect(run(waited, finished(8), { type: "retake" }).total).toBe(8);
  });

  it("counts a double submit once", () => {
    const once = run(start, ctx(2), { type: "pick", option: WRONG }, { type: "submit" });
    expect(run(once, ctx(2), { type: "submit" })).toBe(once);
    expect(once.answers).toEqual([{ q: 0, pick: WRONG }]);
    expect(once).not.toHaveProperty("pick");
  });

  it.each<[string, QuizProgress, QuizContext, QuizAction]>([
    ["submit without a pick", start, ctx(2), { type: "submit" }],
    ["end before any answer", start, ctx(2), { type: "end" }],
    ["next on an unanswered question", start, ctx(2), { type: "next" }],
    ["pick before a question arrives", start, ctx(0), { type: "pick", option: 1 }],
    ["pick an option that isn't there", start, ctx(2), { type: "pick", option: 4 }],
    ["pick the same option again", run(start, ctx(2), { type: "pick", option: 1 }), ctx(2), { type: "pick", option: 1 }],
    ["retake before the results", start, ctx(2), { type: "retake" }],
    ["retry with nothing missed", answer(start, finished(1), RIGHT), finished(1), { type: "retryMissed" }],
    ["end on the results", answer(start, finished(1), RIGHT), finished(1), { type: "end" }],
    ["toggle a question that wasn't missed", start, ctx(2), { type: "toggle", q: 0 }],
  ])("ignores %s", (_label, progress, context, action) => {
    expect(reduceQuiz(progress, action, context)).toBe(progress);
  });

  it("scores an early end out of the questions answered", () => {
    const context = finished(10);
    const ended = run(answer(start, context, RIGHT, WRONG, RIGHT, RIGHT), context, { type: "pick", option: 2 }, { type: "end" });
    expect(quizView(ended, context)).toBe("results");
    expect(quizScore(ended, context.questions)).toEqual({ correct: 3, answered: 4 });
    expect(ended).not.toHaveProperty("pick");
  });

  it("ends from the feedback and from waiting", () => {
    const feedback = run(start, ctx(1), { type: "pick", option: RIGHT }, { type: "submit" });
    for (const from of [feedback, run(feedback, ctx(1), { type: "next" })]) {
      expect(quizView(run(from, ctx(1), { type: "end" }), ctx(1))).toBe("results");
    }
  });

  it("retakes every question received, also after a retry", () => {
    const context = finished(6);
    const ended = run(answer(start, context, WRONG, RIGHT), context, { type: "end" });
    const retried = answer(run(ended, context, { type: "retryMissed" }), context, RIGHT);
    const retaken = run(retried, context, { type: "retake" });
    expect(retaken).toMatchObject({ answers: [], total: 6 });
    expect(retaken).not.toHaveProperty("round");
    const again = answer(retaken, context, ...Array(6).fill(RIGHT));
    expect(again.answers.map(({ q }) => q)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(quizView(again, context)).toBe("results");
  });

  it("asks only the missed questions in a retry, and still offers all of them", () => {
    const context = finished(5);
    const missed = answer(start, context, WRONG, RIGHT, WRONG, RIGHT, WRONG);
    const retry = run(missed, context, { type: "retryMissed" });
    expect(retry).toMatchObject({ round: [0, 2, 4], answers: [], total: 3 });
    const after = answer(retry, context, RIGHT, RIGHT, RIGHT);
    expect(quizView(after, context)).toBe("results");
    expect(quizScore(after, context.questions)).toEqual({ correct: 3, answered: 3 });
    expect(retryRound(after, context.questions)).toEqual([]);
    expect(offeredMisses(after, context.questions, NONE)).toEqual([0, 2, 4]);
    expect(after.unticked).toEqual([]);
  });

  it("retries what a retry that ended early left wrong or unanswered", () => {
    const context = finished(3);
    const retry = run(answer(start, context, WRONG, WRONG, WRONG), context, { type: "retryMissed" });
    const ended = run(answer(retry, context, RIGHT), context, { type: "end" });
    expect(retryRound(ended, context.questions)).toEqual([1, 2]);
  });

  it("records a question missed twice once", () => {
    const context = finished(1);
    const retry = run(answer(start, context, WRONG), context, { type: "retryMissed" });
    expect(answer(retry, context, WRONG).missed).toEqual([0]);
  });

  it("toggles a missed question off and on", () => {
    const context = finished(1);
    const missed = answer(start, context, WRONG);
    const off = run(missed, context, { type: "toggle", q: 0 });
    expect(off.unticked).toEqual([0]);
    expect(run(off, context, { type: "toggle", q: 0 }).unticked).toEqual([]);
  });

  it("raises rev by one on every change and leaves the input alone", () => {
    const context = finished(2);
    const steps: QuizAction[] = [
      { type: "pick", option: WRONG }, { type: "submit" }, { type: "toggle", q: 0 }, { type: "next" },
      { type: "end" }, { type: "retryMissed" }, { type: "pick", option: RIGHT }, { type: "submit" },
      { type: "next" }, { type: "retake" },
    ];
    let progress = start;
    for (const action of steps) {
      const before = structuredClone(progress);
      const next = reduceQuiz(progress, action, context);
      expect(progress).toEqual(before);
      expect(next.rev).toBe(progress.rev + 1);
      progress = next;
    }
  });
});

describe("offeredMisses", () => {
  it("leaves out a question already in the bank, however it was typed there", () => {
    const context = finished(2);
    const missed = answer(start, context, WRONG, WRONG);
    expect(offeredMisses(missed, context.questions, new Set(["what is 0"]))).toEqual([1]);
  });
});

describe("quizAtRisk", () => {
  const context = finished(2);
  const banked = new Set(["what is 0"]);

  it.each<[string, QuizProgress, QuizContext, boolean]>([
    ["an unanswered quiz", start, context, true],
    ["an unfinished quiz with every miss saved", answer(start, context, WRONG), context, true],
    ["a finished quiz with an unsaved miss", answer(start, context, RIGHT, WRONG), context, true],
    ["a finished quiz with every miss saved", answer(start, context, WRONG, RIGHT), context, false],
    ["a finished quiz with no misses", answer(start, context, RIGHT, RIGHT), context, false],
    ["a failed quiz", start, finished(0), false],
  ])("%s", (_label, progress, quiz, expected) => {
    expect(quizAtRisk(progress, quiz, banked)).toBe(expected);
  });
});
