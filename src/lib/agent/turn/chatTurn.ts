import "server-only";

import {
  createUIMessageStream, InvalidToolInputError, isStepCount, NoSuchToolError, streamText, toUIMessageStream,
  type LanguageModel, type LanguageModelUsage, type ModelMessage, type UIMessage, type UIMessageChunk,
} from "ai";
import { APP_CONSTANTS, TEMPERATURES } from "@/lib/constants";
import type { AiConfig } from "@/lib/ai/aiConfig";
import { addOllamaTimings, readOllamaTimings, type OllamaTimings } from "@/lib/ai/ollamaTimings";
import { startAiCall, statusOf, usageOfSteps, type TokenUsage } from "@/lib/aiUsage/tracker";
import { contentAttrs, genAiRequestAttrs, PHOENIX_ENABLED, runInSpan, startSpan, SURFACES } from "@/lib/telemetry";
import { AGENT_TURN_TIMEOUT_PART_TYPE, type PageContext } from "@/models/agent.model";
import { askedQuestions } from "@/lib/quiz/parts";
import { mapAgentError } from "../errors";
import { agentChatSystemPrompt } from "../prompt";
import { findChatAddedJobId } from "../steps/jobLookup";
import type { NestedGenerationGuard } from "../steps/nestedGeneration";
import { buildAgentActiveTools, buildAgentStopWhen, buildAgentToolApproval, buildAgentTools } from "../tools";
import { traceModelCalls } from "./modelCallSpans";
import { persistTurn } from "./persistTurn";
import { repairStringifiedInput } from "./repairToolInput";
import { directCallFor, recordToolProgress, runToolDirect, type DirectRun } from "./runToolDirect";
import { measureTurnPrefix, type TurnPrefixMetrics } from "./turnMetrics";
import { traceTools } from "./traceTools";
import { turnInputText, turnOutputText } from "./turnContent";
import { buildTurnLogFields, endTurnSpan, markTurn } from "./turnLog";

// The model answers an invalid call next step; the SDK also passes its message
function isInvalidToolCall(error: unknown): boolean {
  return typeof error === "string" || NoSuchToolError.isInstance(error) || InvalidToolInputError.isInstance(error);
}

