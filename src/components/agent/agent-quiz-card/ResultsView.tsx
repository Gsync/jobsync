import type { Ref } from "react";
import { AnswerReview } from "@/components/agent/agent-quiz-card/AnswerReview";
import { Button } from "@/components/ui/button";
import { quizScore, retryRound, type QuizAction } from "@/lib/quiz/progress";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

type Props = {
  questions: readonly QuizQuestion[];
  progress: QuizProgress;
  shortfall?: string;
  headingRef: Ref<HTMLHeadingElement>;
  act: (action: QuizAction) => void;
};

export function ResultsView({ questions, progress, shortfall, headingRef, act }: Props) {
  const { correct, answered } = quizScore(progress, questions);
  const canRetry = retryRound(progress, questions).length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 ref={headingRef} tabIndex={-1} className="font-semibold outline-hidden">Quiz complete</h3>
        <p className="text-2xl font-semibold text-primary">{correct} of {answered} correct</p>
        {shortfall && <p className="text-xs text-muted-foreground">{shortfall}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => act({ type: "retake" })}
          size="sm"
          type="button"
          variant={canRetry ? "outline" : "default"}
        >
          Retake quiz
        </Button>
        {canRetry && (
          <Button onClick={() => act({ type: "retryMissed" })} size="sm" type="button">
            Retry missed
          </Button>
        )}
      </div>
      <div>
        <h4 className="mb-1 font-semibold">Review answers</h4>
        {progress.answers.map(({ q, pick }, i) => (
          <AnswerReview key={q} question={questions[q]} pick={pick} number={i + 1} />
        ))}
      </div>
    </div>
  );
}
