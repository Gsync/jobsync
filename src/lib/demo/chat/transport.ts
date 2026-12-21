import { createUIMessageStream, type ChatTransport, type UIMessage } from "ai";
import { pageContextFor } from "@/lib/agent/pageContext";
import { playScript } from "./scripts";

type SendOptions = Parameters<ChatTransport<UIMessage>["sendMessages"]>[0];

const TICK_MS = 25;

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// Answers in the browser: nothing the visitor types leaves the tab
export class DemoChatTransport implements ChatTransport<UIMessage> {
  private readonly delayMs: number;

  constructor({ delayMs = TICK_MS }: { delayMs?: number } = {}) {
    this.delayMs = delayMs;
  }

  async sendMessages({ messages, abortSignal }: SendOptions) {
    const pageContext = pageContextFor(window.location.pathname);
    const pause = (ticks: number) => wait(ticks * this.delayMs, abortSignal);
    return createUIMessageStream({
      originalMessages: messages,
      onError: () => "The demo could not play this answer. Please try again.",
      execute: async ({ writer }) => {
        try {
          await playScript({ writer, pageContext, pause }, messages.at(-1)!);
        } catch (error) {
          if (!abortSignal?.aborted) throw error;
          writer.write({ type: "abort" });
        }
      },
    });
  }

  async reconnectToStream() {
    return null;
  }
}
