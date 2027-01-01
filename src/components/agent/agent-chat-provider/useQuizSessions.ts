import { useCallback, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";
import { saveQuizMessage } from "@/actions/agentChat.actions";
import { finishStoppedQuiz } from "@/lib/quiz/finishStopped";
import { hasQuizCall, quizPartOf, quizProgressOf } from "@/lib/quiz/parts";
import { newQuizProgress, quizAtRisk, reduceQuiz, type QuizAction } from "@/lib/quiz/progress";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import type { AgentAddQuestionResult } from "@/models/agent.model";
import {
  QUIZ_PART_TYPE, QUIZ_PROGRESS_PART_TYPE, type QuizPartData, type QuizProgress,
} from "@/models/quiz.model";

type DataPart = { type: string; id?: string };
type LiveProgress = ReadonlyMap<string, QuizProgress>;
type QuizSession = { data: QuizPartData; progress: QuizProgress; done: boolean };

// Some providers reuse a tool call id in a later turn
const progressKey = (message: UIMessage, toolCallId: string) => `${message.id}:${toolCallId}`;

function quizIds(message: UIMessage): string[] {
  return (message.parts as DataPart[]).flatMap(({ type, id }) => (type === QUIZ_PART_TYPE && id ? [id] : []));
}

function withProgress(message: UIMessage, progress: LiveProgress): UIMessage {
  const ids = quizIds(message).filter((id) => progress.has(progressKey(message, id)));
  if (ids.length === 0) return message;
  const kept = (message.parts as DataPart[]).filter(({ type, id }) =>
    type !== QUIZ_PROGRESS_PART_TYPE || !ids.includes(id ?? ""));
  const parts = ids.map((id) => ({ type: QUIZ_PROGRESS_PART_TYPE, id, data: progress.get(progressKey(message, id)) }));
  return { ...message, parts: [...kept, ...parts] as UIMessage["parts"] };
}

function sessionOf(
  message: UIMessage,
  toolCallId: string,
  { live, progress }: { live: boolean; progress: LiveProgress },
): QuizSession | undefined {
  const data = quizPartOf(message, toolCallId);
  if (!data) return undefined;
  const hasResult = message.parts.some((part) =>
    part.type === "tool-start_quiz" && part.toolCallId === toolCallId && part.state.startsWith("output-"));
  return {
    data,
    progress: progress.get(progressKey(message, toolCallId)) ?? quizProgressOf(message, toolCallId) ?? newQuizProgress(data.target),
    done: hasResult || !live,
  };
}

// Normalized texts of every question this chat put in the bank
function bankedQuestions(messages: UIMessage[]): ReadonlySet<string> {
  const items = messages.flatMap((message) => message.parts.flatMap((part) =>
    part.type === "tool-add_question" && part.state === "output-available"
      ? (part.output as AgentAddQuestionResult).items
      : []));
  return new Set(items
    .filter(({ status }) => status === "saved" || status === "merged")
    .map(({ question }) => normalizeQuestionText(question)));
}

// A lost save isn't retried: the next one sends the whole quiz again
async function saveQuiz(message: UIMessage, afterMessageId: string): Promise<void> {
  try {
    const result = await saveQuizMessage({ message, afterMessageId });
    if (!result.success) console.error("Failed to save the quiz.", result.message);
  } catch (error) {
    console.error("Failed to save the quiz.", error);
  }
}

export function useQuizSessions({ messages, setMessages, stop, streaming, demoMode }: {
  messages: UIMessage[];
  setMessages: (update: (messages: UIMessage[]) => UIMessage[]) => void;
  stop: () => Promise<void>;
  streaming: boolean;
  demoMode: boolean;
}) {
  // Kept apart from the messages: the SDK overwrites the one it is streaming.
  // The ref lets two actions in one tick build on each other.
  const [progress, setProgress] = useState<LiveProgress>(new Map());
  const progressRef = useRef(progress);
  const updateProgress = useCallback((next: LiveProgress) => {
    progressRef.current = next;
    setProgress(next);
  }, []);

  const isLive = useCallback(
    (message: UIMessage) => streaming && message === messages.at(-1),
    [messages, streaming],
  );

  const read = useCallback((messageId: string, toolCallId: string): QuizSession | undefined => {
    const message = messages.find(({ id }) => id === messageId);
    return message && sessionOf(message, toolCallId, { live: isLive(message), progress });
  }, [messages, isLive, progress]);

  // all is the chat holding the message, for the id of the one before it
  const store = useCallback((message: UIMessage, all: UIMessage[]) => {
    setMessages((prev) => prev.map((other) => (other.id === message.id ? message : other)));
    if (demoMode || quizIds(message).length === 0) return;
    const index = all.findIndex(({ id }) => id === message.id);
    void saveQuiz(message, all[index - 1]?.id ?? "");
  }, [setMessages, demoMode]);

  const act = useCallback((messageId: string, toolCallId: string, action: QuizAction) => {
    const message = messages.find(({ id }) => id === messageId);
    if (!message) return;
    const live = isLive(message);
    const session = sessionOf(message, toolCallId, { live, progress: progressRef.current });
    if (!session) return;
    const { data: { questions, target }, done } = session;
    const next = reduceQuiz(session.progress, action, { questions, target, done });
    if (next === session.progress) return;

    updateProgress(new Map(progressRef.current).set(progressKey(message, toolCallId), next));
    if (action.type === "end" && !done) void stop();
    // A live quiz is stored by finish, once its reply ends
    if (action.type === "pick" || live) return;
    store(withProgress(message, progressRef.current), messages);
  }, [messages, isLive, updateProgress, stop, store]);

  // Called from onFinish, however the reply ended. The server skips a stopped
  // reply, and saves a finished one before the stream closes.
  const finish = useCallback((reply: UIMessage, all: UIMessage[]) => {
    if (!hasQuizCall(reply)) return;
    // Absent once the chat was cleared
    const message = all.find(({ id }) => id === reply.id);
    if (message) store(withProgress(finishStoppedQuiz(message), progressRef.current), all);
  }, [store]);

  const reset = useCallback(() => updateProgress(new Map()), [updateProgress]);

  const banked = useMemo(() => bankedQuestions(messages), [messages]);
  const atRisk = useMemo(() => messages.some((message) => quizIds(message).some((id) => {
    const session = sessionOf(message, id, { live: isLive(message), progress });
    if (!session) return false;
    const { data: { questions, target }, done } = session;
    return quizAtRisk(session.progress, { questions, target, done }, banked);
  })), [messages, isLive, progress, banked]);

  return { read, act, atRisk, banked, finish, reset };
}
