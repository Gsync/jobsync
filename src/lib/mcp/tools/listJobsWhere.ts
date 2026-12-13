import { canonicalizeEntityValue, entityLabelValue } from "@/lib/jobs/canonicalize";
import { resolveWorkplaceType } from "@/lib/jobs/resolve";
import { HAS_ANALYZED_SCORE, NO_ANALYZED_SCORE } from "@/actions/job/shared";
import type { McpListJobsInput } from "@/models/mcp.schema";

type Where = Record<string, unknown>;

// Dismissed discoveries are kept only for automation's dedupe.
const NOT_DISMISSED = {
  OR: [{ discoveryStatus: null }, { discoveryStatus: { not: "dismissed" } }],
};

// Every optional value is tested with !== undefined: false and 0 filter too.
export function buildListJobsWhere(input: McpListJobsInput, userId: string): Where {
  return {
    userId,
    AND: [NOT_DISMISSED, ...textConditions(input), ...scoreConditions(input)],
    ...entityFilters(input),
    ...flagFilters(input),
    ...dateFilters(input),
  };
}

function entityFilters(input: McpListJobsInput): Where {
  const where: Where = {};
  if (input.company !== undefined) {
    where.Company = { value: entityLabelValue(input.company, { stripLegalSuffix: true }) };
  }
  if (input.status !== undefined) where.Status = { value: input.status };
  if (input.source !== undefined) where.JobSource = { value: entityLabelValue(input.source) };
  if (input.location !== undefined) {
    where.Location = { label: { contains: input.location, mode: "insensitive" } };
  }
  if (input.workplaceType !== undefined) {
    where.workplaceType = resolveWorkplaceType(input.workplaceType);
  }
  if (input.tags !== undefined && input.tags.length > 0) {
    const values = input.tags.map((t) => canonicalizeEntityValue(t.trim()));
    where.tags = { some: { value: { in: values } } };
  }
  return where;
}

function textConditions(input: McpListJobsInput): Where[] {
  if (input.query === undefined) return [];
  const contains = { contains: input.query, mode: "insensitive" };
  return [
    {
      OR: [
        { JobTitle: { label: contains } },
        { Company: { label: contains } },
        { description: contains },
      ],
    },
  ];
}

function flagFilters(input: McpListJobsInput): Where {
  const where: Where = {};
  if (input.applied !== undefined) where.applied = input.applied;
  if (input.hasCoverLetter !== undefined) {
    where.coverLetterId = input.hasCoverLetter ? { not: null } : null;
  }
  return where;
}

// A score range implies an analysed score; pre-ranks never count.
function scoreConditions(input: McpListJobsInput): Where[] {
  const { hasMatchScore, minMatchScore: min, maxMatchScore: max } = input;
  const conditions: Where[] = [];
  if (hasMatchScore === false) conditions.push(NO_ANALYZED_SCORE);
  if (hasMatchScore === true || min !== undefined || max !== undefined) {
    conditions.push(HAS_ANALYZED_SCORE);
  }
  if (min !== undefined || max !== undefined) {
    conditions.push({ matchScore: range({ gte: min, lte: max }) });
  }
  return conditions;
}

// After is inclusive (gte), before is exclusive (lt).
function dateFilters(input: McpListJobsInput): Where {
  const where: Where = {};
  if (input.createdAfter !== undefined || input.createdBefore !== undefined) {
    where.createdAt = range({ gte: toDate(input.createdAfter), lt: toDate(input.createdBefore) });
  }
  if (input.appliedAfter !== undefined || input.appliedBefore !== undefined) {
    where.appliedDate = range({ gte: toDate(input.appliedAfter), lt: toDate(input.appliedBefore) });
  }
  return where;
}

function toDate(iso: string | undefined) {
  return iso === undefined ? undefined : new Date(iso);
}

function range(bounds: Record<string, unknown>): Where {
  return Object.fromEntries(Object.entries(bounds).filter(([, v]) => v !== undefined));
}
