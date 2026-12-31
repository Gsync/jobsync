import { CheckIcon, XIcon } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { InlineCode } from "@/components/agent/agent-quiz-card/InlineCode";
import { fencedCode } from "@/lib/quiz/savedAnswer";
import { cn } from "@/lib/utils";
import type { QuizQuestion } from "@/models/quiz.model";

export function AnswerReview({ question, pick, number }: { question: QuizQuestion; pick: number; number: number }) {
  const right = pick === question.correct;
  const Icon = right ? CheckIcon : XIcon;
  return (
    <details className="border-t py-2">
      <summary className="cursor-pointer font-medium">
        <Icon
          aria-hidden="true"
          className={cn("mr-1 inline size-4", right ? "text-green-600 dark:text-green-500" : "text-destructive")}
        />
        <span className="sr-only">{right ? "Correct: " : "Incorrect: "}</span>
        <InlineCode text={`${number}. ${question.question}`} />
      </summary>
      <div className="mt-2 flex min-w-0 flex-col gap-2">
        {question.code && <AgentMarkdown text={fencedCode(question.code)} />}
        <p>Your answer: <InlineCode text={question.options[pick]} /></p>
        {!right && <p>Correct answer: <InlineCode text={question.options[question.correct]} /></p>}
        <AgentMarkdown text={question.explanation} />
      </div>
    </details>
  );
}
