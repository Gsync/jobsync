import type { ContentPart, OnLanguageModelCallEndCallback, OnLanguageModelCallStartCallback, ToolSet } from "ai";
import {
  genAiRequestAttrs, genAiResponseAttrs, PHOENIX_ENABLED, runInSpan, startSpan, SURFACES, type Span,
} from "@/lib/telemetry";

type ModelCallTrace = {
  callbacks: {
    onLanguageModelCallStart?: OnLanguageModelCallStartCallback;
    onLanguageModelCallEnd?: OnLanguageModelCallEndCallback;
  };
  // Closes a call that never ended: the thrown error, or the turn's status word
  endOpen(failure: unknown): void;
};

function replyOf(content: readonly ContentPart<ToolSet>[]) {
  const text = content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
  const toolCalls = content.filter((part) => part.type === "tool-call");
  return { text, ...(toolCalls.length > 0 && { toolCalls }) };
}

export function traceModelCalls(
  turnSpan: Span,
  request: { provider: string; model: string; temperature: number; numCtx?: number },
): ModelCallTrace {
  if (!PHOENIX_ENABLED) return { callbacks: {}, endOpen() {} };
  let open: Span | undefined;

  function endOpen(failure: unknown) {
    open?.setError(failure);
    open?.end();
    open = undefined;
  }

  return {
    endOpen,
    callbacks: {
      onLanguageModelCallStart: ({ instructions, messages }) => {
        // The SDK has no callback for a failed attempt; the next one starts
        endOpen("retried");
        open = runInSpan(turnSpan, () => startSpan("agent.chat.model_call", genAiRequestAttrs({
          ...request,
          surface: SURFACES.AGENT_CHAT,
          // The turn always passes a string
          system: instructions as string | undefined,
          prompt: messages,
        })));
      },
      onLanguageModelCallEnd: ({ usage, finishReason, content }) => {
        if (finishReason === "error") open?.setError(finishReason);
        open?.end(genAiResponseAttrs({ usage, finishReason, ...replyOf(content) }));
        open = undefined;
      },
    },
  };
}
