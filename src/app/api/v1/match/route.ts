import { authenticateApiV1 } from "@/lib/apiV1/auth";
import { matchOutcomeResponse, scoreJobMatch, type MatchOutcome } from "@/lib/apiV1/match/score";
import { invalid, rateLimited, readJson, zodIssues } from "@/lib/apiV1/responses";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { log, withSpan, type Span } from "@/lib/telemetry";
import { ApiV1MatchSchema, type ApiV1ErrorResponse } from "@/models/apiV1.schema";

function outcomeAttrs(outcome: MatchOutcome) {
  if (outcome.kind === "scored") return { "jobsync.api.match_score": outcome.body.matchScore };
  if (outcome.kind === "failed") return { "jobsync.api.reason": outcome.reason };
  return {};
}

async function match(req: Request, span: Span): Promise<Response> {
  try {
    const auth = await authenticateApiV1(req);
    if (!auth.ok) return auth.response;
    const { userId } = auth.token;
    span.setAttrs({ "jobsync.user_id": userId });

    const limit = checkMcpRateLimit(userId);
    if (!limit.allowed) return rateLimited(limit.resetIn);

    const json = await readJson(req);
    if (!json.ok) return invalid([{ path: "", message: "Body must be valid JSON" }]);

    const parsed = ApiV1MatchSchema.safeParse(json.body);
    if (!parsed.success) return invalid(zodIssues(parsed.error));

    const outcome = await scoreJobMatch({
      userId,
      job: parsed.data,
      requestSignal: req.signal,
      span,
    });
    span.setAttrs(outcomeAttrs(outcome));
    return matchOutcomeResponse(outcome);
  } catch (error) {
    log.error("[API v1] match route failed", { error: String(error) });
    return Response.json(
      { error: "Failed to score job" } satisfies ApiV1ErrorResponse,
      { status: 500 },
    );
  }
}

export function POST(req: Request): Promise<Response> {
  return withSpan("job.match_score", {}, async (span) => {
    const res = await match(req, span);
    span.setAttrs({ "http.response.status_code": res.status });
    return res;
  });
}
