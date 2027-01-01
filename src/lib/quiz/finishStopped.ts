import type { UIMessage } from "ai";
import { quizPartOf } from "@/lib/quiz/parts";
import type { AgentQuizResult } from "@/models/agent.model";
import type { QuizPartData } from "@/models/quiz.model";

type Part = UIMessage["parts"][number];

function stoppedResult(quiz: QuizPartData | undefined): AgentQuizResult {
  if (!quiz?.questions.length) {
    return {
      status: "generation_failed",
      jobTitle: quiz?.job.title ?? "",
      reason: "Stopped before any question arrived.",
    };
  }
  return {
    status: "ok",
    jobTitle: quiz.job.title,
    company: quiz.job.company,
    questionCount: quiz.questions.length,
    requested: quiz.target,
    stopped: true,
  };
}

function finishPart(part: Part, message: UIMessage): Part {
  if (part.type !== "tool-start_quiz" || part.state.startsWith("output-")) return part;
  const output = stoppedResult(quizPartOf(message, part.toolCallId));
  return { ...part, state: "output-available", input: part.input ?? {}, output } as Part;
}

// The server never answers a stopped call, so the browser writes its result:
// the questions that arrived are the finished quiz.
export function finishStoppedQuiz(message: UIMessage): UIMessage {
  const parts = message.parts.map((part) => finishPart(part, message));
  return parts.some((part, i) => part !== message.parts[i]) ? { ...message, parts } : message;
}
