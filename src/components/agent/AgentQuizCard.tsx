"use client";

import { useEffect, useRef, type ReactNode, type Ref } from "react";
import type { ToolUIPart, UIMessage } from "ai";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { QuestionView } from "@/components/agent/agent-quiz-card/QuestionView";
import { QuizHeader } from "@/components/agent/agent-quiz-card/QuizHeader";
import { QuizNotice } from "@/components/agent/agent-quiz-card/QuizNotice";
import { ResultsView } from "@/components/agent/agent-quiz-card/ResultsView";
import { Button } from "@/components/ui/button";
import { APP_CONSTANTS } from "@/lib/constants";
import {
  currentQuestion, quizScore, quizView, type QuizAction, type QuizView,
} from "@/lib/quiz/progress";
import { cn } from "@/lib/utils";
import {
  AGENT_DIRECT_INVOKE_PART_TYPE, quizInvokeParts, type AgentQuizResult, type QuizRequest,
} from "@/models/agent.model";
import type { QuizPartData } from "@/models/quiz.model";

type Props = { messageId: string; part: ToolUIPart; running: boolean; children?: ReactNode };
type Session = NonNullable<ReturnType<ReturnType<typeof useAgentChat>["quiz"]["read"]>>;

// Focuses the heading when the screen changes, never on mount or on arrivals
function useFocusOnChange(screen: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    if (screen.startsWith("question") || screen === "results") ref.current?.focus();
  }, [screen]);
  return ref;
}

// The question on screen: the one being asked, or the one just answered
function screenOf(session: Session | undefined): { view?: QuizView; key: string; index?: number } {
  if (!session) return { key: "none" };
  const { data: { questions, target }, progress, done } = session;
  const view = quizView(progress, { questions, target, done });
  if (view === "question") {
    const index = currentQuestion(progress);
    return { view, key: `question ${index}`, index };
  }
  const answered = view === "feedback" || view === "waiting";
  return { view, key: view, index: answered ? progress.answers.at(-1)!.q : undefined };
}

function arrivedNotice(count: number): string {
  return `Stopped. ${count} ${count === 1 ? "question" : "questions"} arrived.`;
}

function shortfallOf(output?: AgentQuizResult): string | undefined {
  if (output?.status !== "ok" || output.stopped) return undefined;
  const missing = output.requested - output.questionCount;
  if (missing <= 0) return undefined;
  return `${output.questionCount} questions. The AI couldn't produce the other ${missing}.`;
}

// The click that asked for this quiz, when its job never loaded. An empty job
// id is kept: dropping it would quiz the user on the open page's job.
function clickedRequest(messages: UIMessage[], messageId: string): QuizRequest {
  const request = messages[messages.findIndex(({ id }) => id === messageId) - 1];
  const click = request?.parts.find((part) => part.type === AGENT_DIRECT_INVOKE_PART_TYPE);
  if (!click) return {};
  const { jobId, more } = (click as { data: QuizRequest }).data;
  return { ...(jobId !== undefined && { jobId }), ...(more && { more }) };
}

function retryRequest({ job, target }: QuizPartData): QuizRequest {
  return { jobId: job.id, ...(target === APP_CONSTANTS.QUIZ_MORE_COUNT && { more: true }) };
}

type ScreenProps = {
  session: Session;
  view?: QuizView;
  index?: number;
  output?: AgentQuizResult;
  headingRef: Ref<HTMLHeadingElement>;
  act: (action: QuizAction) => void;
};

function QuizScreen({ session: { data: { job, questions }, progress }, view, index, output, headingRef, act }: ScreenProps) {
  if (index === undefined) {
    return (
      <ResultsView
        jobId={job.id}
        questions={questions}
        progress={progress}
        shortfall={shortfallOf(output)}
        headingRef={headingRef}
        act={act}
      />
    );
  }
  const onQuestion = view === "question";
  const last = onQuestion ? undefined : progress.answers.at(-1);
  const answered = progress.answers.length;
  const stopped = output?.status === "ok" && output.stopped;
  // The total on screen, so a reply finishing doesn't rename the button
  const isLast = answered >= progress.total || (!!stopped && !progress.round && answered >= questions.length);
  return (
    <QuestionView
      question={questions[index]}
      number={onQuestion ? answered + 1 : answered}
      total={progress.total}
      correct={quizScore(progress, questions).correct}
      pick={progress.pick}
      answer={last?.pick}
      waiting={view === "waiting"}
      isLast={isLast}
      canEnd={answered > 0 && !(view === "feedback" && isLast)}
      headingRef={headingRef}
      act={act}
    />
  );
}

// One card for the whole call, so finishing never remounts the question
export function AgentQuizCard({ messageId, part, children }: Props) {
  const { quiz, messages, busy, preflight, sendMessage } = useAgentChat();
  const session = quiz.read(messageId, part.toolCallId);
  const output = part.state === "output-available" ? (part.output as AgentQuizResult) : undefined;
  const { view, key, index } = screenOf(session);
  const headingRef = useFocusOnChange(key);

  const questions = session?.data.questions ?? [];
  const hasQuestions = questions.length > 0;
  const errored = part.state === "output-error";
  const failed = !hasQuestions && (errored || output?.status === "generation_failed");
  const stopped = output?.status === "ok" && output.stopped;
  const onLastMessage = messages.at(-1)?.id === messageId;

  const tryAgain = () =>
    sendMessage({
      parts: quizInvokeParts("Technical quiz", session ? retryRequest(session.data) : clickedRequest(messages, messageId)),
    });

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", (session || output || errored) && "rounded-sm border p-3 text-sm")}>
      {session && <QuizHeader job={session.data.job} question={questions[index ?? -1]} />}
      {!hasQuestions && children}
      {session && hasQuestions ? (
        <QuizScreen
          session={session}
          view={view}
          index={index}
          output={output}
          headingRef={headingRef}
          act={(action) => quiz.act(messageId, part.toolCallId, action)}
        />
      ) : (
        <>
          {errored && <p>That could not be completed. Try asking again.</p>}
          {output && <QuizNotice output={output} />}
        </>
      )}
      {failed && onLastMessage && (
        <Button
          className="self-start"
          disabled={busy || !preflight.ok}
          onClick={tryAgain}
          size="sm"
          type="button"
          variant="outline"
        >
          Try again
        </Button>
      )}
      {stopped && hasQuestions && <p className="text-xs text-muted-foreground">{arrivedNotice(questions.length)}</p>}
      {session && (
        <p className="text-xs text-muted-foreground">Questions and answers are AI-generated and can be wrong.</p>
      )}
    </div>
  );
}
