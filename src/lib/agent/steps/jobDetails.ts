import { wrapJobPostingForModel } from "@/lib/agent/memory/paste.server";
import {
  normalizeBullets,
  normalizeWhitespace,
  removeHtmlTags,
} from "@/lib/ai/tools/text-processing";
import { APP_CONSTANTS } from "@/lib/constants";
import type { AgentJobDetails, AgentJobSource } from "@/models/agent.model";
import {
  JOB_TYPES,
  WORKPLACE_TYPES,
  type JobResponse,
} from "@/models/job.model";

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

// Not preprocessJob: its 200-character minimum would reject a short but useful
// description, and its title/company header repeats fields sent separately.
export function cleanDescription(html: string): string {
  const text = normalizeBullets(normalizeWhitespace(removeHtmlTags(html)));
  return text.toLowerCase() === "n/a" ? "" : text;
}

function descriptionFields(
  html: string,
  nonce?: string,
): Pick<AgentJobDetails, "description" | "chars" | "truncated" | "descriptionMissing"> {
  const cleaned = cleanDescription(html);
  if (!cleaned) return { descriptionMissing: true };

  const cap = APP_CONSTANTS.AGENT_CHAT_JOB_DESCRIPTION_MAX_CHARS;
  const text = cleaned.slice(0, cap);
  return {
    description: wrapJobPostingForModel(text, nonce).block,
    chars: text.length,
    truncated: cleaned.length > cap,
  };
}

// Null and empty fields are left out, and dueDate is never sent: it defaults
// on every write path, so it is not the posting's deadline.
export function toJobDetailsResult(
  job: JobResponse,
  source: AgentJobSource,
  nonce?: string,
): AgentJobDetails {
  const jobType = job.jobType
    ? (JOB_TYPES[job.jobType as keyof typeof JOB_TYPES] ?? job.jobType)
    : undefined;
  const workplaceType = job.workplaceType
    ? (WORKPLACE_TYPES[job.workplaceType as keyof typeof WORKPLACE_TYPES] ??
      job.workplaceType)
    : undefined;

  return {
    status: "ok",
    source,
    title: job.JobTitle.label,
    company: job.Company.label,
    ...(job.Location?.label && { location: job.Location.label }),
    ...(workplaceType && { workplaceType }),
    ...(jobType && { jobType }),
    ...(job.salaryRange && { salaryRange: job.salaryRange }),
    ...(job.jobUrl && { jobUrl: job.jobUrl }),
    applicationStatus: job.Status.label,
    applied: job.applied,
    ...(job.appliedDate && { appliedDate: isoDate(job.appliedDate) }),
    createdAt: isoDate(job.createdAt),
    ...descriptionFields(job.description, nonce),
  };
}
