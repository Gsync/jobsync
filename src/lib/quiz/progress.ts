import { normalizeQuestionText } from "@/lib/questions/similarity";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

export type QuizContext = {
  questions: readonly QuizQuestion[];
  target: number;
  done: boolean; // no more questions are being written
};

export type QuizAction =
  | { type: "pick"; option: number }
  | { type: "submit" }
  | { type: "next" }
  | { type: "end" }
  | { type: "retake" }
  | { type: "retryMissed" }
  | { type: "toggle"; q: number };

export type QuizView = "preparing" | "failed" | "question" | "feedback" | "waiting" | "results";

type Answer = QuizProgress["answers"][number];

export function newQuizProgress(target: number): QuizProgress {
  return { rev: 0, phase: "question", answers: [], total: target, missed: [], unticked: [] };
}

function isComplete({ questions, target, done }: QuizContext): boolean {
  return done || questions.length >= target;
}

// Worked out each time, so a question arriving needs no action to be shown
export function quizView(progress: QuizProgress, ctx: QuizContext): QuizView {
  if (ctx.questions.length === 0) return ctx.done ? "failed" : "preparing";
  if (progress.phase !== "question") return progress.phase;
  const available = progress.round?.length ?? ctx.questions.length;
  if (progress.answers.length < available) return "question";
  return progress.round || isComplete(ctx) ? "results" : "waiting";
}

// The question on screen in the question view
export function currentQuestion({ round, answers }: QuizProgress): number {
  return round ? round[answers.length] : answers.length;
}

function isRight({ q, pick }: Answer, questions: readonly QuizQuestion[]): boolean {
  return questions[q]?.correct === pick;
}

export function quizScore(
  { answers }: QuizProgress,
  questions: readonly QuizQuestion[],
): { correct: number; answered: number } {
  return {
    correct: answers.filter((answer) => isRight(answer, questions)).length,
    answered: answers.length,
  };
}

// What Retry missed asks: misses this round hasn't put right
export function retryRound(progress: QuizProgress, questions: readonly QuizQuestion[]): number[] {
  const right = new Set(progress.answers.filter((answer) => isRight(answer, questions)).map(({ q }) => q));
  return (progress.round ?? progress.missed).filter((q) => progress.missed.includes(q) && !right.has(q));
}

// banked holds normalized question texts
export function offeredMisses(
  { missed }: QuizProgress,
  questions: readonly QuizQuestion[],
  banked: ReadonlySet<string>,
): number[] {
  return missed.filter((q) => questions[q] && !banked.has(normalizeQuestionText(questions[q].question)));
}

export function quizAtRisk(progress: QuizProgress, ctx: QuizContext, banked: ReadonlySet<string>): boolean {
  const view = quizView(progress, ctx);
  if (view === "failed") return false;
  return view !== "results" || offeredMisses(progress, ctx.questions, banked).length > 0;
}

function withoutPick(progress: QuizProgress): QuizProgress {
  const { pick: _pick, ...rest } = progress;
  return rest;
}

function submit(progress: QuizProgress, questions: readonly QuizQuestion[]): QuizProgress {
  if (progress.pick === undefined) return progress;
  const answer = { q: currentQuestion(progress), pick: progress.pick };
  const newMiss = !isRight(answer, questions) && !progress.missed.includes(answer.q);
  return {
    ...withoutPick(progress),
    phase: "feedback",
    answers: [...progress.answers, answer],
    missed: newMiss ? [...progress.missed, answer.q] : progress.missed,
  };
}

function toggle(progress: QuizProgress, q: number): QuizProgress {
  if (!progress.missed.includes(q)) return progress;
  const unticked = progress.unticked.includes(q)
    ? progress.unticked.filter((other) => other !== q)
    : [...progress.unticked, q];
  return { ...progress, unticked };
}

// The total on screen changes only in the steps that call this
function withTotal(progress: QuizProgress, ctx: QuizContext): QuizProgress {
  const all = isComplete(ctx) ? ctx.questions.length : ctx.target;
  return { ...progress, total: progress.round?.length ?? all };
}

function startRound({ rev, missed, unticked }: QuizProgress, ctx: QuizContext, round?: number[]): QuizProgress {
  const fresh: QuizProgress = { ...newQuizProgress(ctx.target), rev, missed, unticked, ...(round && { round }) };
  return withTotal(fresh, ctx);
}

// Returns the same object when the action doesn't apply to the current view
function apply(progress: QuizProgress, action: QuizAction, ctx: QuizContext): QuizProgress {
  const view = quizView(progress, ctx);
  switch (action.type) {
    case "pick": {
      if (view !== "question" || action.option === progress.pick) return progress;
      const exists = ctx.questions[currentQuestion(progress)]?.options[action.option] !== undefined;
      return exists ? { ...progress, pick: action.option } : progress;
    }
    case "submit":
      return view === "question" ? submit(progress, ctx.questions) : progress;
    case "next":
      return view === "feedback" ? withTotal({ ...progress, phase: "question" }, ctx) : progress;
    case "end":
      if (view === "results" || progress.answers.length === 0) return progress;
      return withTotal({ ...withoutPick(progress), phase: "results" }, ctx);
    case "retake":
      return view === "results" ? startRound(progress, ctx) : progress;
    case "retryMissed": {
      const round = view === "results" ? retryRound(progress, ctx.questions) : [];
      return round.length > 0 ? startRound(progress, ctx, round) : progress;
    }
    case "toggle":
      return toggle(progress, action.q);
  }
}

export function reduceQuiz(progress: QuizProgress, action: QuizAction, ctx: QuizContext): QuizProgress {
  const next = apply(progress, action, ctx);
  return next === progress ? progress : { ...next, rev: progress.rev + 1 };
}
