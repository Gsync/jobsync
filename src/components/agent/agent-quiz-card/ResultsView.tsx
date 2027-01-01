import type { Ref } from "react";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { AnswerReview } from "@/components/agent/agent-quiz-card/AnswerReview";
import { MissedQuestions } from "@/components/agent/agent-quiz-card/MissedQuestions";
import { Button } from "@/components/ui/button";
import { useDemoMode } from "@/context/DemoContext";
import { quizScore, retryRound, type QuizAction } from "@/lib/quiz/progress";
import { quizInvokeParts } from "@/models/agent.model";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

type Props = {
  jobId: string;
  questions: readonly QuizQuestion[];
  progress: QuizProgress;
  shortfall?: string;
  headingRef: Ref<HTMLHeadingElement>;
  act: (action: QuizAction) => void;
};

export function ResultsView({ jobId, questions, progress, shortfall, headingRef, act }: Props) {
  const { busy, preflight, sendMessage } = useAgentChat();
  const demoMode = useDemoMode();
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
        {!demoMode && (
          <Button
            disabled={busy || !preflight.ok}
            onClick={() => sendMessage({ parts: quizInvokeParts("5 more questions", { jobId, more: true }) })}
            size="sm"
            type="button"
            variant="outline"
          >
            5 more questions
          </Button>
        )}
      </div>
      <MissedQuestions questions={questions} progress={progress} act={act} />
      <div>
        <h4 className="mb-1 font-semibold">Review answers</h4>
        {progress.answers.map(({ q, pick }, i) => (
          <AnswerReview key={q} question={questions[q]} pick={pick} number={i + 1} />
        ))}
      </div>
    </div>
  );
}
