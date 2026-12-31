import type { UIMessage } from "ai";
import { sanitizeString } from "@/lib/postgresText";
import { quizPartOf, quizProgressOf } from "@/lib/quiz/parts";
import { newQuizProgress, quizScore, quizView } from "@/lib/quiz/progress";
import type { AgentQuizResult } from "@/models/agent.model";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

// Ten misses at these limits still fit the history budget with room to reply
const MAX_CHARS = { question: 500, code: 600, answer: 200, explanation: 200 };

type Part = UIMessage["parts"][number];

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  // sanitizeString drops half an emoji left by the cut
  return `${sanitizeString(text.slice(0, max - 1))}…`;
}

function summarizeMiss(question: QuizQuestion, pick: number | undefined) {
  const correctOnRetry = pick === question.correct;
  return {
    question: cut(question.question, MAX_CHARS.question),
    ...(question.code && { code: cut(question.code.text, MAX_CHARS.code) }),
    ...(pick !== undefined && !correctOnRetry && { userAnswer: cut(question.options[pick] ?? "", MAX_CHARS.answer) }),
    ...(correctOnRetry && { correctOnRetry }),
    correctAnswer: cut(question.options[question.correct], MAX_CHARS.answer),
    explanation: cut(question.explanation, MAX_CHARS.explanation),
  };
}

// Only answered questions are listed, so the model can't give away the rest
function summarizeMisses({ missed, answers }: QuizProgress, questions: QuizQuestion[]) {
  return missed
    .filter((q) => questions[q])
    .map((q) => summarizeMiss(questions[q], answers.find((answer) => answer.q === q)?.pick));
}

function summarizePart(part: Part, message: UIMessage): Part {
  if (part.type !== "tool-start_quiz" || part.state !== "output-available") return part;
  const output = part.output as AgentQuizResult | undefined;
  const quiz = quizPartOf(message, part.toolCallId);
  if (output?.status !== "ok" || !quiz) return part;

  const { questions, target } = quiz;
  const progress = quizProgressOf(message, part.toolCallId) ?? newQuizProgress(target);
  const finished = quizView(progress, { questions, target, done: true }) === "results";
  return {
    ...part,
    output: { ...output, finished, ...quizScore(progress, questions), missed: summarizeMisses(progress, questions) },
  };
}

// What the model sees of each quiz: the score and the misses, never the rest
export function summarizeQuizzes(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => message.role === "assistant"
    ? { ...message, parts: message.parts.map((part) => summarizePart(part, message)) }
    : message);
}
