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

export function quizProgressOf(message: UIMessage, toolCallId: string): QuizProgress | undefined {
  const part = findPart(message, QUIZ_PROGRESS_PART_TYPE, toolCallId);
  return part && dataOf(part, QuizProgressSchema);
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
