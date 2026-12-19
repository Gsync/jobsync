import { z } from "zod";
import { APP_CONSTANTS, JOB_STATUS_VALUES } from "@/lib/constants";
import {
  WORKPLACE_TYPES,
  matchEnumEntry,
  type DescriptionCompleteness,
} from "@/models/job.model";

// An enum rather than a described string, for the same reason status is one:
// a small local model fills an enum-constrained slot and ignores prose hints.
// It sent "On-site" — the posting's own spelling — and when that was rejected
// it dropped the field entirely, losing a value the posting stated. The
// preprocess folds case and separators through matchEnumEntry, so "On-site",
// "on site" and "REMOTE" all still validate for existing MCP callers.
// Verified this keeps the JSON-schema `enum: [...]` the model and the MCP SDK
// read. Shared by both shapes because they resolve through the same resolver.
const workplaceTypeField = z
  .preprocess(
    (v) => (typeof v === "string" ? (matchEnumEntry(WORKPLACE_TYPES, v)?.[1] ?? v) : v),
    z.enum(WORKPLACE_TYPES),
  )
  .optional()
  .describe(`Work arrangement stated in the posting. One of: ${Object.values(WORKPLACE_TYPES).join(", ")}.`);

// Raw input shape for MCP tool registration (no transforms — SDK uses this for JSON schema)
export const McpAddJobInputShape = {
  company: z.string().min(1, "company is required"),
  jobTitle: z.string().min(1, "jobTitle is required"),
  jobDescription: z.string()
    .refine((val) => val === "N/A" || val.length >= 10, "jobDescription must be at least 10 characters")
    .describe("The complete job posting text, copied in full — do not summarize, shorten, or paraphrase it. Markdown-formatted is supported; plain text also works. Use 'N/A' only if no description is available at all."),
  location: z.string().optional().describe("City, province/state, country, or 'Remote' — e.g. 'Calgary, AB'. Do not include a street address."),
  country: z.string().max(60).optional().describe("Country of the location, as an ISO code or name, e.g. 'CA' or 'Canada'. Optional: read from the location when it names a country."),
  source: z.string().optional().describe("Job board or site the listing came from, e.g. 'LinkedIn', 'Indeed', 'company website'. If not stated explicitly, infer it from the job posting's URL/domain when possible instead of leaving it blank."),
  jobType: z.string().optional().describe("Employment type: 'Full-time', 'Part-time', or 'Contract'"),
  workplaceType: workplaceTypeField,
  // Lowercased before the enum check so a caller sending "Applied"/"Draft"
  // (capitalized, like the old free-text field silently tolerated via
  // resolveJobStatus's case-insensitive DB lookup) still validates instead
  // of being newly rejected by this stricter enum. Verified this preserves
  // the JSON-schema `enum: [...]` the MCP SDK exposes in tools/list (zod v4's
  // pipe-aware conversion keeps the target enum on the input side too) — it
  // is NOT just cosmetic.
  status: z
    .preprocess(
      (v) => (typeof v === "string" ? v.toLowerCase() : v),
      z.enum(JOB_STATUS_VALUES),
    )
    .optional()
    .describe(
      `Application status. One of: ${JOB_STATUS_VALUES.join(", ")}. Defaults to '${APP_CONSTANTS.MCP_DEFAULT_STATUS}'.`,
    ),
  dueDate: z.iso.datetime({ offset: true }).optional().describe("Application deadline as an ISO-8601 datetime string. Defaults to 3 days from now if omitted."),
  applied: z.boolean().optional().describe("Set true if you have already submitted the application"),
  appliedDate: z.iso.datetime({ offset: true }).optional().describe("Date the application was submitted as an ISO-8601 datetime string"),
  jobUrl: z.url().optional().describe("Direct URL to the job posting"),
  salaryRange: z.string().optional().describe("Salary range as a free-form string, e.g. '$120k–$150k' or '100,000 CAD'"),
  tags: z.array(z.string()).optional().describe("Skills required for the job (max 10 applied, extras are dropped). Tags are created if they don't exist. e.g. ['React', 'TypeScript', 'Node.js']"),
  allowDuplicate: z
    .boolean()
    .optional()
    .describe(
      "Force-create even if a matching job already exists. Prefer upsert:true for re-runs of the same search; use this only for a genuinely different posting.",
    ),
  upsert: z
    .boolean()
    .optional()
    .describe(
      "If this posting is already saved, update it with the fields supplied here instead of reporting a duplicate. The saved job keeps its current status — status is ignored on this path; change it with update_job. A posting counts as already saved when it matches on URL, or on company+title within the dedupe window — so this works for postings with no URL at all. Set this on every re-run of a saved or scheduled search, whether or not you have a URL.",
    ),
};

