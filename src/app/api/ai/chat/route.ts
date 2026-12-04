import "server-only";

import { auth } from "@/auth";
import { NextRequest, NextResponse } from "next/server";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { getModel } from "@/lib/ai/providers";
import { checkRateLimit } from "@/lib/ai/rate-limiter";
import { AgentChatRequestSchema } from "@/models/agent.schema";
import { log } from "@/lib/telemetry";
import { mapAgentError } from "@/lib/agent/errors";
import { resolvePastedText } from "@/lib/agent/memory/paste";
import { buildModelMessages } from "@/lib/agent/memory/modelMessages";
import { runChatTurn } from "@/lib/agent/turn/chatTurn";
import { resolveAiConfig } from "@/lib/ai/aiConfig";
import { getChatConversation, saveChatConversation } from "@/actions/agentChat.actions";
import {
  committedChoice, mergeCommittedResults, replayCommittedChoice,
} from "@/lib/agent/turn/mergeCommittedResults";
import { heldChoiceIdOf, reasonlessCancelFor } from "@/lib/agent/turn/runToolDirect";
import { endCancelledTurn } from "@/lib/agent/turn/cancelledTurn";

// A result saved after Stop must survive the browser's stale copy.
async function withCommittedResults(incoming: UIMessage[], userId: string, clickId?: string) {
  const stored = await getChatConversation();
  if (!stored.success) {
    log.warn("Failed to load the chat conversation before saving", { userId, message: stored.message });
    return { messages: incoming, loaded: false };
  }
  const data = stored.data ?? [];
  const replay = clickId ? committedChoice(data, clickId) : undefined;
  return { messages: mergeCommittedResults(incoming, data), loaded: true, replay };
}

export const POST = async (req: NextRequest) => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!session || !userId) {
    return NextResponse.json({ error: "Not Authenticated" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(userId, "chat");
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${Math.ceil(rateLimit.resetIn / 1000)} seconds.` },
      { status: 429 },
    );
  }

  const parsed = AgentChatRequestSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
  }

  const incoming = parsed.data.messages as UIMessage[];
  const clickId = heldChoiceIdOf(incoming.at(-1));
  const { messages, loaded, replay } = await withCommittedResults(incoming, userId, clickId);
  const { pageContext } = parsed.data;

  // A re-sent click (Continue after Stop) must not append the same answer twice.
  if (replay) return replayCommittedChoice(replay);
  if (clickId && !loaded) {
    return NextResponse.json(
      { error: "Couldn't load your chat to apply this choice. Try again in a moment." },
      { status: 503 },
    );
  }

  // A blank Cancel is a stop; saving it before model setup keeps a reload cancelled.
  const cancelledCallId = reasonlessCancelFor(messages.at(-1));
  if (cancelledCallId) return endCancelledTurn(messages, cancelledCallId);

  // Write-on-receipt. The user's message and the posting they pasted are the
  // expensive half to reproduce, so they are durable before the model is
  // called — a reload, an error or a stop() mid-stream cannot lose them.
  const { conversationId } = await saveChatConversation(messages);

  let resolved;
  try {
    resolved = await resolveAiConfig(userId, "chat", { requireConfigured: true });
  } catch (error) {
    log.error("Failed to read AI settings for chat", { userId, error: String(error) });
    return NextResponse.json(
      { error: "Couldn't load your AI settings. Try again in a moment." },
      { status: 503 },
    );
  }
  if (!resolved.ok) {
    return NextResponse.json(
      { error: "No AI model is configured. Pick one in Settings to use the assistant." },
      { status: 503 },
    );
  }
  const { provider, modelName } = resolved.config;
  const errorContext = { provider, model: modelName };

  let model;
  try {
    model = await getModel(provider, modelName, userId);
  } catch (error) {
    return NextResponse.json({ error: mapAgentError(error, errorContext) }, { status: 503 });
  }

  const pastedText = resolvePastedText(messages);

  const prepared = await buildModelMessages({ messages, pageContext, pastedText });
  if (!prepared.ok) {
    return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
  }
  const { modelMessages, historyDropped } = prepared;

  return createUIMessageStreamResponse({
    stream: runChatTurn({
      userId, messages, modelMessages, historyDropped, pageContext, pastedText, conversationId,
      ai: { ...resolved.config, model }, requestSignal: req.signal,
    }),
  });
};
