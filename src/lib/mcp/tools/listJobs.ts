import prisma from "@/lib/db";
import { APP_CONSTANTS } from "@/lib/constants";
import { findManySorted, planListSort, type SortFieldSpec } from "@/lib/listSort";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { buildListJobsWhere } from "@/lib/mcp/tools/listJobsWhere";
import { JOB_SORT_SPECS, hideUnanalyzedScore } from "@/actions/job/shared";
import { getWorkplaceTypeLabel } from "@/models/job.model";
import type {
  MCP_LIST_JOBS_SORT_FIELDS,
  McpListJobsInput,
  McpToolResult,
} from "@/models/mcp.schema";

// The Jobs page map has no createdAt, and planListSort ignores unknown fields.
const LIST_JOBS_SORT_SPECS: Record<
  (typeof MCP_LIST_JOBS_SORT_FIELDS)[number],
  SortFieldSpec
> = {
  createdAt: { orderBy: (dir) => ({ createdAt: dir }) },
  matchScore: JOB_SORT_SPECS.matchScore,
  appliedDate: JOB_SORT_SPECS.appliedDate,
};

const LIST_JOBS_SELECT = {
  id: true,
  jobUrl: true,
  createdAt: true,
  Status: { select: { value: true } },
  JobTitle: { select: { label: true } },
  Company: { select: { label: true } },
  Location: { select: { label: true } },
  workplaceType: true,
  applied: true,
  appliedDate: true,
  matchScore: true,
  matchData: true,
  coverLetterId: true,
  createdVia: true,
  tags: { select: { label: true }, orderBy: { label: "asc" as const } },
};

type JobRow = {
  id: string;
  jobUrl: string | null;
  createdAt: Date;
  Status: { value: string };
  JobTitle: { label: string };
  Company: { label: string };
  Location: { label: string } | null;
  workplaceType: string | null;
  applied: boolean;
  appliedDate: Date | null;
  matchScore: number | null;
  matchData: string | null;
  coverLetterId: string | null;
  createdVia: string | null;
  tags: { label: string }[];
};

type ListedJob = ReturnType<typeof toListedJob>;

export async function handleListJobs(
  input: McpListJobsInput,
  userId: string,
): Promise<McpToolResult> {
  const rateCheck = checkMcpRateLimit(userId);
  if (!rateCheck.allowed) {
    const resetSec = Math.ceil(rateCheck.resetIn / 1000);
    return {
      content: [{ type: "text", text: `Rate limit exceeded. Try again in ${resetSec}s.` }],
    };
  }

  try {
    const limit = input.limit ?? APP_CONSTANTS.MCP_LIST_JOBS_DEFAULT_LIMIT;
    const offset = input.offset ?? 0;
    const plan = planListSort(
      { field: input.sortBy ?? "createdAt", dir: input.sortOrder ?? "desc" },
      LIST_JOBS_SORT_SPECS,
      [{ createdAt: "desc" }],
    );
    const { data, total } = await findManySorted(
      prisma.job,
      { where: buildListJobsWhere(input, userId), skip: offset, take: limit, select: LIST_JOBS_SELECT },
      plan,
    );

    const jobs = (data as JobRow[]).map(hideUnanalyzedScore).map(toListedJob);
    const nextOffset = offset + limit < total ? offset + limit : null;

    return {
      content: [{ type: "text", text: describe(jobs, { total, offset, nextOffset }) }],
      structuredContent: { jobs, total, nextOffset },
    };
  } catch (err: any) {
    return {
      content: [{ type: "text", text: `Error: ${err?.message ?? "Unknown error"}` }],
    };
  }
}

function toListedJob(row: Omit<JobRow, "matchData">) {
  return {
    id: row.id,
    company: row.Company.label,
    title: row.JobTitle.label,
    location: row.Location?.label ?? null,
    status: row.Status.value,
    createdAt: row.createdAt.toISOString(),
    jobUrl: row.jobUrl,
    workplaceType: row.workplaceType ? getWorkplaceTypeLabel(row.workplaceType) : null,
    applied: row.applied,
    appliedDate: row.appliedDate?.toISOString() ?? null,
    matchScore: row.matchScore,
    hasCoverLetter: row.coverLetterId !== null,
    tags: row.tags.map((t) => t.label),
    createdVia: row.createdVia,
  };
}

function describe(
  jobs: ListedJob[],
  page: { total: number; offset: number; nextOffset: number | null },
): string {
  const { total, offset, nextOffset } = page;
  if (total === 0) return "No saved jobs match these filters.";
  const matched = total === 1 ? "1 job matches" : `${total} jobs match`;
  if (jobs.length === 0) {
    return `${matched}; none on this page (offset ${offset}). Call list_jobs with offset 0 to start over.`;
  }
  const lines = jobs.map(
    (j) =>
      `- ${j.id} | ${j.company} | ${j.title} | ${j.location ?? "-"} | ` +
      `${j.workplaceType ?? "-"} | ${j.status} | ` +
      `${j.matchScore != null ? `${j.matchScore}%` : "-"} | ${describeApplied(j)} | ` +
      `${j.hasCoverLetter ? "yes" : "no"} | ${j.tags.length > 0 ? j.tags.join(", ") : "-"} | ` +
      `${j.createdAt.slice(0, 10)}`,
  );
  const more =
    nextOffset != null
      ? `\nMore jobs match — call list_jobs again with offset ${nextOffset}.`
      : "";
  return (
    `${matched}, showing ${offset + 1}–${offset + jobs.length} ` +
    `(id | company | title | location | workplace | status | match | applied | letter | tags | saved):\n` +
    `${lines.join("\n")}${more}`
  );
}

// Logging an Interview stage marks a job applied without an applied date.
function describeApplied(job: ListedJob): string {
  if (!job.applied) return "no";
  return job.appliedDate ? `yes (${job.appliedDate.slice(0, 10)})` : "yes";
}