// Full schema with transforms for parsing raw MCP input in the handler
export const McpAddJobSchema = z.object({
  ...McpAddJobInputShape,
  dueDate: z.iso.datetime({ offset: true }).optional().transform((v) => (v ? new Date(v) : undefined)),
  appliedDate: z.iso.datetime({ offset: true }).optional().transform((v) => (v ? new Date(v) : undefined)),
});

export type McpAddJobInput = z.infer<typeof McpAddJobSchema>;

// No min/max: saveQuestions checks limits per item, not per call
export const McpAddQuestionInputShape = {
  question: z.string()
    .describe(`The interview question as asked, ${APP_CONSTANTS.MIN_QUESTION_LENGTH}–${APP_CONSTANTS.MAX_QUESTION_LENGTH} characters.`),
  answer: z.string().optional()
    .describe(`The user's answer or notes in markdown, ${APP_CONSTANTS.MIN_QUESTION_ANSWER_LENGTH}–${APP_CONSTANTS.MAX_QUESTION_ANSWER_LENGTH} characters; put any code in a fenced block with its language. Omit it when the user gave none.`),
  tags: z.array(z.string()).optional()
    .describe("1–5 skills or topics the question tests, e.g. [\"Postgres\", \"Database design\"] for \"Why Postgres over Mongo?\"."),
  notSameAs: z.array(z.string()).optional()
    .describe("Only after a result listed similar saved questions: the ids of the candidates that are not the same question."),
  mergeInto: z.object({
    questionId: z.string(),
    mode: z.enum(["append", "replace"]),
  }).optional()
    .describe("Only after a result named a matching saved question: that question's id, with mode \"append\" to add the answer below the saved one or \"replace\" to overwrite it."),
};

export const McpAddQuestionSchema = z.object(McpAddQuestionInputShape);
export type McpAddQuestionInput = z.infer<typeof McpAddQuestionSchema>;

// Raw input shape for MCP tool registration (no transforms needed)
export const McpSaveMatchResultInputShape = {
  jobId: z.string().min(1).describe("The id of a saved job, from add_job, list_jobs or find_job."),
  resumeId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The id of the resume this match was scored against, exactly as given in the add_job directive or by get_resume. Omit only if neither gave one.",
    ),
  matchText: z.string().min(20).describe(
    "Your full match analysis: a leading 'SCORES: match=<0-100> recommendation=<strong|good|partial|weak>' line, then a markdown body.",
  ),
};

export const McpSaveMatchResultSchema = z.object(McpSaveMatchResultInputShape);
export type McpSaveMatchResultInput = z.infer<typeof McpSaveMatchResultSchema>;

// No arguments — always reviews the caller's default resume.
export const McpReviewResumeInputShape = {};

export const McpReviewResumeSchema = z.object(McpReviewResumeInputShape);
export type McpReviewResumeInput = z.infer<typeof McpReviewResumeSchema>;