export function runChatTurn(input: {
  userId: string;
  messages: UIMessage[];
  modelMessages: ModelMessage[];
  historyDropped: number;
  pageContext?: PageContext;
  pastedText?: string;
  // Absent when saving the conversation failed
  conversationId?: string;
  ai: AiConfig & { model: LanguageModel };
  requestSignal: AbortSignal;
}): ReadableStream<UIMessageChunk> {
  const { userId, messages, modelMessages, historyDropped, pageContext, pastedText, requestSignal } = input;
  // Switches with add_job's schema on the same pastedText (buildAddJobTool)
  const system = agentChatSystemPrompt(pastedText);
  const { provider, modelName, model, numCtx } = input.ai;
  const errorContext = { provider, model: modelName };

  // A client disconnect must cancel the model and its nested tools.
  const turnTimeout = AbortSignal.timeout(APP_CONSTANTS.AGENT_CHAT_TIMEOUT_MS);
  const turnSignal = AbortSignal.any([requestSignal, turnTimeout]);
  // Only the server knows the deadline fired; the client sees a bare abort.
  let onTurnTimeout: (() => void) | undefined;

  // Written inside execute, read in onEnd, which runs after it.
  let timings: OllamaTimings | undefined;
  const stepMax: { maxStepPromptTokens?: number; maxStepOutputTokens?: number } = {};
  let prefixMetrics: TurnPrefixMetrics | undefined;

  // The inner onEnd totals all steps before the outer onEnd records usage.
  let turnUsage: LanguageModelUsage | undefined;
  let turnFinishReason: string | undefined;
  // On abort only completed steps report usage.
  let turnAbortUsage: TokenUsage | undefined;

  // Nested calls record their own time, which the turn subtracts.
  const nestedGuard: NestedGenerationGuard = { running: false, elapsedMs: 0 };

  let turnUsageTracker: ReturnType<typeof startAiCall> | undefined;
  let direct: Promise<DirectRun> | undefined;

  const turnSpan = startSpan("agent.chat.turn", {
    ...genAiRequestAttrs({
      provider,
      model: modelName,
      temperature: TEMPERATURES.ANALYSIS,
      numCtx,
      surface: SURFACES.AGENT_CHAT,
      system,
      prompt: modelMessages,
    }),
    "jobsync.user_id": userId,
    ...(PHOENIX_ENABLED && { "session.id": input.conversationId }),
  });

  const modelCalls = traceModelCalls(turnSpan, {
    provider, model: modelName, temperature: TEMPERATURES.ANALYSIS, numCtx,
  });

  // The SDK rewraps mapped errors. Log each failure once across both streams.
  const alreadyMapped = new Set<string>();
  // A provider connection failure bypasses streamText's onEnd.
  let turnError: unknown;
  const mapTurnError = (error: unknown): string =>
    runInSpan(turnSpan, () => {
      if (!isInvalidToolCall(error)) turnError ??= error;
      const message = error instanceof Error ? error.message : "";
      if (alreadyMapped.has(message)) return message;
      const mapped = mapAgentError(error, errorContext);
      alreadyMapped.add(mapped);
      return mapped;
    });

  return createUIMessageStream({
    originalMessages: messages,
    execute: ({ writer }) =>
      runInSpan(turnSpan, async () => {
        onTurnTimeout = () => {
          if (requestSignal.aborted) return;
          writer.write({ type: AGENT_TURN_TIMEOUT_PART_TYPE, data: {}, transient: true });
        };
        turnTimeout.addEventListener("abort", onTurnTimeout, { once: true });
        const progress = recordToolProgress(writer);
        const call = directCallFor(messages.at(-1));
        const tools = traceTools(buildAgentTools({
          userId,
          pastedText,
          pageContext,
          addedJobId: findChatAddedJobId(messages),
          quizRequest: call?.quiz,
          fromQuiz: call?.fromQuiz,
          // The full chat, not the windowed copy, or old questions could repeat
          quizAsked: (jobId) => askedQuestions(messages, jobId),
          model,
          provider,
          modelName,
          writer: progress.writer,
          nestedGuard,
        }));
        const toolApproval = buildAgentToolApproval(pastedText, userId);
        // Every tool stays built, so history, direct runs and approvals keep them
        const activeTools = buildAgentActiveTools(messages.at(-1));
        direct = call ? runToolDirect({
          call, tools, toolApproval, writer, lastProgress: progress.lastProgress,
          messages: modelMessages, abortSignal: turnSignal, onError: mapTurnError,
        }) : undefined;
        const routedMessages = direct ? (await direct).messages : modelMessages;
        if (!routedMessages) return;
        turnUsageTracker = startAiCall({ userId, feature: "agent_chat", provider, model: modelName, numCtx });
        prefixMetrics = measureTurnPrefix({
          userId,
          system,
          tools: activeTools ? Object.fromEntries(activeTools.map((name) => [name, tools[name]])) : tools,
          modelMessages: routedMessages,
        });
        const result = streamText({
          model,
          instructions: system,
          messages: routedMessages,
          tools,
          activeTools,
          toolApproval,
          // Fixes it in place: a retry costs a whole thinking step
          repairToolCall: repairStringifiedInput,
          stopWhen: [isStepCount(APP_CONSTANTS.AGENT_CHAT_MAX_STEPS), ...buildAgentStopWhen()],
          // Argument extraction wants determinism.
          temperature: TEMPERATURES.ANALYSIS,
          abortSignal: turnSignal,
          providerOptions: {
            // qwen3.5 selected add_job 7/7 with thinking enabled versus 1/7 without.
            // options.temperature: Ollama ignores the provider's top-level one
            ollama: {
              think: true,
              options: { ...(numCtx !== undefined && { num_ctx: numCtx }), temperature: TEMPERATURES.ANALYSIS },
            },
            // Mirrors ollama.think; servers that ignore it follow their preset.
            openaiCompatible: { chat_template_kwargs: { enable_thinking: true } },
            // Replay history as text, not item_references to OpenAI storage.
            openai: { store: false },
          },
          include: { rawChunks: true },
          ...modelCalls.callbacks,
          onStepEnd: ({ usage }) => {
            if (usage.inputTokens !== undefined) {
              stepMax.maxStepPromptTokens = Math.max(stepMax.maxStepPromptTokens ?? 0, usage.inputTokens);
            }
            if (usage.outputTokens !== undefined) {
              stepMax.maxStepOutputTokens = Math.max(stepMax.maxStepOutputTokens ?? 0, usage.outputTokens);
            }
          },
          // Only visible output counts. Ollama also emits empty deltas while thinking.
          onChunk: ({ chunk }) => {
            if (chunk.type === "raw") {
              const step = readOllamaTimings(chunk.rawValue);
              if (step) timings = addOllamaTimings(timings, step);
              return;
            }
            if (
              (chunk.type === "text-delta" && chunk.text.length > 0) ||
              chunk.type === "tool-input-start"
            ) {
              turnUsageTracker?.markFirstToken();
            }
          },
          onAbort: ({ steps }) => {
            turnAbortUsage = usageOfSteps(steps);
          },
          // Capture the model result before the outer stream ends the span.
          onEnd: ({ usage, finishReason }) => {
            turnUsage = usage;
            turnFinishReason = finishReason;
          },
        });
        // The merged stream supplies start/finish and catches its own errors.
        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            tools,
            onError: mapTurnError,
          }),
        );
      }),
    onEnd: async ({ messages: finalMessages, responseMessage, isAborted, finishReason }) => {
      // A finished turn must not leave a closure pinned on the 360s timer.
      if (onTurnTimeout) turnTimeout.removeEventListener("abort", onTurnTimeout);
      const fields = {
        ...buildTurnLogFields({
          provider, model: modelName, responseMessage, aborted: isAborted,
          pasteChars: pastedText?.length ?? 0, messageCount: finalMessages.length,
          historyDropped, prefixMetrics,
        }),
        ...timings,
        ...stepMax,
      };
      // Cancellation can fire before the SDK sets isAborted.
      const aborted = isAborted || turnSignal.aborted;
      // A turn without a model call reports through the UI stream
      const endReason = turnUsageTracker ? turnFinishReason : finishReason;
      const status = statusOf({ finishReason: endReason, error: turnError, abortedBy: turnSignal });
      const failure = status === "error" ? (turnError ?? endReason) : status;
      modelCalls.endOpen(failure);
      markTurn(turnSpan, status, failure);
      if (PHOENIX_ENABLED) {
        turnSpan.setAttrs(contentAttrs({
          input: turnInputText(messages),
          output: turnOutputText(messages, responseMessage),
        }));
      }
      endTurnSpan(turnSpan, fields, { usage: turnUsage, finishReason: turnFinishReason });
      void turnUsageTracker?.finish({
        usage: aborted ? turnAbortUsage : turnUsage,
        finishReason: turnFinishReason,
        error: turnError,
        abortedBy: turnSignal,
        excludeMs: nestedGuard.elapsedMs,
      });
      // A disconnect ends the stream while a direct write may still be running.
      // Its failure already reached the stream's onError.
      const committed = aborted ? (await direct?.catch(() => undefined))?.committed : undefined;
      await persistTurn({ messages, finalMessages, aborted, committed });
    },
    // The outer stream passes the error directly.
    onError: mapTurnError,
  });
}
