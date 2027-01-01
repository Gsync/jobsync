import { z } from "zod";
import { QUIZ_DIFFICULTIES, type QuizPartData, type QuizProgress } from "@/models/quiz.model";

// The saved chat comes from the browser, so its quiz parts are checked on read
const index = z.number().int().nonnegative();

export const QuizPartSchema: z.ZodType<QuizPartData> = z.object({
  job: z.object({ id: z.string(), title: z.string(), company: z.string() }),
  target: index,
  questions: z.array(z.object({
    question: z.string(),
    code: z.object({ text: z.string(), language: z.string().optional() }).optional(),
    options: z.array(z.string()).length(4),
    correct: index.max(3),
    explanation: z.string(),
    topic: z.string(),
    difficulty: z.enum(QUIZ_DIFFICULTIES),
    skills: z.array(z.string()),
  })),
});

export const QuizProgressSchema: z.ZodType<QuizProgress> = z.object({
  rev: index,
  phase: z.enum(["question", "feedback", "results"]),
  round: z.array(index).optional(),
  answers: z.array(z.object({ q: index, pick: index.max(3) })),
  pick: index.max(3).optional(),
  total: index,
  missed: z.array(index),
  unticked: z.array(index),
});
