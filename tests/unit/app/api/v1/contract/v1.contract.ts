// Hand-edited. A failure means the code broke the v1 promise; fix the code.
// Never regenerate (root CLAUDE.md, Public API v1).
import type { FieldType } from "./contractCheck";

const wiki = "wiki/api.md";
const extension = "docs/implemented/2026-11-15-browser-extension.md";
const minimal = { company: "Acme", jobTitle: "API Test Engineer" };
const defaultJob = { ...minimal, jobDescription: "N/A" };
const curl = { ...minimal, jobUrl: "https://example.com/jobs/1", via: "curl" };
const extensionJob = {
  ...minimal, location: "Calgary, AB", workplaceType: "Hybrid", salaryRange: "CAD 90k–110k",
  jobUrl: "https://example.com/jobs/1", status: "draft",
  jobDescription: "## Responsibilities\n\n- Test public APIs", source: "Greenhouse",
};

export const V1_REQUESTS: {
  name: string; source: string; body: unknown; parsed: Record<string, unknown>;
}[] = [
  { name: "wiki curl example", source: wiki, body: curl, parsed: { ...curl, jobDescription: "N/A" } },
  { name: "minimal", source: wiki, body: minimal, parsed: defaultJob },
  { name: "extension save", source: extension, body: extensionJob, parsed: extensionJob },
  {
    name: "extension save anyway", source: extension,
    body: { ...extensionJob, allowDuplicate: true }, parsed: { ...extensionJob, allowDuplicate: true },
  },
  {
    name: "blank optionals", source: wiki,
    body: {
      ...minimal, jobDescription: "", jobUrl: "", location: "", source: "", jobType: "",
      workplaceType: "", salaryRange: "", status: "", via: "",
    },
    parsed: defaultJob,
  },
  {
    name: "unknown keys", source: "root CLAUDE.md, Public API v1",
    body: { ...minimal, tags: ["React"], dueDate: "2026-12-01", extensionVersion: "1.0.0" },
    parsed: defaultJob,
  },
  {
    name: "mixed-case enums", source: wiki,
    body: { ...minimal, jobType: "full time", workplaceType: "REMOTE", status: "Applied" },
    parsed: { ...defaultJob, jobType: "Full-time", workplaceType: "Remote", status: "applied" },
  },
];

export const V1_LOOKUP_REQUESTS: {
  name: string; source: string; body: unknown; parsed: Record<string, unknown>;
}[] = [
  { name: "minimal", source: wiki, body: minimal, parsed: minimal },
  {
    name: "with jobUrl", source: wiki,
    body: { ...minimal, jobUrl: "https://example.com/jobs/1" },
    parsed: { ...minimal, jobUrl: "https://example.com/jobs/1" },
  },
  {
    name: "extension add-job body", source: extension, body: extensionJob,
    parsed: { ...minimal, jobUrl: extensionJob.jobUrl },
  },
];

const posting = "We are hiring a test engineer. ".repeat(7).trim();
const matchMinimal = { ...minimal, jobDescription: posting };

export const V1_MATCH_REQUESTS: {
  name: string; source: string; body: unknown; parsed: Record<string, unknown>;
}[] = [
  { name: "minimal", source: wiki, body: matchMinimal, parsed: matchMinimal },
  {
    name: "extension add-job body", source: extension,
    body: { ...extensionJob, jobDescription: posting },
    parsed: { ...matchMinimal, location: extensionJob.location, workplaceType: extensionJob.workplaceType },
  },
];

type ResponseName = "created" | "duplicate" | "blocked" | "validationError" | "rateLimited"
  | "unauthorized" | "forbidden" | "ping" | "lookupEmpty" | "lookupFound"
  | "matchScored" | "matchFailure";

export const V1_RESPONSES: Record<ResponseName, { status: number; fields: Record<string, FieldType> }> = {
  created: {
    status: 201,
    fields: { created: "boolean", jobId: "string", jobPath: "string", descriptionCompleteness: "string" },
  },
  duplicate: {
    status: 409,
    fields: {
      created: "boolean", duplicateOf: "object", "duplicateOf.id": "string",
      "duplicateOf.title": "string", "duplicateOf.company": "string", jobPath: "string",
    },
  },
  blocked: {
    status: 400,
    fields: {
      error: "string", issues: "array", "issues[].path": "string", "issues[].message": "string",
      blocked: "object", "blocked.company": "string", "blocked.reason": "string",
    },
  },
  validationError: {
    status: 400,
    fields: { error: "string", issues: "array", "issues[].path": "string", "issues[].message": "string" },
  },
  rateLimited: { status: 429, fields: { error: "string", retryAfterSeconds: "number" } },
  unauthorized: { status: 401, fields: { error: "string" } },
  forbidden: { status: 403, fields: { error: "string" } },
  ping: {
    status: 200,
    fields: {
      app: "string", version: "string", tokenName: "string", tokenExpiresAt: "string",
      scopes: "array", "scopes[]": "string",
    },
  },
  lookupEmpty: {
    status: 200,
    fields: { saved: "null", blocked: "null", companyHistory: "null" },
  },
  lookupFound: {
    status: 200,
    fields: {
      saved: "object", "saved.id": "string", "saved.title": "string", "saved.company": "string",
      "saved.status": "string", "saved.applied": "boolean", "saved.savedAt": "string",
      "saved.jobPath": "string",
      blocked: "object", "blocked.company": "string", "blocked.reason": "string",
      companyHistory: "object", "companyHistory.company": "string",
      "companyHistory.total": "number", "companyHistory.appliedCount": "number",
      "companyHistory.jobs": "array", "companyHistory.jobs[].id": "string",
      "companyHistory.jobs[].title": "string", "companyHistory.jobs[].status": "string",
      "companyHistory.jobs[].applied": "boolean", "companyHistory.jobs[].savedAt": "string",
      "companyHistory.jobs[].appliedDate": "null", "companyHistory.jobs[].jobPath": "string",
    },
  },
  matchScored: {
    status: 200,
    fields: {
      matchScore: "number", resume: "object", "resume.id": "string", "resume.title": "string",
      "resume.resumePath": "string", model: "object", "model.provider": "string", "model.providerName": "string",
      "model.name": "string",
    },
  },
  matchFailure: { status: 422, fields: { error: "string", reason: "string", fixPath: "string" } },
};
