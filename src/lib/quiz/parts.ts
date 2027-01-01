import type { UIMessage } from "ai";
import type { z } from "zod";
import {
  QUIZ_PART_TYPE, QUIZ_PROGRESS_PART_TYPE, type QuizPartData, type QuizProgress,
} from "@/models/quiz.model";
import { QuizPartSchema, QuizProgressSchema } from "@/models/quiz.schema";

type DataPart = { type: string; id?: string; data?: unknown };

// The stored object, not zod's copy, so it stays the same between reads
function dataOf<T>(part: DataPart, schema: z.ZodType<T>): T | undefined {
  return schema.safeParse(part.data).success ? (part.data as T) : undefined;
}

function findPart(message: UIMessage, type: string, toolCallId: string): DataPart | undefined {
  return (message.parts as DataPart[]).find((part) => part.type === type && part.id === toolCallId);
}

export function hasQuizCall(message?: UIMessage): boolean {
  return !!message?.parts.some((part) => part.type === "tool-start_quiz");
}

export function quizPartOf(message: UIMessage, toolCallId: string): QuizPartData | undefined {
  const part = findPart(message, QUIZ_PART_TYPE, toolCallId);
  return part && dataOf(part, QuizPartSchema);
}

function fitsQuiz({ phase, round, answers, missed, unticked }: QuizProgress, { questions }: QuizPartData): boolean {
  if (phase === "feedback" && answers.length === 0) return false;
  if (answers.length > (round ?? questions).length) return false;
  const used = [...answers.map(({ q }) => q), ...(round ?? []), ...missed, ...unticked];
  return used.every((q) => q < questions.length);
}

// Progress that doesn't fit its quiz would break the card on every load
export function quizProgressOf(message: UIMessage, toolCallId: string): QuizProgress | undefined {
  const part = findPart(message, QUIZ_PROGRESS_PART_TYPE, toolCallId);
  const progress = part && dataOf(part, QuizProgressSchema);
  const quiz = progress && quizPartOf(message, toolCallId);
  return quiz && !fitsQuiz(progress, quiz) ? undefined : progress;
}

// Every question already used for this job in the chat, so a new quiz can
// avoid them. A malformed part is skipped.
export function askedQuestions(messages: UIMessage[], jobId: string): string[] {
  return messages
    .flatMap((message) => message.parts as DataPart[])
    .filter((part) => part.type === QUIZ_PART_TYPE)
    .map((part) => dataOf(part, QuizPartSchema))
    .filter((quiz) => quiz?.job.id === jobId)
    .flatMap((quiz) => quiz!.questions.map((question) => question.question));
}
