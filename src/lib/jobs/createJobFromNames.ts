import MarkdownIt from "markdown-it";
import { addDays } from "date-fns";
import { APP_CONSTANTS } from "@/lib/constants";
import { normalizeJobUrl } from "@/lib/scraper/utils";
import {
  findDuplicateJob,
  type DuplicateJobRef,
  type DuplicateLookup,
} from "@/lib/jobs/jobDedupe";
import { createJobRecord } from "@/lib/jobs/createJobRecord";
import { companyBlockMessage, findCompanyBlock } from "@/lib/jobs/companyBlock";
import { classifyDescriptionCompleteness } from "@/lib/jobs/descriptionCompleteness";
import type { CompanyBlock, DescriptionCompleteness } from "@/models/job.model";
import { serializeByUser } from "@/lib/jobs/serializeByUser";
import {
  resolveCompany,
  resolveJobTitle,
  resolveLocation,
  resolveJobSource,
  resolveJobType,
  resolveWorkplaceType,
  resolveJobStatus,
  resolveTags,
  type ResolvedEntity,
} from "./resolve";

// html:false escapes any raw HTML in the input; TipTapContentViewer further
// strips unrecognized tags, so the stored/rendered description is safe.
const md = new MarkdownIt({ html: false, linkify: false, breaks: true });

export interface CreateJobFromNamesInput {
  company: string;
  jobTitle: string;
  jobDescription: string;
  location?: string;
  source?: string;
  jobType?: string;
  workplaceType?: string;
  status?: string;
  dueDate?: Date | null;
  applied?: boolean;
  appliedDate?: Date | null;
  jobUrl?: string;
  salaryRange?: string;
  tags?: string[];
  allowDuplicate?: boolean;
  createdVia?: string;
}

export interface CreateJobFromNamesResult {
  created: boolean;
  jobId?: string;
  duplicateOf?: DuplicateJobRef;
  companyBlock?: CompanyBlock;
  resolutions: ResolvedEntity[];
  descriptionCompleteness?: DescriptionCompleteness;
  message: string;
}

// Reported to callers that show progress; MCP and API v1 pass nothing.
type CreateJobStep = "resolve" | "duplicate" | "save";

