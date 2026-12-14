import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/jobs/route";
import { POST as LOOKUP } from "@/app/api/v1/jobs/lookup/route";
import { POST as MATCH } from "@/app/api/v1/match/route";
import { GET } from "@/app/api/v1/ping/route";
import { createJobFromNames } from "@/lib/jobs/createJobFromNames";
import { findCompanyBlock } from "@/lib/jobs/companyBlock";
import { getCompanyHistory } from "@/lib/jobs/companyHistory";
import { findDuplicateJob } from "@/lib/jobs/jobDedupe";
import { resolveMcpToken } from "@/lib/mcp/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { scoreJobMatch } from "@/lib/apiV1/match/score";
import { ApiV1AddJobSchema, ApiV1LookupSchema, ApiV1MatchSchema } from "@/models/apiV1.schema";
import { contractViolations } from "./contract/contractCheck";
import {
  V1_LOOKUP_REQUESTS, V1_MATCH_REQUESTS, V1_REQUESTS, V1_RESPONSES,
} from "./contract/v1.contract";

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: vi.fn() }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: vi.fn() }));
vi.mock("@/lib/jobs/createJobFromNames", () => ({ createJobFromNames: vi.fn() }));
vi.mock("@/lib/jobs/jobDedupe", () => ({ findDuplicateJob: vi.fn() }));
vi.mock("@/lib/jobs/companyBlock", () => ({ findCompanyBlock: vi.fn() }));
vi.mock("@/lib/jobs/companyHistory", () => ({ getCompanyHistory: vi.fn() }));
// Only scoreJobMatch is faked, so the real matchOutcomeResponse builds the body
vi.mock("@/lib/apiV1/match/score", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/apiV1/match/score")>()),
  scoreJobMatch: vi.fn(),
}));
vi.mock("@/lib/telemetry", () => ({
  log: { error: vi.fn() },
  withSpan: (_name: string, _attrs: unknown, fn: (span: unknown) => unknown) =>
    fn({ setAttrs() {}, end() {} }),
}));
vi.mock("@/lib/db", () => ({ default: {} }));

const rule = "Preserve public v1 clients (wiki/api.md and root CLAUDE.md, Public API v1).";
const token = {
  ok: true as const, userId: "user-1", tokenName: "Extension",
  scopes: ["jobs:write"], expiresAt: new Date("2027-02-13T10:00:00Z"),
};
const minimal = { company: "Acme", jobTitle: "Engineer" };
const headers = { authorization: "Bearer t", "content-type": "application/json" };

function lookup(body: unknown) {
  return LOOKUP(new Request("http://localhost/api/v1/jobs/lookup", {
    method: "POST", headers, body: JSON.stringify(body),
  }));
}

function match(body: unknown) {
  return MATCH(new Request("http://localhost/api/v1/match", {
    method: "POST", headers, body: JSON.stringify(body),
  }));
}

function post(body: unknown) {
  return POST(new Request("http://localhost/api/v1/jobs", {
    method: "POST", headers, body: JSON.stringify(body),
  }));
}

