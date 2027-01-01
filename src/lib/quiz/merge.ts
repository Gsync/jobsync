import type { UIMessage } from "ai";
import { quizProgressOf } from "@/lib/quiz/parts";
import { QUIZ_PROGRESS_PART_TYPE } from "@/models/quiz.model";

type ProgressPart = { type: string; id: string };

function progressParts(message: UIMessage): ProgressPart[] {
  return (message.parts as ProgressPart[]).filter((part) => part.type === QUIZ_PROGRESS_PART_TYPE);
}

function withNewerProgress(next: UIMessage, stored: UIMessage): UIMessage {
  const newer = progressParts(stored).filter(({ id }) => {
    const storedRev = quizProgressOf(stored, id)?.rev ?? -1;
    return storedRev > (quizProgressOf(next, id)?.rev ?? -1);
  });
  if (newer.length === 0) return next;

  const newerFor = (part: ProgressPart) =>
    part.type === QUIZ_PROGRESS_PART_TYPE ? newer.find(({ id }) => id === part.id) : undefined;
  const parts = (next.parts as ProgressPart[]).map((part) => newerFor(part) ?? part);
  const added = newer.filter((part) => !parts.includes(part));
  return { ...next, parts: [...parts, ...added] as UIMessage["parts"] };
}

// Several places save the whole chat; none may put older quiz answers back
export function keepNewerProgress(next: UIMessage[], stored: UIMessage[]): UIMessage[] {
  const storedById = new Map(stored.map((message) => [message.id, message]));
  return next.map((message) => {
    const match = storedById.get(message.id);
    return match ? withNewerProgress(message, match) : message;
  });
}
