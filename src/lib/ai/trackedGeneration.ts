import "server-only";

import { generateText, type FinishReason, type LanguageModel, type LanguageModelUsage } from "ai";
import { ollamaTimingAttrs, readOllamaTimings, type OllamaTimings } from "@/lib/ai/ollamaTimings";
import { startAiCall } from "@/lib/aiUsage/tracker";
import { genAiRequestAttrs, genAiResponseAttrs, withSpan, type Surface } from "@/lib/telemetry";
import type { AiUsageFeature } from "@/models/aiUsage.model";

type TrackedAi = {
  provider: string;
  modelName: string;
  model: LanguageModel;
  numCtx?: number;
};

export async function runTrackedGeneration(input: {
  userId: string;
  feature: AiUsageFeature;
  spanName: string;
  surface: Surface;
  ai: TrackedAi;
  system: string;
  prompt: string;
  temperature: number;
  abortSignal?: AbortSignal;
  attrs?: Record<string, unknown>;
  maxRetries?: number;
}): Promise<{ text: string; usage: LanguageModelUsage; finishReason: FinishReason; ollama?: OllamaTimings }> {
  const { ai, surface, system, prompt, temperature, abortSignal, maxRetries } = input;
  const request = { provider: ai.provider, model: ai.modelName, numCtx: ai.numCtx };
  const attrs = { ...genAiRequestAttrs({ ...request, surface, system, prompt, temperature }), ...input.attrs };

  return withSpan(input.spanName, attrs, async (span) => {
    const tracker = startAiCall({ userId: input.userId, feature: input.feature, ...request });
    let generated;
    try {
      generated = await generateText({
        model: ai.model,
        instructions: system,
        prompt,
        temperature,
        abortSignal,
        providerOptions: {
          // Ollama ignores the top-level temperature the provider sends
          ollama: { options: { ...(ai.numCtx !== undefined && { num_ctx: ai.numCtx }), temperature } },
          openaiCompatible: { chat_template_kwargs: { enable_thinking: false } },
        },
        // AI SDK 7 drops the body by default; Ollama's timings live in it
        ...(ai.provider === "ollama" && { include: { responseBody: true } }),
        ...(maxRetries !== undefined && { maxRetries }),
      });
    } catch (error) {
      void tracker.finish({ error, abortedBy: abortSignal });
      throw error;
    }

    const { text, usage, finishReason } = generated;
    const ollama = readOllamaTimings(generated.response?.body);
    void tracker.finish({ usage, finishReason, abortedBy: abortSignal });
    span.setAttrs({ ...genAiResponseAttrs({ text, usage, finishReason }), ...ollamaTimingAttrs(ollama) });
    return { text, usage, finishReason, ollama };
  });
}