// Raw input shape for MCP tool registration (no transforms needed)
export const McpSaveResumeReviewInputShape = {
  resumeId: z
    .string()
    .min(1)
    .describe(
      "The id of the resume this review was produced for, exactly as given in the review_resume directive.",
    ),
  reviewText: z.string().min(20).describe(
    "Your full resume review: a leading 'SCORES: overall=<0-100> impact=<0-100> clarity=<0-100> ats=<0-100>' line, then a markdown body.",
  ),
};

export const McpSaveResumeReviewSchema = z.object(
  McpSaveResumeReviewInputShape,
);
export type McpSaveResumeReviewInput = z.infer<
  typeof McpSaveResumeReviewSchema
>;

// find_job — by URL (what add_job dedupes on) and/or by company, title and
// location, which catch postings whose board URL changes between searches.
export const McpFindJobInputShape = {
  jobUrl: z
    .url()
    .optional()
    .describe(
      "Direct URL to the job posting. Matched against saved jobs using the same canonical key as add_job's duplicate detection, so tracking parameters and host casing don't matter.",
    ),
  company: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Company name. Matched case-insensitively, ignoring legal suffixes like Inc or Ltd. Combine with jobTitle to find a posting whose URL has changed.",
    ),
  jobTitle: z
    .string()
    .min(1)
    .optional()
    .describe("Job title, matched case-insensitively."),
  location: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Narrows a company/jobTitle lookup. Jobs saved without a location still match.",
    ),
};

export const McpFindJobSchema = z
  .object(McpFindJobInputShape)
  .refine((v) => v.jobUrl || v.company || v.jobTitle, {
    message: "Provide at least one of jobUrl, company or jobTitle.",
  });
export type McpFindJobInput = z.infer<typeof McpFindJobSchema>;

// update_job — every field except jobId is optional; only supplied fields
// change. Mirrors add_job's field names exactly.
export const McpUpdateJobInputShape = {
  jobId: z
    .string()
    .min(1)
    .describe(
      "The id of the job to update, as returned by add_job or find_job. Only jobs created through MCP can be updated.",
    ),
  company: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  jobDescription: z
    .string()
    .min(10)
    .optional()
    .describe(
      "The complete job posting text, copied in full — do not summarize. Supplying this re-classifies the job's description completeness and, if it is now substantive enough, a fresh match analysis is requested.",
    ),
  location: z.string().optional(),
  country: z.string().max(60).optional().describe("Country of the location, as an ISO code or name, e.g. 'CA' or 'Canada'. Optional: read from the location when it names a country."),
  source: z.string().optional(),
  jobType: z.string().optional().describe("Employment type: 'Full-time', 'Part-time', or 'Contract'"),
  workplaceType: workplaceTypeField,
  // Same lowercase-preprocess treatment as add_job's status (Task 1) — the
  // SDK validates against this exact shape, so the case-insensitivity has to
  // live here too, not just on the transformed McpUpdateJobSchema.
  status: z
    .preprocess(
      (v) => (typeof v === "string" ? v.toLowerCase() : v),
      z.enum(JOB_STATUS_VALUES),
    )
    .optional()
    .describe(`Application status. One of: ${JOB_STATUS_VALUES.join(", ")}.`),
  dueDate: z.iso.datetime({ offset: true }).optional(),
  applied: z.boolean().optional(),
  appliedDate: z.iso.datetime({ offset: true }).optional(),
  jobUrl: z.url().optional(),
  salaryRange: z.string().optional(),
  tags: z
    .array(z.string())
    .optional()
    .describe(
      "Skills required for the job, e.g. ['React', 'TypeScript']. Replaces the job's existing tags wholesale rather than merging, so include the tags returned by find_job that should be kept (max 10 applied).",
    ),
};

export const McpUpdateJobSchema = z.object({
  ...McpUpdateJobInputShape,
  dueDate: z.iso.datetime({ offset: true }).optional().transform((v) => (v ? new Date(v) : undefined)),
  appliedDate: z.iso.datetime({ offset: true }).optional().transform((v) => (v ? new Date(v) : undefined)),
});

