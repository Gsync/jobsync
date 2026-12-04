import { simulateReadableStream, type LanguageModel, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { QueuedSpan } from "@/lib/telemetry/otlp";
import type { PageContext } from "@/models/agent.model";
import { loadTelemetry, mockFetchOk, type TelemetryEnv } from "./helpers";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

export const finishPart = (unified: "stop" | "tool-calls" | "length" | "content-filter" | "error"): LanguageModelV4StreamPart =>
  ({ type: "finish", finishReason: { unified, raw: undefined }, usage });

export const textParts = (text: string): LanguageModelV4StreamPart[] => [
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: text },
  { type: "text-end", id: "t1" },
];

export const textReply = (text: string) => [...textParts(text), finishPart("stop")];

// The body ends without its finish part
export const unfinishedReply = (text: string) => textParts(text).slice(0, 2);

export const toolCallReply = (toolName: string, input: object): LanguageModelV4StreamPart[] => [
  { type: "tool-call", toolCallId: "call-1", toolName, input: JSON.stringify(input) },
  finishPart("tool-calls"),
];

export function chunkModel(chunks: LanguageModelV4StreamPart[][]): LanguageModel {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [{ type: "stream-start" as const, warnings: [] }, ...chunks[call++]!],
      }),
    }),
  });
}

// Sends some text, then waits until the turn is cancelled, as a provider does
export function hangingModel(onText: () => void): LanguageModel {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t1" });
          controller.enqueue({ type: "text-delta", id: "t1", delta: "Half an" });
          abortSignal!.addEventListener("abort", () => controller.error(abortSignal!.reason));
          setTimeout(onText, 5);
        },
      }),
    }),
  });
}

export function queuedSpans(env: TelemetryEnv): QueuedSpan[] {
  const queues = globalThis as typeof globalThis & {
    phoenixStateGlobal?: { spans: QueuedSpan[] };
    telemetryStateGlobal?: { spans: QueuedSpan[] };
  };
  return (env.phoenix ? queues.phoenixStateGlobal : queues.telemetryStateGlobal)?.spans ?? [];
}

export async function drain(stream: ReadableStream<unknown>): Promise<string> {
  const chunks: string[] = [];
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    chunks.push(JSON.stringify(next.value));
  }
  return chunks.join("\n");
}

export async function runTurn(options: {
  env: TelemetryEnv;
  chunks?: LanguageModelV4StreamPart[][];
  model?: LanguageModel;
  messages: UIMessage[];
  pageContext?: PageContext;
  pastedText?: string;
  conversationId?: string;
  onStart?: (controller: AbortController) => void;
}): Promise<{ spans: QueuedSpan[]; turn: QueuedSpan; stream: string }> {
  const { env, chunks = [], messages, pageContext, pastedText, conversationId } = options;
  mockFetchOk();
  await loadTelemetry(env);
  const { runChatTurn } = await import("@/lib/agent/turn/chatTurn");
  const { buildModelMessages } = await import("@/lib/agent/memory/modelMessages");
  const prepared = await buildModelMessages({ messages, pageContext, pastedText });
  if (!prepared.ok) throw new Error("the test's messages are invalid");

  const controller = new AbortController();
  options.onStart?.(controller);
  const stream = await drain(runChatTurn({
    userId: "user-1", messages, modelMessages: prepared.modelMessages,
    historyDropped: prepared.historyDropped, pageContext, pastedText, conversationId,
    ai: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: 16384, model: options.model ?? chunkModel(chunks) },
    requestSignal: controller.signal,
  }));
  const spans = [...queuedSpans(env)];
  return { spans, turn: spans.find((span) => span.name === "agent.chat.turn")!, stream };
}
