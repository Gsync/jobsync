"use server";

import type { UIMessage } from "ai";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { requireUser } from "./shared";
import { APP_CONSTANTS } from "@/lib/constants";
import { serializeByUser } from "@/lib/jobs/serializeByUser";
import { keepNewerProgress } from "@/lib/quiz/merge";
import { quizPartOf } from "@/lib/quiz/parts";
import { QUIZ_PART_TYPE } from "@/models/quiz.model";

// Undefined when there is no chat, or none that can be read
async function readStoredMessages(userId: string): Promise<UIMessage[] | undefined> {
  const row = await prisma.chatConversation.findUnique({ where: { userId }, select: { messages: true } });
  if (!row) return undefined;
  try {
    const messages = JSON.parse(row.messages);
    const readable = Array.isArray(messages) && messages.every((message) => Array.isArray(message?.parts));
    if (readable) return messages;
  } catch {
    // Reported below with the other unreadable shapes
  }
  console.error("Stored chat conversation was unreadable; its quiz answers can't be kept.");
  return undefined;
}

function serializeMessages(messages: UIMessage[]): string {
  return JSON.stringify(messages.slice(-APP_CONSTANTS.AGENT_CHAT_MAX_STORED_MESSAGES));
}

function isQuizMessage(message: UIMessage | undefined): boolean {
  if (message?.role !== "assistant" || typeof message.id !== "string" || !Array.isArray(message.parts)) return false;
  return message.parts.some((part) => part.type === QUIZ_PART_TYPE && !!quizPartOf(message, part.id ?? ""));
}

export const getChatConversation = async (): Promise<{
  success: boolean;
  data?: UIMessage[];
  message?: string;
}> => {
  try {
    const user = await requireUser();

    const row = await prisma.chatConversation.findUnique({
      where: { userId: user.id },
    });
    if (!row) return { success: true, data: [] };

    // A corrupt row must not break the whole dashboard layout, which awaits
    // this on every render — an empty transcript is the safe answer.
    try {
      return { success: true, data: JSON.parse(row.messages) as UIMessage[] };
    } catch {
      console.error("Chat conversation JSON was unreadable; returning empty.");
      return { success: true, data: [] };
    }
  } catch (error) {
    return handleError(error, "Failed to load the conversation.");
  }
};

export const saveChatConversation = async (
  messages: UIMessage[],
): Promise<{ success: boolean; conversationId?: string; message?: string }> => {
  try {
    const user = await requireUser();

    const { id } = await serializeByUser(user.id, async () => {
      const stored = await readStoredMessages(user.id);
      const serialized = serializeMessages(keepNewerProgress(messages, stored ?? []));
      return prisma.chatConversation.upsert({
        where: { userId: user.id },
        update: { messages: serialized },
        create: { userId: user.id, messages: serialized },
        select: { id: true },
      });
    });

    return { success: true, conversationId: id };
  } catch (error) {
    return handleError(error, "Failed to save the conversation.");
  }
};

// Never creates the row, so a turn finishing after Clear cannot restore it.
export const updateChatConversation = async (
  messages: UIMessage[],
): Promise<{ success: boolean; message?: string }> => {
  try {
    const user = await requireUser();

    await serializeByUser(user.id, async () => {
      const stored = await readStoredMessages(user.id);
      await prisma.chatConversation.updateMany({
        where: { userId: user.id },
        data: { messages: serializeMessages(keepNewerProgress(messages, stored ?? [])) },
      });
    });

    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to save the conversation.");
  }
};

// The stored chat with the quiz message put in, or undefined when it has moved on
function withQuizMessage(stored: UIMessage[], message: UIMessage, afterMessageId: string): UIMessage[] | undefined {
  if (stored.some(({ id }) => id === message.id)) {
    const [merged] = keepNewerProgress([message], stored);
    return stored.map((other) => (other.id === message.id ? merged : other));
  }
  return stored.at(-1)?.id === afterMessageId ? [...stored, message] : undefined;
}

// Never creates the row, so an answer saved after Clear can't restore the chat.
export const saveQuizMessage = async ({ message, afterMessageId }: {
  message: UIMessage;
  afterMessageId: string;
}): Promise<{ success: boolean; message?: string }> => {
  try {
    const user = await requireUser();
    if (!isQuizMessage(message)) return { success: false, message: "Only a quiz can be saved this way." };

    await serializeByUser(user.id, async () => {
      const stored = await readStoredMessages(user.id);
      const next = stored && withQuizMessage(stored, message, afterMessageId);
      if (!next) return;
      await prisma.chatConversation.updateMany({
        where: { userId: user.id },
        data: { messages: serializeMessages(next) },
      });
    });

    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to save the quiz.");
  }
};

export const clearChatConversation = async (): Promise<{
  success: boolean;
  message?: string;
}> => {
  try {
    const user = await requireUser();

    // deleteMany, not delete: deleting a row that does not exist must not
    // throw, since Clear is the hard reset and has to always work.
    // Queued, or a save that has read the chat would write it back.
    await serializeByUser(user.id, () =>
      prisma.chatConversation.deleteMany({ where: { userId: user.id } }));

    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to clear the conversation.");
  }
};
