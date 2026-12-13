import type { z } from "zod";
import { classifyAiError, type AiErrorKind } from "@/lib/ai/classifyError";
import { isNotAJobPosting, parseJobMatch } from "@/lib/ai/jobMatch/parse";
import { numCtxFor } from "@/lib/ai/numCtx";
import { API_JOB_MATCH_SYSTEM_PROMPT, buildApiJobMatchPrompt } from "@/lib/ai/prompts/automation-match";
import { PROVIDER_REGISTRY } from "@/lib/ai/provider-registry";
import { resumePath } from "@/lib/apiV1/responses";
import { APP_CONSTANTS } from "@/lib/constants";
import { buildMatchPrompt, runJobMatchCore } from "@/lib/scraper/automation-run/match";
import { log, SURFACES, type Span } from "@/lib/telemetry";
import type {
  ApiV1MatchFailureReason,
  ApiV1MatchSchema,
  ApiV1MatchScored,
} from "@/models/apiV1.schema";
import { matchFailureResponse, type MatchFailureContext } from "./failures";
import { checkMatchSetup, type MatchSetup } from "./setup";

export type MatchOutcome =
  | { kind: "scored"; body: ApiV1MatchScored }
  | {
      kind: "failed";
      reason: ApiV1MatchFailureReason;
      ctx: MatchFailureContext;
      retryAfterSeconds?: number;
    }
  | { kind: "clientClosed" };

type ScoreInput = {
  userId: string;
  job: z.output<typeof ApiV1MatchSchema>;
  requestSignal: AbortSignal;
  span: Pick<Span, "setAttrs">;
};

type Generated = Awaited<ReturnType<typeof runJobMatchCore>>;

const NUM_CTX = numCtxFor("api_match");

// One model call per user at a time (spec req. 18)
const busyUsers = new Set<string>();

const REASON_BY_KIND: Partial<Record<AiErrorKind, ApiV1MatchFailureReason>> = {
  unreachable: "aiUnreachable",
  rateLimited: "aiRateLimited",
  authRejected: "aiAuthRejected",
  modelUnavailable: "aiModelUnavailable",
  contextExceeded: "aiContextExceeded",
  missingCredential: "aiCredentialMissing",
};

function failed(
  reason: ApiV1MatchFailureReason,
  ctx: MatchFailureContext,
  retryAfterSeconds?: number,
): MatchOutcome {
  return { kind: "failed", reason, ctx, ...(retryAfterSeconds !== undefined && { retryAfterSeconds }) };
}

// Estimated from characters, since Ollama truncates silently instead of failing
function exceedsOllamaBudget(system: string, prompt: string): boolean {
  const tokens = Math.ceil((system.length + prompt.length) / APP_CONSTANTS.AGENT_CHAT_CHARS_PER_TOKEN);
  return tokens > NUM_CTX - APP_CONSTANTS.AI_API_MATCH_OUTPUT_RESERVE_TOKENS;
}

function ollamaTruncated(result: Generated): boolean {
  const inputTokens = result.usage.inputTokens ?? result.ollama?.promptEvalTokens;
  if (inputTokens === undefined) return false;
  return inputTokens >= NUM_CTX - APP_CONSTANTS.AI_API_MATCH_TRUNCATION_MARGIN_TOKENS;
}

function errorOutcome(
  error: unknown,
  signals: { request: AbortSignal; timeout: AbortSignal },
  ctx: MatchFailureContext,
): MatchOutcome {
  if (signals.request.aborted) return { kind: "clientClosed" };
  if (signals.timeout.aborted) return failed("aiTimeout", ctx);
  log.error("[API v1] match failed", { error: String(error) });
  const classified = classifyAiError(error);
  const reason = REASON_BY_KIND[classified.kind] ?? "aiError";
  return failed(reason, ctx, reason === "aiRateLimited" ? classified.retryAfterSeconds : undefined);
}

