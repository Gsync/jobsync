// Fork addition (anishTPM): GET one of your jobs by its JobSync id, with its full description.
// Same token, jobs:write scope, error shapes and shared 100-an-hour budget as POST /api/v1/jobs (see src/lib/apiV1/tasks.ts guard).
import prisma from "@/lib/db";
import { log } from "@/lib/telemetry";
import { fail, guard } from "@/lib/apiV1/tasks";
import type { ApiV1Job } from "@/models/apiV1.schema";

const JOB_SELECT = {
  id: true,
  jobUrl: true,
  description: true,
  jobType: true,
  workplaceType: true,
  salaryRange: true,
  applied: true,
  appliedDate: true,
  createdAt: true,
  Status: { select: { value: true } },
  JobTitle: { select: { label: true } },
  Company: { select: { label: true } },
  Location: { select: { label: true } },
  JobSource: { select: { label: true } },
  tags: { select: { label: true } },
} as const;

type JobRow = {
  id: string; jobUrl: string | null; description: string; jobType: string; workplaceType: string | null; salaryRange: string | null;
  applied: boolean; appliedDate: Date | null; createdAt: Date;
  Status: { value: string }; JobTitle: { label: string }; Company: { label: string };
  Location: { label: string } | null; JobSource: { label: string } | null; tags: Array<{ label: string }>;
};

function toApiJob(j: JobRow): ApiV1Job {
  return {
    id: j.id,
    jobTitle: j.JobTitle.label,
    company: j.Company.label,
    location: j.Location?.label ?? null,
    status: j.Status.value,
    jobUrl: j.jobUrl,
    source: j.JobSource?.label ?? null,
    jobType: j.jobType,
    workplaceType: j.workplaceType,
    salaryRange: j.salaryRange,
    jobDescription: j.description ?? "",
    applied: j.applied,
    appliedDate: j.appliedDate ? j.appliedDate.toISOString() : null,
    createdAt: j.createdAt.toISOString(),
    tags: j.tags.map((t) => t.label),
  };
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const g = await guard(req);
    if (!g.ok) return g.response;
    const { id } = await ctx.params;
    const job = await prisma.job.findFirst({ where: { id, userId: g.userId }, select: JOB_SELECT });
    if (!job) return fail("Job not found", 404);
    return Response.json({ job: toApiJob(job as JobRow), jobPath: `/dashboard/myjobs/${job.id}` });
  } catch (error) {
    log.error("[API v1] get job failed", { error: String(error) });
    return fail("Failed to read job", 500);
  }
}
