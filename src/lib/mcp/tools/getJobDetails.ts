import prisma from "@/lib/db";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { cleanDescription } from "@/lib/agent/steps/jobDetails";
import { htmlToParagraphText } from "@/lib/ai/tools/text-processing";
import { isAnalyzedMatch, parseMatchData } from "@/lib/ai/jobMatch/matchResult";
import { classifyDescriptionCompleteness } from "@/lib/jobs/descriptionCompleteness";
import { describeJobDetails } from "./jobDetailsProse";
import {
  getJobTypeLabel,
  getWorkplaceTypeLabel,
  type DescriptionCompleteness,
} from "@/models/job.model";
import type {
  McpGetJobDetailsInput,
  McpJobDetails,
  McpToolResult,
} from "@/models/mcp.schema";

const JOB_DETAILS_SELECT = {
  id: true,
  jobUrl: true,
  description: true,
  jobType: true,
  workplaceType: true,
  createdAt: true,
  applied: true,
  appliedDate: true,
  salaryRange: true,
  matchScore: true,
  matchData: true,
  createdVia: true,
  descriptionCompleteness: true,
  Status: { select: { value: true } },
  JobTitle: { select: { label: true } },
  Company: { select: { label: true } },
  Location: { select: { label: true } },
  JobSource: { select: { label: true } },
  tags: { select: { label: true }, orderBy: { label: "asc" as const } },
  CoverLetter: { select: { id: true, title: true, content: true } },
};

type JobDetailsRow = {
  id: string;
  jobUrl: string | null;
  description: string;
  jobType: string;
  workplaceType: string | null;
  createdAt: Date;
  applied: boolean;
  appliedDate: Date | null;
  salaryRange: string | null;
  matchScore: number | null;
  matchData: string | null;
  createdVia: string | null;
  descriptionCompleteness: string | null;
  Status: { value: string };
  JobTitle: { label: string };
  Company: { label: string };
  Location: { label: string } | null;
  JobSource: { label: string } | null;
  tags: { label: string }[];
  CoverLetter: { id: string; title: string; content: string } | null;
};

export async function handleGetJobDetails(
  input: McpGetJobDetailsInput,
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
    const row = await prisma.job.findFirst({
      where: { id: input.jobId, userId },
      select: JOB_DETAILS_SELECT,
    });
    if (!row) {
      return { content: [{ type: "text", text: `No saved job with id ${input.jobId}.` }] };
    }

    const details = toMcpJobDetails(row as JobDetailsRow);
    return {
      content: [{ type: "text", text: describeJobDetails(details) }],
      structuredContent: details,
    };
  } catch (err: any) {
    return {
      content: [{ type: "text", text: `Error: ${err?.message ?? "Unknown error"}` }],
    };
  }
}

function toMcpJobDetails(row: JobDetailsRow): McpJobDetails {
  const description = cleanDescription(row.description);
  const letterText = row.CoverLetter ? htmlToParagraphText(row.CoverLetter.content) : "";
  const match = toMatch(row);

  return {
    id: row.id,
    title: row.JobTitle.label,
    company: row.Company.label,
    status: row.Status.value,
    applied: row.applied,
    createdAt: row.createdAt.toISOString(),
    tags: row.tags.map((t) => t.label),
    // Web-app jobs have no stored rating; rate on read, never write it.
    descriptionCompleteness:
      (row.descriptionCompleteness as DescriptionCompleteness | null) ??
      classifyDescriptionCompleteness(description),
    ...(row.Location?.label && { location: row.Location.label }),
    ...(row.workplaceType && { workplaceType: getWorkplaceTypeLabel(row.workplaceType) }),
    ...(row.jobType && { jobType: getJobTypeLabel(row.jobType) }),
    ...(row.salaryRange && { salaryRange: row.salaryRange }),
    ...(row.jobUrl && { jobUrl: row.jobUrl }),
    ...(row.JobSource?.label && { source: row.JobSource.label }),
    ...(row.appliedDate && { appliedDate: row.appliedDate.toISOString() }),
    ...(row.createdVia && { createdVia: row.createdVia }),
    ...(description && { description }),
    ...(match && { match }),
    ...(row.CoverLetter && {
      coverLetter: {
        id: row.CoverLetter.id,
        title: row.CoverLetter.title,
        ...(letterText && { content: letterText }),
      },
    }),
  };
}

// Job.matchScore is authoritative; matchData only adds the analysis.
function toMatch(row: JobDetailsRow): McpJobDetails["match"] {
  if (row.matchScore == null || !isAnalyzedMatch(row.matchData)) return undefined;
  const data = parseMatchData(row.matchData);
  return {
    matchScore: row.matchScore,
    ...(data?.recommendation && { recommendation: data.recommendation }),
    ...(data?.body && { body: data.body }),
    ...(data?.resumeTitle && { resumeTitle: data.resumeTitle }),
    ...(data?.matchedAt && { matchedAt: data.matchedAt }),
  };
}