function replyOutcome(result: Generated, setup: MatchSetup, ctx: MatchFailureContext): MatchOutcome {
  const { provider } = setup.ai;
  if (provider === "ollama" && ollamaTruncated(result)) return failed("aiContextExceeded", ctx);
  if (isNotAJobPosting(result.text)) return failed("notAJobPosting", ctx);

  const { scores } = parseJobMatch(result.text);
  if (!scores) return failed("aiNoScore", { ...ctx, finishReason: result.finishReason });

  return {
    kind: "scored",
    body: {
      matchScore: scores.matchScore,
      resume: {
        id: setup.resume.id,
        title: setup.resume.title,
        resumePath: resumePath(setup.resume.id),
      },
      model: {
        provider,
        providerName: PROVIDER_REGISTRY[provider].displayName,
        name: setup.configuredModel,
      },
    },
  };
}

async function generate(input: ScoreInput, setup: MatchSetup, prompt: Awaited<ReturnType<typeof buildMatchPrompt>>) {
  const timeout = AbortSignal.timeout(APP_CONSTANTS.AI_API_MATCH_TIMEOUT_MS);
  const ctx = { provider: setup.ai.provider, modelName: setup.ai.modelName };
  try {
    const result = await runJobMatchCore({
      userId: input.userId,
      ai: setup.ai,
      system: API_JOB_MATCH_SYSTEM_PROMPT,
      built: prompt,
      telemetry: {
        feature: "api_match",
        spanName: "job.match_score.model_call",
        surface: SURFACES.AUTOMATION_MATCH,
        attrs: { "jobsync.user_id": input.userId },
      },
      signal: AbortSignal.any([input.requestSignal, timeout]),
      maxRetries: 0,
    });
    return replyOutcome(result, setup, ctx);
  } catch (error) {
    return errorOutcome(error, { request: input.requestSignal, timeout }, ctx);
  }
}

export async function scoreJobMatch(input: ScoreInput): Promise<MatchOutcome> {
  const { userId, job, span } = input;
  span.setAttrs({ "jobsync.input.job_chars": job.jobDescription.length });
  const checked = await checkMatchSetup(userId, job.jobDescription);
  if (!checked.ok) return failed(checked.reason, checked.ctx);
  const { setup } = checked;
  const ctx = { provider: setup.ai.provider, modelName: setup.ai.modelName };

  const description = job.jobDescription.slice(0, APP_CONSTANTS.AI_API_MATCH_DESCRIPTION_MAX_CHARS);
  const built = await buildMatchPrompt(
    setup.resume,
    {
      title: job.jobTitle,
      company: job.company,
      location: job.location,
      workplaceType: job.workplaceType,
      description,
    },
    buildApiJobMatchPrompt,
  );
  span.setAttrs({
    "jobsync.input.job_chars_sent": description.length,
    "jobsync.input.resume_chars": built.resumeText.length,
  });

  if (setup.ai.provider === "ollama" && exceedsOllamaBudget(API_JOB_MATCH_SYSTEM_PROMPT, built.prompt)) {
    return failed("aiContextExceeded", ctx);
  }

  if (busyUsers.has(userId)) {
    return failed("aiBusy", ctx, APP_CONSTANTS.AI_API_MATCH_BUSY_RETRY_AFTER_S);
  }
  busyUsers.add(userId);
  try {
    return await generate(input, setup, built);
  } finally {
    busyUsers.delete(userId);
  }
}

export function matchOutcomeResponse(outcome: MatchOutcome): Response {
  switch (outcome.kind) {
    case "scored":
      return Response.json(outcome.body satisfies ApiV1MatchScored);
    case "failed":
      return matchFailureResponse(outcome.reason, outcome.ctx, outcome.retryAfterSeconds);
    case "clientClosed":
      // Nobody reads it; it exists so the root span records the outcome
      return new Response(null, { status: 499 });
  }
}
