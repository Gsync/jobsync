import "server-only";

import { generateText, type FinishReason, type LanguageModel, type LanguageModelUsage } from "ai";
import { startAiCall } from "@/lib/aiUsage/tracker";
import { rateGateEnabled } from "@/lib/ai/rateGate";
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
}): Promise<{ text: string; usage: LanguageModelUsage; finishReason: FinishReason }> {
  const { ai, surface, system, prompt, temperature, abortSignal } = input;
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
        // Fork: with the rate gate on, its fetch already retries 429s at the
        // provider's reset time; the SDK's own quick retries would only spend
        // more of the minute's allowance.
        ...(rateGateEnabled() && { maxRetries: 0 }),
        providerOptions: {
          ...(ai.numCtx !== undefined && { ollama: { options: { num_ctx: ai.numCtx } } }),
          openaiCompatible: { chat_template_kwargs: { enable_thinking: false } },
        },
      });
    } catch (error) {
      void tracker.finish({ error, abortedBy: abortSignal });
      throw error;
    }

    const { text, usage, finishReason } = generated;
    void tracker.finish({ usage, finishReason, abortedBy: abortSignal });
    span.setAttrs(genAiResponseAttrs({ text, usage, finishReason }));
    return { text, usage, finishReason };
  });
}
