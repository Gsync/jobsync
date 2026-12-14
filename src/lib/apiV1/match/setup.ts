import type { LanguageModel } from "ai";
import { resolveAiConfig, type AiConfig } from "@/lib/ai/aiConfig";
import { getModel } from "@/lib/ai/providers";
import { MissingCredentialError } from "@/lib/ai/tools/errors";
import { MIN_CHAR_COUNT } from "@/lib/ai/tools/preprocessing-job";
import { getDefaultResumeForUser } from "@/lib/jobs/getDefaultResumeForUser";
import { hasMinResumeSections } from "@/lib/resumeSections";
import type { ResumeWithSections } from "@/lib/scraper/automation-run/types";
import type { ApiV1MatchFailureReason } from "@/models/apiV1.schema";
import type { MatchFailureContext } from "./failures";

export type MatchSetup = {
  ai: AiConfig & { model: LanguageModel };
  configuredModel: string;
  resume: ResumeWithSections;
};

type SetupResult =
  | { ok: true; setup: MatchSetup }
  | { ok: false; reason: ApiV1MatchFailureReason; ctx: MatchFailureContext };

/** Spec req. 6's order, so a request always reports the same first problem. */
export async function checkMatchSetup(
  userId: string,
  jobDescription: string,
): Promise<SetupResult> {
  const resolved = await resolveAiConfig(userId, "api_match", { requireConfigured: true });
  if (!resolved.ok) return { ok: false, reason: "aiNotConfigured", ctx: {} };

  const { config } = resolved;
  const ctx = { provider: config.provider, modelName: config.modelName };
  let model: LanguageModel;
  try {
    // Ollama then refuses an oversized prompt (400) instead of cutting it
    model = await getModel(config.provider, config.modelName, userId, { ollamaNoTruncate: true });
  } catch (error) {
    if (error instanceof MissingCredentialError) {
      return { ok: false, reason: "aiCredentialMissing", ctx };
    }
    throw error;
  }

  const resume = await getDefaultResumeForUser(userId);
  if (!resume) return { ok: false, reason: "noDefaultResume", ctx };
  if (!hasMinResumeSections(resume.ResumeSections?.length)) {
    return { ok: false, reason: "resumeTooThin", ctx: { ...ctx, resumeId: resume.id } };
  }
  if (jobDescription.length < MIN_CHAR_COUNT) {
    return { ok: false, reason: "descriptionTooShort", ctx };
  }

  return {
    ok: true,
    setup: {
      ai: { ...config, model },
      configuredModel: resolved.configuredModel ?? config.modelName,
      // resumeDetailInclude is a superset of what convertResumeForMatch reads
      resume: resume as unknown as ResumeWithSections,
    },
  };
}
