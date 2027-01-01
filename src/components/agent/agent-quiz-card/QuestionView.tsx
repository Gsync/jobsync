import { useId, type MouseEvent, type Ref } from "react";
import { CheckIcon, XIcon } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { InlineCode } from "@/components/agent/agent-quiz-card/InlineCode";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { fencedCode } from "@/lib/quiz/savedAnswer";
import type { QuizAction } from "@/lib/quiz/progress";
import { cn } from "@/lib/utils";
import type { QuizQuestion } from "@/models/quiz.model";

const LETTERS = "ABCD";
const RIGHT = "text-green-600 dark:text-green-500";

type Mark = "right" | "wrong" | undefined;

function markOf(index: number, question: QuizQuestion, answer?: number): Mark {
  if (answer === undefined) return undefined;
  if (index === question.correct) return "right";
  return index === answer ? "wrong" : undefined;
}

function OptionRow({ text, index, mark, picked, answered }: {
  text: string;
  index: number;
  mark: Mark;
  picked: boolean;
  answered: boolean;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-md border px-3 py-2",
        !answered && "cursor-pointer hover:border-primary",
        !answered && picked && "border-primary bg-primary/5",
        mark === "right" && "border-green-600 bg-green-600/10 dark:border-green-500",
        mark === "wrong" && "border-destructive bg-destructive/10",
      )}
    >
      <span aria-hidden="true" className="text-xs font-semibold text-muted-foreground">{LETTERS[index]}</span>
      <span className="min-w-0 flex-1"><InlineCode text={text} /></span>
      {mark === "right" && (
        <>
          <CheckIcon aria-hidden="true" className={cn("size-4 shrink-0", RIGHT)} />
          <span className="sr-only">Correct answer</span>
        </>
      )}
      {mark === "wrong" && (
        <>
          <XIcon aria-hidden="true" className="size-4 shrink-0 text-destructive" />
          <span className="sr-only">Your answer, incorrect</span>
        </>
      )}
      <RadioGroupItem id={id} value={String(index)} className={cn("shrink-0", mark && "sr-only")} />
    </label>
  );
}

function Feedback({ question, answer }: { question: QuizQuestion; answer: number }) {
  const right = answer === question.correct;
  const Icon = right ? CheckIcon : XIcon;
  return (
    <div className="rounded-md border px-3 py-2">
      <p className={cn("flex items-center gap-2 font-semibold", right ? RIGHT : "text-destructive")}>
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {right ? "Correct!" : `Incorrect. The answer is ${LETTERS[question.correct]}.`}
      </p>
      <AgentMarkdown text={question.explanation} />
    </div>
  );
}

type Props = {
  question: QuizQuestion;
  number: number;
  total: number;
  correct: number;
  pick?: number;
  answer?: number; // submitted: shows the feedback
  waiting: boolean;
  isLast: boolean;
  canEnd: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  act: (action: QuizAction) => void;
};

// The one button that moves the quiz forward
function mainButton({ answer, pick, waiting, isLast, act }: Props) {
  if (waiting) return { label: "Preparing next question…", disabled: true };
  if (answer === undefined) {
    return { label: "Submit", disabled: pick === undefined, onClick: () => act({ type: "submit" }) };
  }
  return {
    label: isLast ? "View results" : "Next question",
    // Same button as Submit: a double click there must not skip the feedback
    onClick: (event: MouseEvent) => {
      if (event.detail < 2) act({ type: "next" });
    },
  };
}

export function QuestionView(props: Props) {
  const { question, number, total, correct, pick, answer, waiting, isLast, canEnd, headingRef, act } = props;
  const headingId = useId();
  const answered = answer !== undefined;
  const chosen = answer ?? pick;
  const { label, ...button } = mainButton(props);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <div className="flex justify-between gap-2 text-xs font-medium text-muted-foreground">
          <span>Question {number} of {total}</span>
          <span>{correct} correct</span>
        </div>
        <div aria-hidden="true" className="mt-1 flex gap-1">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-sm", i < number ? "bg-primary" : "bg-muted")} />
          ))}
        </div>
      </div>
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="font-semibold outline-hidden">
        <InlineCode text={question.question} />
      </h3>
      {question.code && <AgentMarkdown text={fencedCode(question.code)} />}
      <RadioGroup
        aria-labelledby={headingId}
        disabled={answered}
        value={chosen === undefined ? "" : String(chosen)}
        onValueChange={(value) => act({ type: "pick", option: Number(value) })}
      >
        {question.options.map((option, i) => (
          <OptionRow
            key={i}
            index={i}
            text={option}
            mark={markOf(i, question, answer)}
            picked={chosen === i}
            answered={answered}
          />
        ))}
      </RadioGroup>
      {/* Mounted before its text, or screen readers miss the announcement */}
      <div role="status">{answered && <Feedback question={question} answer={answer} />}</div>
      <div className="flex flex-wrap justify-end gap-2">
        {canEnd && (
          <Button onClick={() => act({ type: "end" })} size="sm" type="button" variant="ghost">
            End quiz
          </Button>
        )}
        <Button size="sm" type="button" {...button}>{label}</Button>
      </div>
    </div>
  );
}