export async function createJobFromNames(
  input: CreateJobFromNamesInput,
  userId: string,
  onStep?: (step: CreateJobStep) => void,
): Promise<CreateJobFromNamesResult> {
  const {
    company,
    jobTitle,
    jobDescription,
    location,
    source,
    jobType,
    workplaceType,
    status,
    dueDate = addDays(new Date(), APP_CONSTANTS.DEFAULT_JOB_DUE_DAYS),
    applied = false,
    appliedDate,
    jobUrl,
    salaryRange,
    tags = [],
    allowDuplicate = false,
    createdVia,
  } = input;

  // Validate synchronously before starting any async resolution work, so an
  // invalid jobType/workplaceType can't orphan already-started promises.
  const jobTypeValue = resolveJobType(jobType);
  const workplaceTypeValue = resolveWorkplaceType(workplaceType);

  const companyBlock = await findCompanyBlock(company, userId);
  if (companyBlock) {
    return {
      created: false,
      companyBlock,
      resolutions: [],
      message: companyBlockMessage(companyBlock),
    };
  }

  onStep?.("resolve");
  const statusId = await resolveJobStatus(status);

  // One user's saves run in turn, so two identical requests can't both pass
  // the duplicate check before either inserts.
  return serializeByUser(userId, async () => {
    if (!allowDuplicate) {
      const duplicate = await findDuplicate({ userId, company, jobTitle, jobUrl }, onStep);
      if (duplicate) return duplicate;
    }

    onStep?.("save");
    // Created only now, so a refused duplicate leaves no new Library entries
    const [
      resolvedCompany,
      resolvedTitle,
      resolvedLocation,
      resolvedSource,
      resolvedTagsResult,
    ] = await Promise.all([
      resolveCompany(company, userId),
      resolveJobTitle(jobTitle, userId),
      location ? resolveLocation(location, userId) : Promise.resolve(null),
      source ? resolveJobSource(source, userId) : Promise.resolve(null),
      resolveTags(tags, userId, APP_CONSTANTS.MAX_JOB_TAGS),
    ]);

    const resolutions: ResolvedEntity[] = [
      resolvedCompany,
      resolvedTitle,
      ...(resolvedLocation ? [resolvedLocation] : []),
      ...(resolvedSource ? [resolvedSource] : []),
      ...resolvedTagsResult.resolved,
    ];

    // Default appliedDate if applied is true but no date provided
    const resolvedAppliedDate = applied && !appliedDate ? new Date() : (appliedDate ?? null);

    const descriptionCompleteness = classifyDescriptionCompleteness(jobDescription);

    const job = await createJobRecord({
      jobTitleId: resolvedTitle.id,
      companyId: resolvedCompany.id,
      locationId: resolvedLocation?.id ?? null,
      statusId,
      jobSourceId: resolvedSource?.id ?? null,
      salaryRange: salaryRange ?? null,
      dueDate,
      appliedDate: resolvedAppliedDate,
      // Markdown-rendered here, unlike UI-created jobs which store raw
      // Tiptap HTML directly — both are valid HTML for TipTapContentViewer,
      // but don't assume Tiptap-specific structure when reading this field.
      description: md.render(jobDescription),
      jobType: jobTypeValue,
      workplaceType: workplaceTypeValue,
      userId,
      jobUrl: jobUrl ? normalizeJobUrl(jobUrl) : null,
      applied,
      tagIds: resolvedTagsResult.resolved.map((t) => t.id),
      createdVia: createdVia ?? null,
      descriptionCompleteness,
    });

    const message = buildSuccessMessage(resolutions, resolvedTagsResult.dropped, job.id);

    return {
      created: true,
      jobId: job.id,
      resolutions,
      descriptionCompleteness,
      message,
    };
  });
}

// Read-only: names are looked up, never created, before the check
async function findDuplicate(
  lookup: DuplicateLookup,
  onStep?: (step: CreateJobStep) => void,
): Promise<CreateJobFromNamesResult | null> {
  const { duplicate, matched } = await findDuplicateJob(lookup, () => onStep?.("duplicate"));
  if (!duplicate) return null;
  return {
    created: false,
    duplicateOf: duplicate,
    resolutions: matched,
    message: buildDuplicateMessage(duplicate, matched),
  };
}

function buildSuccessMessage(
  resolutions: ResolvedEntity[],
  droppedTags: string[],
  jobId: string,
): string {
  const parts = resolutions.map((r) => {
    const action = r.created ? "Created" : "Matched";
    return `${action} ${r.label}`;
  });
  let msg = parts.join("; ") + `. Job created (id: ${jobId}).`;
  if (droppedTags.length > 0) {
    msg += ` Dropped tags exceeding limit: ${droppedTags.join(", ")}.`;
  }
  return msg;
}

function buildDuplicateMessage(
  dup: DuplicateJobRef,
  resolutions: ResolvedEntity[],
): string {
  const parts = resolutions.map((r) => {
    const action = r.created ? "Created" : "Matched";
    return `${action} ${r.label}`;
  });
  const next = dup.updatable
    ? `To enrich or correct it, call update_job with jobId "${dup.id}" instead of re-adding. `
    : `It was created in the web app, so it cannot be updated through MCP — leave it as is. `;
  return (
    `Duplicate detected — existing job "${dup.title}" at "${dup.company}" ` +
    `(id: ${dup.id}, status: ${dup.status}, location: ${dup.location ?? "none"}). ` +
    next +
    `Pass allowDuplicate: true only if this is genuinely a different posting.` +
    (parts.length > 0 ? ` Resolutions: ${parts.join("; ")}.` : "")
  );
}
