import { useEffect, useRef } from "react";
import { generateId } from "ai";
import { CheckIcon } from "lucide-react";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { InlineCode } from "@/components/agent/agent-quiz-card/InlineCode";
import { Button } from "@/components/ui/button";
import { offeredMisses, type QuizAction } from "@/lib/quiz/progress";
import { buildQuizAnswer } from "@/lib/quiz/savedAnswer";
import { quizSaveInvokeParts } from "@/models/agent.model";
import type { QuizProgress, QuizQuestion } from "@/models/quiz.model";

type Props = {
  questions: readonly QuizQuestion[];
  progress: QuizProgress;
  act: (action: QuizAction) => void;
};

export function MissedQuestions({ questions, progress, act }: Props) {
  const { quiz, busy, preflight, sendMessage } = useAgentChat();
  const offered = offeredMisses(progress, questions, quiz.banked);
  const ticked = offered.filter((q) => !progress.unticked.includes(q));
  const label = `Add ${ticked.length} to question bank`;

  // A double click lands before busy does; a failed add can be sent again
  const sent = useRef(false);
  useEffect(() => {
    if (!busy) sent.current = false;
  }, [busy]);

  const add = () => {
    if (sent.current) return;
    sent.current = true;
    const items = ticked.map((q) => ({
      question: questions[q].question,
      answer: buildQuizAnswer(questions[q]),
      tags: questions[q].skills,
    }));
    sendMessage({ parts: quizSaveInvokeParts(label, items, generateId()) });
  };

  if (progress.missed.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h4 className="font-semibold">Missed questions</h4>
      <ul className="flex flex-col gap-1">
        {progress.missed.map((q) => (
          <li key={q}>
            {offered.includes(q) ? (
              <label className="flex min-w-0 cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 accent-primary"
                  checked={ticked.includes(q)}
                  onChange={() => act({ type: "toggle", q })}
                />
                <span className="min-w-0"><InlineCode text={questions[q].question} /></span>
              </label>
            ) : (
              <p className="flex min-w-0 items-start gap-2">
                <CheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><InlineCode text={questions[q].question} /></span>
                <span className="shrink-0 text-xs text-muted-foreground">Added</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {offered.length > 0 && (
        <Button
          className="self-start"
          disabled={ticked.length === 0 || busy || !preflight.ok}
          onClick={add}
          size="sm"
          type="button"
        >
          {label}
        </Button>
      )}
    </div>
  );
}