export type McpUpdateJobInput = z.infer<typeof McpUpdateJobSchema>;

// Batch wrappers — the per-item shapes are reused verbatim so the batch and
// single-item tools can never drift apart.
export const McpAddJobsBatchInputShape = {
  jobs: z
    .array(z.object(McpAddJobInputShape))
    .min(1)
    .max(APP_CONSTANTS.MCP_BATCH_MAX_ITEMS)
    .describe(
      `Up to ${APP_CONSTANTS.MCP_BATCH_MAX_ITEMS} jobs, each with the same fields as add_job. Processed in order; each item consumes one unit of the MCP rate-limit budget.`,
    ),
};

export const McpAddJobsBatchSchema = z.object({
  jobs: z.array(McpAddJobSchema).min(1).max(APP_CONSTANTS.MCP_BATCH_MAX_ITEMS),
});
export type McpAddJobsBatchInput = z.infer<typeof McpAddJobsBatchSchema>;

export const McpAddQuestionsBatchInputShape = {
  questions: z
    .array(z.object(McpAddQuestionInputShape))
    .min(1)
    .max(APP_CONSTANTS.MAX_QUESTIONS_PER_CALL)
    .describe(
      `Up to ${APP_CONSTANTS.MAX_QUESTIONS_PER_CALL} questions, each with the same fields as add_question. Each question consumes one unit of the MCP rate-limit budget.`,
    ),
};

export const McpAddQuestionsBatchSchema = z.object(McpAddQuestionsBatchInputShape);
export type McpAddQuestionsBatchInput = z.infer<typeof McpAddQuestionsBatchSchema>;

export const McpSaveMatchResultsBatchInputShape = {
  results: z
    .array(z.object(McpSaveMatchResultInputShape))
    .min(1)
    .max(APP_CONSTANTS.MCP_BATCH_MAX_ITEMS)
    .describe(
      `Up to ${APP_CONSTANTS.MCP_BATCH_MAX_ITEMS} match analyses, each with the same fields as save_match_result.`,
    ),
};

export const McpSaveMatchResultsBatchSchema = z.object({
  results: z
    .array(McpSaveMatchResultSchema)
    .min(1)
    .max(APP_CONSTANTS.MCP_BATCH_MAX_ITEMS),
});
export type McpSaveMatchResultsBatchInput = z.infer<
  typeof McpSaveMatchResultsBatchSchema
>;

export const MCP_LIST_JOBS_SORT_FIELDS = ["createdAt", "appliedDate", "matchScore"] as const;

