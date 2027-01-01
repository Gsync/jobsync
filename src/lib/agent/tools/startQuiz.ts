import "server-only";

import { tool, type LanguageModel, type UIMessageStreamWriter } from "ai";
import { log, SURFACES } from "@/lib/telemetry";
import { numCtxFor } from "@/lib/ai/numCtx";
import { APP_CONSTANTS, TEMPERATURES } from "@/lib/constants";
import { AGENT_TOOL_DESCRIPTIONS } from "@/lib/agent/prompt";
import { AgentStartQuizSchema } from "@/models/agent.schema";
import { wrapJobPostingForModel } from "@/lib/agent/memory/paste.server";
import { resolveQuizJob } from "@/lib/agent/steps/quizJob";
import {
  runNestedGeneration,
  type NestedGenerationGuard,
  type NestedGenerationResult,
} from "@/lib/agent/steps/nestedGeneration";
import { toolStepReporter } from "@/lib/agent/steps/progress";
import {
  TECHNICAL_QUIZ_SYSTEM_PROMPT,
  buildTechnicalQuizPrompt,
} from "@/lib/ai/prompts/technical-quiz";
import { createQuizCollector } from "@/lib/quiz/stream";
import type { AgentQuizResult, QuizRequest } from "@/models/agent.model";
import { QUIZ_PART_TYPE, type QuizPartData } from "@/models/quiz.model";

type StartQuizContext = {
  userId: string;
  request?: QuizRequest;
  pageJobId?: string;
  addedJobId?: string;
  askedFor: (jobId: string) => string[];
  model: LanguageModel;
  provider: string;
  modelName: string;
  writer: UIMessageStreamWriter;
  guard: NestedGenerationGuard;
};

type ReportGenerate = (step: "generate") => void;

/**
 * Writes a quiz as one data-quiz part, replaced in place as each question
 * completes. The questions never go in the result. userId and all three job
 * ids are closure parameters — the same IDOR boundary as the other tools.
 */
export function buildStartQuizTool(ctx: StartQuizContext) {
  return tool({
    description: AGENT_TOOL_DESCRIPTIONS.start_quiz,
    inputSchema: AgentStartQuizSchema,
    // Not in toolApproval: it saves nothing outside this conversation.
    execute: async (_input, { toolCallId, abortSignal }): Promise<AgentQuizResult> => {
      const report = toolStepReporter("start_quiz", ctx.writer, toolCallId);
      report("job");
      const lookup = await resolveQuizJob(ctx.userId, ctx);
      if (lookup.status !== "ok") return lookup;

      const jobTitle = lookup.job.JobTitle.label;
      const company = lookup.job.Company.label;
      const target = ctx.request?.more ? APP_CONSTANTS.QUIZ_MORE_COUNT : APP_CONSTANTS.QUIZ_QUESTION_COUNT;
      const asked = ctx.askedFor(lookup.job.id);
      const quiz = createQuizCollector({ target, asked });
      const publish = () => ctx.writer.write({
        type: QUIZ_PART_TYPE,
        id: toolCallId,
        data: {
          job: { id: lookup.job.id, title: jobTitle, company },
          target,
          questions: [...quiz.accepted],
        } satisfies QuizPartData,
      });
      // Before any question, so a quiz stopped early still knows its job
      publish();

      // Wrapped once: the second call then repeats a prefix Ollama has cached
      const jobText = wrapJobPostingForModel(lookup.description).block;
      // Both calls share one limit
      const deadline = Date.now() + APP_CONSTANTS.AI_QUIZ_TIMEOUT_MS;

      const writeQuestions = async (reportGenerate: ReportGenerate) => {
        const generation = await runNestedGeneration({
          model: ctx.model,
          userId: ctx.userId,
          system: TECHNICAL_QUIZ_SYSTEM_PROMPT,
          prompt: buildTechnicalQuizPrompt({
            jobText,
            count: target - quiz.accepted.length,
            // The collector still checks repeats against all of them
            asked: [...asked, ...quiz.accepted.map((question) => question.question)]
              .slice(-APP_CONSTANTS.QUIZ_PROMPT_ASKED_MAX),
          }),
          temperature: TEMPERATURES.ANALYSIS,
          numCtx: numCtxFor("chat_nested"),
          timeoutMs: deadline - Date.now(),
          writer: ctx.writer,
          toolCallId,
          abortSignal,
          guard: ctx.guard,
          report: reportGenerate,
          onDelta: (delta) => {
            if (quiz.push(delta).length > 0) publish();
          },
          label: "start_quiz",
          feature: "technical_quiz",
          surface: SURFACES.AGENT_CHAT,
          provider: ctx.provider,
          modelName: ctx.modelName,
          attrs: { "jobsync.input.job_chars": lookup.description.length },
        });
        if (generation.status !== "ok") quiz.startCall();
        else if (quiz.end().length > 0) publish();
        return generation;
      };

      let generation = await writeQuestions(report);
      const short = quiz.accepted.length < target;
      if (short && ranItsCourse(generation) && !abortSignal?.aborted && Date.now() < deadline) {
        generation = await writeQuestions(() => {});
      }

      const questionCount = quiz.accepted.length;
      log.info("[agent-chat] quiz questions", { accepted: questionCount, requested: target, dropped: quiz.dropped });
      if (questionCount === 0) return quizFailure(jobTitle, generation);
      report.finish();
      return { status: "ok", jobTitle, company, questionCount, requested: target };
    },
  });
}

// Anything else is a stop, a timeout or a provider error, and asking again
// would ignore the user or fail the same way.
function ranItsCourse(generation: NestedGenerationResult): boolean {
  if (generation.status === "ok") return true;
  return generation.status === "incomplete" && generation.finishReason === "length";
}

function quizFailure(jobTitle: string, generation: NestedGenerationResult): AgentQuizResult {
  if (generation.status === "busy") {
    return {
      status: "generation_failed",
      jobTitle,
      busy: true,
      reason: "Another analysis is already running — ask for this one once it finishes.",
    };
  }
  if (generation.status === "failed" && generation.timedOut) {
    return {
      status: "generation_failed",
      jobTitle,
      timedOut: true,
      reason: "The quiz timed out before any question was ready.",
    };
  }
  return {
    status: "generation_failed",
    jobTitle,
    reason: "The AI didn't produce any usable questions. Try again in a moment.",
  };
}
