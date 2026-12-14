import type { FinishReason, LanguageModel, LanguageModelUsage } from "ai";
import type { JobMatchScores } from "@/models/ai.schemas";
import type { AiUsageFeature } from "@/models/aiUsage.model";
import type { OllamaTimings } from "@/lib/ai/ollamaTimings";
import { runTrackedGeneration } from "@/lib/ai/trackedGeneration";
import { TEMPERATURES } from "@/lib/constants";
import {
  getModel,
  parseJobMatch,
  AUTOMATION_JOB_MATCH_SYSTEM_PROMPT,
  buildAutomationJobMatchPrompt,
} from "@/lib/ai";
import { htmlToParagraphText } from "@/lib/ai/tools/text-processing";
import type { JobBoard } from "@/models/automation.model";
import type { AiConfig } from "@/lib/ai/aiConfig";
import {
  inputSizeAttrs,
  log,
  SURFACES,
  type Surface,
} from "@/lib/telemetry";
import type { JobDetails } from "../types";
import type { ResumeWithSections } from "./types";
import { convertResumeForMatch } from "./resumeText";

export type MatchResult =
  | { success: true; score: number; data: JobMatchScores & { body: string } }
  | { success: false; score: number; error: string };

export type MatchJobFields = {
  title: string;
  company: string;
  location?: string;
  workplaceType?: string;
  salary?: string;
  description: string;
};

export type BuiltMatchPrompt = { resumeText: string; jobText: string; prompt: string };

export type JobMatchCoreInput = {
  userId: string;
  ai: AiConfig & { model: LanguageModel };
  system: string;
  built: BuiltMatchPrompt;
  telemetry: {
    feature: AiUsageFeature;
    spanName: string;
    surface: Surface;
    attrs?: Record<string, unknown>;
  };
  signal?: AbortSignal;
  maxRetries?: number;
};

// Without a workplace type this is byte-identical to the old automation template
function buildJobText(job: MatchJobFields): string {
  const lines = [
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    ...(job.location !== undefined ? [`Location: ${job.location}`] : []),
    ...(job.workplaceType ? [`Workplace type: ${job.workplaceType}`] : []),
    job.salary ? `Salary: ${job.salary}` : "",
  ];
  return `${lines.join("\n")}\n\nDescription:\n${htmlToParagraphText(job.description)}`.trim();
}

export async function buildMatchPrompt(
  resume: ResumeWithSections,
  job: MatchJobFields,
  buildPrompt: (resumeText: string, jobText: string) => string,
): Promise<BuiltMatchPrompt> {
  const resumeText = await convertResumeForMatch(resume);
  const jobText = buildJobText(job);
  return { resumeText, jobText, prompt: buildPrompt(resumeText, jobText) };
}

/** Throws whatever the generation throws; callers own the error wording. */
export function runJobMatchCore(input: JobMatchCoreInput): Promise<{
  text: string;
  usage: LanguageModelUsage;
  finishReason: FinishReason;
  ollama?: OllamaTimings;
}> {
  const { built, telemetry } = input;
  return runTrackedGeneration({
    userId: input.userId,
    feature: telemetry.feature,
    spanName: telemetry.spanName,
    surface: telemetry.surface,
    ai: input.ai,
    system: input.system,
    abortSignal: input.signal,
    prompt: built.prompt,
    temperature: TEMPERATURES.SCORING,
    maxRetries: input.maxRetries,
    attrs: {
      ...inputSizeAttrs({
        resumeChars: built.resumeText.length,
        jobChars: built.jobText.length,
      }),
      ...telemetry.attrs,
    },
  });
}

export async function matchJobToResume(
  job: JobDetails,
  resume: ResumeWithSections,
  sourceBoard: JobBoard,
  ai: AiConfig,
  userId: string,
  signal?: AbortSignal,
): Promise<MatchResult> {
  try {
    const { title, company, location, salary, description } = job;
    const built = await buildMatchPrompt(
      resume,
      { title, company, location, salary, description },
      buildAutomationJobMatchPrompt,
    );

    const model = await getModel(ai.provider, ai.modelName, userId);

    const result = await runJobMatchCore({
      userId,
      ai: { ...ai, model },
      system: AUTOMATION_JOB_MATCH_SYSTEM_PROMPT,
      built,
      telemetry: {
        feature: "automations",
        spanName: "scraper.match",
        surface: SURFACES.AUTOMATION_MATCH,
        attrs: {
          "jobsync.job_board": sourceBoard,
          "jobsync.user_id": userId,
        },
      },
      signal,
    });

    const { scores, body } = parseJobMatch(result.text);
    if (!scores) {
      return { success: false, score: 0, error: "No match data returned" };
    }

    return {
      success: true,
      score: scores.matchScore,
      data: {
        matchScore: scores.matchScore,
        recommendation: scores.recommendation,
        body,
      },
    };
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
      return { success: false, score: 0, error: "aborted" };
    }

    const message =
      error instanceof Error ? error.message : "AI matching failed";
    log.error("[Automation] AI matching error", { error: message });

    if (
      message.includes("ECONNREFUSED") ||
      message.includes("fetch failed") ||
      message.includes("network") ||
      message.includes("Failed to fetch") ||
      message.includes("ENOTFOUND")
    ) {
      return { success: false, score: 0, error: "ai_unavailable" };
    }

    return { success: false, score: 0, error: message };
  }
}
