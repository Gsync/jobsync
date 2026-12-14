import type { FinishReason } from "ai";
import { PROVIDER_REGISTRY } from "@/lib/ai/provider-registry";
import { MIN_CHAR_COUNT } from "@/lib/ai/tools/preprocessing-job";
import { PROFILE_PATH, resumePath, settingsPath } from "@/lib/apiV1/responses";
import { APP_CONSTANTS } from "@/lib/constants";
import { buildInsufficientSectionsMessage } from "@/lib/resumeSections";
import type { ApiV1MatchFailure, ApiV1MatchFailureReason } from "@/models/apiV1.schema";

export type MatchFailureContext = {
  provider?: string;
  modelName?: string;
  finishReason?: FinishReason;
  resumeId?: string;
};

export const MATCH_FAILURE_STATUS: Record<ApiV1MatchFailureReason, 422 | 502 | 503 | 504> = {
  aiNotConfigured: 422,
  aiCredentialMissing: 422,
  noDefaultResume: 422,
  resumeTooThin: 422,
  descriptionTooShort: 422,
  notAJobPosting: 422,
  aiUnreachable: 503,
  aiRateLimited: 503,
  aiAuthRejected: 502,
  aiModelUnavailable: 502,
  aiContextExceeded: 502,
  aiBusy: 503,
  aiNoScore: 502,
  aiTimeout: 504,
  aiError: 502,
};

const PICK_MODEL = "pick another model in JobSync under Settings → AI Provider.";

function credentialMissing(provider: string | undefined, name: string): string {
  const entry = provider ? PROVIDER_REGISTRY[provider] : undefined;
  const missing = entry?.credentialType === "base-url" ? "No base URL" : "No API key";
  return `${missing} is set for ${name}. Add one in JobSync under Settings → API Keys, or switch provider under Settings → AI Provider.`;
}

// Its key lives on the JobSync server, not in Settings (provider-registry.server)
function authRejected(provider: string | undefined, name: string): string {
  return provider === "openai-compatible"
    ? `${name} rejected the request. Its API key is OPENAI_COMPATIBLE_API_KEY on the JobSync server, sent only when the URL saved under Settings → API Keys matches OPENAI_COMPATIBLE_BASE_URL.`
    : `${name} rejected JobSync's credentials. Re-save them in JobSync under Settings → API Keys.`;
}

function noScore(name: string, finishReason: FinishReason | undefined): string {
  return finishReason === "length"
    ? `${name} ran out of room before writing a score. Try again, or ${PICK_MODEL}`
    : `${name} replied without a score. Try again, or ${PICK_MODEL}`;
}

export function matchFailureMessage(
  reason: ApiV1MatchFailureReason,
  ctx: MatchFailureContext,
): string {
  const p = (ctx.provider && PROVIDER_REGISTRY[ctx.provider]?.displayName) || "your AI provider";
  const m = ctx.modelName;
  switch (reason) {
    case "aiNotConfigured":
      return "No AI model is selected. Choose one in JobSync under Settings → AI Provider.";
    case "aiCredentialMissing":
      return credentialMissing(ctx.provider, p);
    case "noDefaultResume":
      return "No default resume is set. Pick one in JobSync under Profile → Resumes.";
    case "resumeTooThin":
      return `Your default resume is too short to score against. ${buildInsufficientSectionsMessage("scoring a job", "Profile → Resumes in JobSync")}`;
    case "descriptionTooShort":
      return `This posting's description is under ${MIN_CHAR_COUNT} characters, too short to score. Open the full posting and extract it again.`;
    case "notAJobPosting":
      return `${p} says this page is not a job posting.`;
    case "aiUnreachable":
      return `JobSync can't reach ${p}. Make sure it is running, or switch provider in JobSync under Settings → AI Provider.`;
    case "aiRateLimited":
      return `${p} is rate-limiting requests right now. Wait a moment and try again, or ${PICK_MODEL}`;
    case "aiAuthRejected":
      return authRejected(ctx.provider, p);
    case "aiModelUnavailable":
      return `${p} doesn't have the model ${m}. Pull it, or ${PICK_MODEL}`;
    case "aiContextExceeded":
      return `This posting and your default resume are too long for ${m}. Shorten the resume under Profile → Resumes, or pick a model with a larger context under Settings → AI Provider.`;
    case "aiBusy":
      return "JobSync is already scoring a job for you. Try again when it finishes.";
    case "aiNoScore":
      return noScore(p, ctx.finishReason);
    case "aiTimeout":
      return `${p} took longer than ${APP_CONSTANTS.AI_API_MATCH_TIMEOUT_MS / 1000} seconds. Try again; if it keeps happening, pick a faster model in JobSync under Settings → AI Provider.`;
    case "aiError":
      return `${p} returned an error. Check JobSync's AI settings under Settings → AI Provider and try again.`;
  }
}

// Only reasons the user fixes inside JobSync get a link
export function matchFixPath(
  reason: ApiV1MatchFailureReason,
  ctx: MatchFailureContext,
): string | undefined {
  switch (reason) {
    case "aiNotConfigured":
    case "aiModelUnavailable":
      return settingsPath("ai-provider");
    case "aiCredentialMissing":
    case "aiAuthRejected":
      return settingsPath("api-keys");
    case "noDefaultResume":
      return PROFILE_PATH;
    case "resumeTooThin":
      return ctx.resumeId ? resumePath(ctx.resumeId) : PROFILE_PATH;
    default:
      return undefined;
  }
}

export function matchFailureResponse(
  reason: ApiV1MatchFailureReason,
  ctx: MatchFailureContext,
  retryAfterSeconds?: number,
): Response {
  const fixPath = matchFixPath(reason, ctx);
  return Response.json(
    {
      error: matchFailureMessage(reason, ctx),
      reason,
      ...(fixPath && { fixPath }),
    } satisfies ApiV1MatchFailure,
    {
      status: MATCH_FAILURE_STATUS[reason],
      ...(retryAfterSeconds !== undefined && {
        headers: { "Retry-After": String(retryAfterSeconds) },
      }),
    },
  );
}