const responses = {
  created: () => post(minimal),
  duplicate() {
    vi.mocked(createJobFromNames).mockResolvedValue({
      created: false, resolutions: [], message: "Already saved",
      duplicateOf: {
        id: "j1", title: "Engineer", company: "Acme",
        location: null, status: "draft", updatable: true,
        applied: false, savedAt: new Date("2026-11-03T14:02:11Z"),
      },
    });
    return post(minimal);
  },
  blocked() {
    vi.mocked(createJobFromNames).mockResolvedValue({
      created: false, resolutions: [], message: "Acme is on your block list",
      companyBlock: { company: "Acme", reason: "Rejected 3 times" },
    });
    return post(minimal);
  },
  validationError: () => post({}),
  rateLimited() {
    vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: false, remaining: 0, resetIn: 1000 });
    return post(minimal);
  },
  unauthorized() {
    vi.mocked(resolveMcpToken).mockResolvedValue({ ok: false, status: 401, error: "Invalid token" });
    return post(minimal);
  },
  forbidden() {
    vi.mocked(resolveMcpToken).mockResolvedValue({ ...token, scopes: ["questions:write"] });
    return post(minimal);
  },
  ping: () => GET(new Request("http://localhost/api/v1/ping", { headers })),
  lookupEmpty: () => lookup(minimal),
  lookupFound() {
    const savedAt = new Date("2026-11-03T14:02:11Z");
    vi.mocked(findDuplicateJob).mockResolvedValue({
      matched: [],
      duplicate: {
        id: "j1", title: "Engineer", company: "Acme", location: null, status: "applied",
        updatable: false, applied: true, savedAt,
      },
    });
    vi.mocked(findCompanyBlock).mockResolvedValue({ company: "Acme", reason: "Ghosted" });
    vi.mocked(getCompanyHistory).mockResolvedValue({
      company: "Acme", total: 1, appliedCount: 1,
      jobs: [{ id: "j0", title: "Developer", status: "rejected", applied: true, savedAt, appliedDate: null }],
    });
    return lookup(minimal);
  },
  matchScored() {
    vi.mocked(scoreJobMatch).mockResolvedValue({
      kind: "scored",
      body: {
        matchScore: 72, resume: { id: "r1", title: "Main", resumePath: "/dashboard/profile/resume/r1" },
        model: { provider: "ollama", providerName: "Ollama", name: "qwen3.5:9b" },
      },
    });
    return match(V1_MATCH_REQUESTS[0].body);
  },
  matchFailure() {
    vi.mocked(scoreJobMatch).mockResolvedValue({ kind: "failed", reason: "noDefaultResume", ctx: {} });
    return match(V1_MATCH_REQUESTS[0].body);
  },
} satisfies Record<keyof typeof V1_RESPONSES, () => Promise<Response>>;

describe("public API v1 contract", () => {
  beforeEach(() => {
    vi.mocked(resolveMcpToken).mockResolvedValue(token);
    vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: true, remaining: 99, resetIn: 1000 });
    vi.mocked(createJobFromNames).mockResolvedValue({
      created: true, jobId: "j1", descriptionCompleteness: "full", resolutions: [], message: "Saved",
    });
    vi.mocked(findDuplicateJob).mockResolvedValue({ duplicate: null, matched: [] });
    vi.mocked(findCompanyBlock).mockResolvedValue(null);
    vi.mocked(getCompanyHistory).mockResolvedValue(null);
  });

  it.each(V1_LOOKUP_REQUESTS)("still accepts the $name lookup body", ({ body, parsed, source }) => {
    expect(ApiV1LookupSchema.parse(body), source).toEqual(parsed);
  });

  it.each(V1_MATCH_REQUESTS)("still accepts the $name match body", ({ body, parsed, source }) => {
    expect(ApiV1MatchSchema.parse(body), source).toEqual(parsed);
  });

  it.each(V1_REQUESTS)("still accepts the $name body", async ({ body, parsed, source }) => {
    const res = await post(body);
    const { via, ...fields } = parsed;
    expect(res.status, source).toBe(201);
    expect(createJobFromNames, source).toHaveBeenCalledWith(
      { ...fields, createdVia: via ?? token.tokenName }, token.userId,
    );
  });

  it.each(Object.entries(V1_RESPONSES))("preserves the %s response", async (name, contract) => {
    const res = await responses[name as keyof typeof responses]();
    expect(res.status, rule).toBe(contract.status);
    const body = await res.json();
    expect(contractViolations(body, contract.fields), rule).toEqual([]);
    if (name === "validationError") expect(body.issues.length, rule).toBeGreaterThan(0);
    if (name === "ping") expect(body.scopes, rule).toContain("jobs:write");
  });

  it("would catch a tightened request schema", () => {
    const request = V1_REQUESTS.find(({ name }) => name === "unknown keys")!;
    expect(ApiV1AddJobSchema.safeParse(request.body).success, rule).toBe(true);
    expect(ApiV1AddJobSchema.strict().safeParse(request.body).success, rule).toBe(false);
  });
});

describe("contractViolations", () => {
  it.each([
    [{}, ["count: expected number, got missing"]],
    [{ count: "1" }, ["count: expected number, got string"]],
    [{ count: null }, ["count: expected number, got null"]],
    [{ count: 1, extra: true }, []],
  ] as const)("checks the recorded field in %j", (actual, expected) => {
    expect(contractViolations(actual, { count: "number" })).toEqual(expected);
  });

  it("identifies the individual issue missing its message", () => {
    const actual = { issues: [{ path: "a" }, { path: "b", message: "ok" }] };
    expect(contractViolations(actual, {
      issues: "array", "issues[].path": "string", "issues[].message": "string",
    })).toEqual(["issues[0].message: expected string, got missing"]);
  });
});
