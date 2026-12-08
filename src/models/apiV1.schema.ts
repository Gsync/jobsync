import { z } from "zod";
import { TASK_STATUSES, type TaskStatus } from "@/models/task.model";
import { JOB_STATUS_VALUES } from "@/lib/constants";
import { entityLabelValue } from "@/lib/jobs/canonicalize";
import {
  JOB_TYPES,
  WORKPLACE_TYPES,
  matchEnumEntry,
  type DescriptionCompleteness,
} from "@/models/job.model";

export type ApiV1ErrorResponse = { error: string };

export type ApiV1PingResponse = {
  app: "jobsync";
  version: string;
  tokenName: string;
  tokenExpiresAt: string;
  scopes: string[];
};

// Entity names stay under the (value, createdBy) unique index's size cap.
const NAME_MAX = 200;

const blankToUndefined = (v: string) => (v === "" ? undefined : v);

// Postgres text rejects NUL, so it is a 400 here rather than a 500 on write.
function text(field: string, opts: { required?: boolean; max?: number } = {}) {
  let schema = z.string().trim();
  if (opts.required) {
    schema = schema.min(1, { message: `${field} is required`, abort: true });
  }
  if (opts.max !== undefined) {
    schema = schema.max(opts.max, `${field} must be at most ${opts.max} characters`);
  }
  return schema.refine((v) => !v.includes("\u0000"), `${field} must not contain NUL characters`);
}

// Blank passes so an optional field can fall through to undefined.
function usableName(field: string, opts?: { stripLegalSuffix?: boolean }) {
  return [
    (v: string) => v === "" || entityLabelValue(v, opts) !== "",
    `${field} is not a usable name`,
  ] as const;
}

function optionalName(field: string) {
  return text(field, { max: NAME_MAX })
    .refine(...usableName(field))
    .transform(blankToUndefined)
    .optional();
}

// Plain z.object strips unknown keys; .strict() would break the v1 promise.
export const ApiV1AddJobSchema = z.object({
  company: text("company", { required: true, max: NAME_MAX }).refine(
    ...usableName("company", { stripLegalSuffix: true }),
  ),
  jobTitle: text("jobTitle", { required: true, max: NAME_MAX }).refine(
    ...usableName("jobTitle"),
  ),
  jobDescription: text("jobDescription", { max: 50_000 })
    .transform((v) => (v === "" ? "N/A" : v))
    .default("N/A"),
  jobUrl: text("jobUrl")
    .transform(blankToUndefined)
    .pipe(
      z
        .url({ protocol: /^https?$/, message: "jobUrl must be an http or https URL" })
        .optional(),
    )
    .optional(),
  location: optionalName("location"),
  source: optionalName("source"),
  jobType: text("jobType")
    .transform((v) => (v === "" ? undefined : (matchEnumEntry(JOB_TYPES, v)?.[1] ?? v)))
    .pipe(z.enum(JOB_TYPES).optional())
    .optional(),
  workplaceType: text("workplaceType")
    .transform((v) => (v === "" ? undefined : (matchEnumEntry(WORKPLACE_TYPES, v)?.[1] ?? v)))
    .pipe(z.enum(WORKPLACE_TYPES).optional())
    .optional(),
  salaryRange: text("salaryRange").transform(blankToUndefined).optional(),
  status: text("status")
    .transform((v) => (v === "" ? undefined : v.toLowerCase()))
    .pipe(z.enum(JOB_STATUS_VALUES).optional())
    .optional(),
  allowDuplicate: z.boolean().optional(),
  via: text("via", { max: 50 }).transform(blankToUndefined).optional(),
});

export type ApiV1AddJobInput = z.output<typeof ApiV1AddJobSchema>;

export type ApiV1Issue = { path: string; message: string };

export type ApiV1ValidationError = { error: "Invalid request"; issues: ApiV1Issue[] };

export type ApiV1AddJobCreated = {
  created: true;
  jobId: string;
  jobPath: string;
  descriptionCompleteness: DescriptionCompleteness;
};

export type ApiV1AddJobDuplicate = {
  created: false;
  duplicateOf: { id: string; title: string; company: string };
  jobPath: string;
};

export type ApiV1RateLimited = { error: "Rate limit exceeded"; retryAfterSeconds: number };

// ── Fork addition (anishTPM): Tasks API (/api/v1/tasks). Same conventions as above. ──

export const TASK_STATUS_VALUES = Object.keys(TASK_STATUSES) as [TaskStatus, ...TaskStatus[]];
export const TASKS_BATCH_MAX = 200;
export const TASKS_LIST_MAX = 200;

function taskText(field: string, opts: { min?: number; max: number }) {
  let s = z.string().trim();
  if (opts.min) s = s.min(opts.min, { message: `${field} must be at least ${opts.min} characters`, abort: true });
  return s
    .max(opts.max, `${field} must be at most ${opts.max} characters`)
    .refine((v) => !v.includes("\u0000"), `${field} must not contain NUL characters`);
}

const blankToNull = (v: string) => (v === "" ? null : v);

// A date (2026-12-05) or a date-time with an offset; null clears it.
const dueDate = z
  .union([
    z.null(),
    z.string().trim().transform(blankToNull).pipe(
      z.union([
        z.null(),
        z.iso.date().transform((d) => new Date(`${d}T12:00:00Z`)),
        z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
      ], { message: "dueDate must be a date (YYYY-MM-DD) or an ISO 8601 date-time" }),
    ),
  ])
  .optional();

const fields = {
  title: taskText("title", { min: 2, max: 200 }),
  description: z.union([z.null(), taskText("description", { max: 2000 }).transform(blankToNull)]).optional(),
  status: z.enum(TASK_STATUS_VALUES, { message: `status must be one of: ${TASK_STATUS_VALUES.join(", ")}` }).optional(),
  priority: z.number().int().min(0).max(10).optional(),
  percentComplete: z.number().int().min(0).max(100).optional(),
  dueDate,
};

export const ApiV1TaskKey = taskText("externalKey", { min: 1, max: 200 });

export const ApiV1CreateTaskSchema = z.object({ ...fields, externalKey: ApiV1TaskKey.optional() });

export const ApiV1UpdateTaskSchema = z
  .object({ ...fields, title: fields.title.optional() })
  .refine((o) => Object.values(o).some((v) => v !== undefined), { message: "Send at least one field to change" });

export const ApiV1BatchTasksSchema = z.object({
  tasks: z
    .array(z.object({ ...fields, title: fields.title.optional(), externalKey: ApiV1TaskKey }))
    .min(1, "tasks must have at least one item")
    .max(TASKS_BATCH_MAX, `tasks can have at most ${TASKS_BATCH_MAX} items`)
    .refine((a) => new Set(a.map((t) => t.externalKey)).size === a.length, { message: "Each externalKey may appear only once per batch" }),
});

export const ApiV1ListTasksSchema = z.object({
  status: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(TASK_STATUS_VALUES, { message: `status must be one of: ${TASK_STATUS_VALUES.join(", ")}` })).optional()),
  externalKeyPrefix: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(TASKS_LIST_MAX).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ApiV1Task = {
  id: string;
  externalKey: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: number;
  percentComplete: number;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
};

// Fork addition (anishTPM): GET /api/v1/jobs/{id} response body's `job`.
export type ApiV1Job = {
  id: string;
  jobTitle: string;
  company: string;
  location: string | null;
  status: string;
  jobUrl: string | null;
  source: string | null;
  jobType: string;
  workplaceType: string | null;
  salaryRange: string | null;
  jobDescription: string;
  applied: boolean;
  appliedDate: string | null;
  createdAt: string;
  tags: string[];
};
