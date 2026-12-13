import { authenticateApiV1 } from "@/lib/apiV1/auth";
import { invalid, jobPath, readJson, zodIssues } from "@/lib/apiV1/responses";
import { findCompanyBlock } from "@/lib/jobs/companyBlock";
import { getCompanyHistory, type CompanyHistory } from "@/lib/jobs/companyHistory";
import { findDuplicateJob, type DuplicateJobRef } from "@/lib/jobs/jobDedupe";
import { log, withSpan, type Span } from "@/lib/telemetry";
import {
  ApiV1LookupSchema,
  type ApiV1ErrorResponse,
  type ApiV1LookupResponse,
} from "@/models/apiV1.schema";

function savedJob(job: DuplicateJobRef): ApiV1LookupResponse["saved"] {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    status: job.status,
    applied: job.applied,
    savedAt: job.savedAt.toISOString(),
    jobPath: jobPath(job.id),
  };
}

function historyBody(history: CompanyHistory): ApiV1LookupResponse["companyHistory"] {
  return {
    company: history.company,
    total: history.total,
    appliedCount: history.appliedCount,
    jobs: history.jobs.map((job) => ({
      id: job.id,
      title: job.title,
      status: job.status,
      applied: job.applied,
      savedAt: job.savedAt.toISOString(),
      appliedDate: job.appliedDate?.toISOString() ?? null,
      jobPath: jobPath(job.id),
    })),
  };
}

// Not rate-limited: the panel calls it for every posting it shows (spec L9)
async function lookup(req: Request, span: Span): Promise<Response> {
  try {
    const auth = await authenticateApiV1(req);
    if (!auth.ok) return auth.response;
    const { userId } = auth.token;
    span.setAttrs({ "jobsync.user_id": userId });

    const json = await readJson(req);
    if (!json.ok) return invalid([{ path: "", message: "Body must be valid JSON" }]);

    const parsed = ApiV1LookupSchema.safeParse(json.body);
    if (!parsed.success) return invalid(zodIssues(parsed.error));
    const { company, jobTitle, jobUrl } = parsed.data;

    const [{ duplicate }, blocked] = await Promise.all([
      findDuplicateJob({ userId, company, jobTitle, jobUrl }),
      findCompanyBlock(company, userId),
    ]);
    const history = await getCompanyHistory(userId, company, {
      excludeJobId: duplicate?.id,
    });

    span.setAttrs({
      "jobsync.lookup.saved": duplicate !== null,
      "jobsync.lookup.blocked": blocked !== null,
      "jobsync.lookup.history_total": history?.total ?? 0,
    });
    return Response.json({
      saved: duplicate ? savedJob(duplicate) : null,
      blocked,
      companyHistory: history ? historyBody(history) : null,
    } satisfies ApiV1LookupResponse);
  } catch (error) {
    log.error("[API v1] lookup failed", { error: String(error) });
    return Response.json(
      { error: "Failed to look up job" } satisfies ApiV1ErrorResponse,
      { status: 500 },
    );
  }
}

export function POST(req: Request): Promise<Response> {
  return withSpan("job.lookup", {}, async (span) => {
    const res = await lookup(req, span);
    span.setAttrs({ "http.response.status_code": res.status });
    return res;
  });
}