// list_jobs — read-only, paged; lets an agent load what is already saved once
// per run instead of probing posting by posting.
export const McpListJobsInputShape = {
  company: z
    .string()
    .min(1)
    .optional()
    .describe("Only jobs at this company (case-insensitive, legal suffixes ignored)."),
  status: z
    .preprocess(
      (v) => (typeof v === "string" ? v.toLowerCase() : v),
      z.enum(JOB_STATUS_VALUES),
    )
    .optional()
    .describe(`Only jobs with this status. One of: ${JOB_STATUS_VALUES.join(", ")}.`),
  source: z
    .string()
    .min(1)
    .optional()
    .describe("Only jobs from this source, e.g. 'Indeed'."),
  createdAfter: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Only jobs saved at or after this ISO 8601 date-time."),
  query: z
    .string()
    .min(1)
    .optional()
    .describe("Case-insensitive text to find in the job title, company or description."),
  location: z
    .string()
    .min(1)
    .optional()
    .describe("Case-insensitive part of the location, e.g. 'Netherlands' matches 'Amsterdam, Netherlands'."),
  workplaceType: workplaceTypeField.describe(
    `Only jobs with this work arrangement. One of: ${Object.values(WORKPLACE_TYPES).join(", ")}.`,
  ),
  tags: z
    .array(z.string().min(1))
    .optional()
    .describe("Only jobs with any of these tags (case-insensitive)."),
  applied: z
    .boolean()
    .optional()
    .describe("true: only jobs marked applied; false: only jobs not applied yet."),
  hasMatchScore: z
    .boolean()
    .optional()
    .describe("true: only jobs with a match analysis score; false: only jobs without one."),
  minMatchScore: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe("Only jobs whose match score is at least this, 0-100 inclusive."),
  maxMatchScore: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe("Only jobs whose match score is at most this, 0-100 inclusive."),
  hasCoverLetter: z
    .boolean()
    .optional()
    .describe("true: only jobs with a linked cover letter; false: only jobs without one."),
  createdBefore: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Only jobs saved before this ISO 8601 date-time."),
  appliedAfter: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Only jobs applied to at or after this ISO 8601 date-time."),
  appliedBefore: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Only jobs applied to before this ISO 8601 date-time."),
  sortBy: z
    .enum(MCP_LIST_JOBS_SORT_FIELDS)
    .optional()
    .describe("Sort field, default createdAt (saved date). Jobs with no applied date or match score come last either way."),
  sortOrder: z
    .enum(["asc", "desc"])
    .optional()
    .describe("asc or desc, default desc."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(APP_CONSTANTS.MCP_LIST_JOBS_MAX_LIMIT)
    .optional()
    .describe(
      `Rows per page, default ${APP_CONSTANTS.MCP_LIST_JOBS_DEFAULT_LIMIT}, max ${APP_CONSTANTS.MCP_LIST_JOBS_MAX_LIMIT}.`,
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Rows to skip; pass the nextOffset from the previous page."),
};

export const McpListJobsSchema = z.object(McpListJobsInputShape);
export type McpListJobsInput = z.infer<typeof McpListJobsSchema>;

export const McpGetJobDetailsInputShape = {
  jobId: z
    .string()
    .min(1)
    .describe("Id of a saved job, from list_jobs, find_job or add_job."),
};

export const McpGetJobDetailsSchema = z.object(McpGetJobDetailsInputShape);
export type McpGetJobDetailsInput = z.infer<typeof McpGetJobDetailsSchema>;

// No arguments — always reads the caller's default resume.
export const McpGetResumeInputShape = {};

export const McpGetResumeSchema = z.object(McpGetResumeInputShape);

// The cap lives here only: agent chat's generate_cover_letter has none.
export const McpSaveCoverLetterInputShape = {
  jobId: z
    .string()
    .min(1)
    .describe("Id of a saved job, from list_jobs, find_job or add_job."),
  coverLetterText: z
    .string()
    .min(APP_CONSTANTS.MIN_COVER_LETTER_CHARS)
    .max(APP_CONSTANTS.MCP_COVER_LETTER_MAX_CHARS)
    .describe("The complete letter you drafted, as Markdown or plain text, at most 20,000 characters."),
};

export const McpSaveCoverLetterSchema = z.object(McpSaveCoverLetterInputShape);
export type McpSaveCoverLetterInput = z.infer<typeof McpSaveCoverLetterSchema>;

// get_job_details' structuredContent. Null and empty fields are left out.
export type McpJobDetails = {
  id: string;
  title: string;
  company: string;
  status: string;
  applied: boolean;
  createdAt: string;
  tags: string[];
  descriptionCompleteness: DescriptionCompleteness;
  location?: string;
  workplaceType?: string;
  jobType?: string;
  salaryRange?: string;
  jobUrl?: string;
  source?: string;
  appliedDate?: string;
  createdVia?: string;
  description?: string;
  match?: {
    matchScore: number;
    recommendation?: string;
    body?: string;
    resumeTitle?: string;
    matchedAt?: string;
  };
  coverLetter?: { id: string; title: string; content?: string };
};

// Every MCP tool handler returns this. structuredContent carries the
// machine-readable fields (duplicate flags, ids) alongside the prose.
// A type, not an interface: the SDK's result type has an index signature.
export type McpToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
};
