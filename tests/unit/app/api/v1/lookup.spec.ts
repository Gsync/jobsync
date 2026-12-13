import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  type Row = Record<string, any>;
  const state = {
    jobs: [] as Row[],
    blocked: [] as { value: string; createdBy: string; label: string; blockReason: string }[],
  };
  const methods = [
    "findFirst", "findUnique", "findMany", "count",
    "create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany",
  ] as const;
  const delegate = () =>
    Object.fromEntries(methods.map((m) => [m, vi.fn()])) as Record<
      (typeof methods)[number],
      ReturnType<typeof vi.fn>
    >;
  const db = {
    job: delegate(),
    company: delegate(),
    jobTitle: delegate(),
    location: delegate(),
    jobSource: delegate(),
    tag: delegate(),
    jobStatus: delegate(),
  };
  return { state, db };
});

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: vi.fn() }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: vi.fn() }));
vi.mock("@/lib/db", () => ({ default: h.db }));
vi.mock("@/lib/jobs/resolve", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/jobs/resolve")>()),
  findCompany: vi.fn(),
  findJobTitle: vi.fn(),
}));
vi.mock("@/lib/jobs/createJobRecord", () => ({ createJobRecord: vi.fn() }));
vi.mock("@/lib/telemetry", () => ({
  log: { error: vi.fn() },
  withSpan: vi.fn(),
}));

import { POST } from "@/app/api/v1/jobs/lookup/route";
import { resolveMcpToken } from "@/lib/mcp/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { findCompany, findJobTitle } from "@/lib/jobs/resolve";
import { createJobRecord } from "@/lib/jobs/createJobRecord";
import { createJobFromNames } from "@/lib/jobs/createJobFromNames";
import { log, withSpan } from "@/lib/telemetry";

const DAY = 24 * 60 * 60 * 1000;
const acme = { id: "c1", label: "Acme", created: false };
const dev = { id: "t1", label: "Developer", created: false };
const minimal = { company: "Acme", jobTitle: "Developer" };
const span = { setAttrs: vi.fn(), end: vi.fn() };

let seq = 0;
function job(over: Record<string, any> = {}) {
  seq += 1;
  return {
    id: `j${seq}`,
    userId: "user-1",
    companyId: "c1",
    jobTitleId: "t1",
    jobUrl: null,
    createdAt: new Date(Date.now() - 10 * DAY),
    applied: false,
    appliedDate: null,
    createdVia: null,
    Status: { value: "draft" },
    JobTitle: { label: "Developer" },
    Company: { label: "Acme" },
    Location: null,
    ...over,
  };
}

// A tiny in-memory Job table honouring the where keys the lookup sends
function matches(row: Record<string, any>, where: Record<string, any>): boolean {
  if (row.userId !== where.userId) return false;
  if (where.companyId !== undefined && row.companyId !== where.companyId) return false;
  if (where.jobTitleId !== undefined && row.jobTitleId !== where.jobTitleId) return false;
  if (typeof where.jobUrl === "string" && row.jobUrl !== where.jobUrl) return false;
  if (where.jobUrl?.not === null && row.jobUrl === null) return false;
  if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) return false;
  if (where.applied !== undefined && row.applied !== where.applied) return false;
  if (where.id?.not !== undefined && row.id === where.id.not) return false;
  return true;
}

const newestFirst = (a: any, b: any) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1);

function select(args: any) {
  return h.state.jobs.filter((r) => matches(r, args.where)).sort(newestFirst);
}

function installFakeDb() {
  h.state.jobs = [];
  h.state.blocked = [];
  h.db.job.findFirst.mockImplementation(async (args: any) => select(args)[0] ?? null);
  h.db.job.findMany.mockImplementation(async (args: any) =>
    select(args).slice(0, args.take ?? Infinity),
  );
  h.db.job.count.mockImplementation(async (args: any) => select(args).length);
  h.db.company.findFirst.mockImplementation(async ({ where }: any) => {
    const hit = h.state.blocked.find(
      (b) => b.value === where.value && b.createdBy === where.createdBy,
    );
    return hit ? { label: hit.label, blockReason: hit.blockReason } : null;
  });
  h.db.company.findUnique.mockResolvedValue(null);
  h.db.jobTitle.findUnique.mockResolvedValue(null);
  h.db.company.create.mockImplementation(async ({ data }: any) => ({ id: "c-new", label: data.label }));
  h.db.jobTitle.create.mockImplementation(async ({ data }: any) => ({ id: "t-new", label: data.label }));
  h.db.jobStatus.findUnique.mockResolvedValue({ id: "s-draft" });
}

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/v1/jobs/lookup", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function mockToken(scopes = ["jobs:write"]) {
  vi.mocked(resolveMcpToken).mockResolvedValue({
    ok: true,
    userId: "user-1",
    tokenName: "Chrome extension",
    scopes,
    expiresAt: new Date("2027-02-13T10:00:00.000Z"),
  });
}

const writeMethods = ["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"] as const;

describe("POST /api/v1/jobs/lookup", () => {
  beforeEach(() => {
    installFakeDb();
    mockToken();
    vi.mocked(findCompany).mockResolvedValue(acme);
    vi.mocked(findJobTitle).mockResolvedValue(dev);
    vi.mocked(createJobRecord).mockResolvedValue({ id: "new-job" } as never);
    vi.mocked(withSpan).mockImplementation(async (_name, _attrs, fn) => fn(span as never));
  });

  const cases: [string, () => void, Record<string, unknown>, boolean][] = [
    [
      "a URL variant with www and tracking params",
      () => h.state.jobs.push(job({ id: "url-1", jobUrl: "https://www.example.com/job/1?utm_source=x", createdAt: new Date(Date.now() - 400 * DAY) })),
      { ...minimal, jobUrl: "https://example.com/job/1" },
      true,
    ],
    [
      "the same company and title at 59 days",
      () => h.state.jobs.push(job({ id: "n-59", createdAt: new Date(Date.now() - 59 * DAY) })),
      minimal,
      true,
    ],
    [
      "the same company and title at 61 days",
      () => h.state.jobs.push(job({ id: "n-61", createdAt: new Date(Date.now() - 61 * DAY) })),
      minimal,
      false,
    ],
    [
      "no URL and nothing saved",
      () => {},
      minimal,
      false,
    ],
    [
      "an unknown company",
      () => {
        h.state.jobs.push(job({ id: "other" }));
        vi.mocked(findCompany).mockResolvedValue(null);
      },
      { ...minimal, company: "Globex" },
      false,
    ],
  ];

  it.each(cases)("agrees with add-job on %s", async (_name, seed, body, expected) => {
    seed();

    const res = await post(body);
    const { saved } = await res.json();
    const added = await createJobFromNames(
      { ...(body as typeof minimal), jobDescription: "N/A" },
      "user-1",
    );

    expect(res.status).toBe(200);
    expect(saved !== null).toBe(expected);
    expect(saved?.id ?? null).toBe(added.duplicateOf?.id ?? null);
  });

  it("reports a blocked company matched through its legal suffix", async () => {
    h.state.blocked.push({ value: "acme", createdBy: "user-1", label: "Acme", blockReason: "Ghosted" });

    const res = await post({ ...minimal, company: "Acme Inc." });

    expect((await res.json()).blocked).toEqual({ company: "Acme", reason: "Ghosted" });
  });

  it("reports both saved and blocked for a job saved before the block", async () => {
    h.state.jobs.push(job({ id: "saved-1", applied: true, Status: { value: "applied" } }));
    h.state.blocked.push({ value: "acme", createdBy: "user-1", label: "Acme", blockReason: "" });

    const body = await (await post(minimal)).json();

    expect(body.saved).toEqual({
      id: "saved-1",
      title: "Developer",
      company: "Acme",
      status: "applied",
      applied: true,
      savedAt: h.state.jobs[0].createdAt.toISOString(),
      jobPath: "/dashboard/myjobs/saved-1",
    });
    expect(body.blocked).toEqual({ company: "Acme", reason: "" });
  });

  it("excludes the saved job from companyHistory", async () => {
    h.state.jobs.push(job({ id: "saved-1", createdAt: new Date(Date.now() - DAY) }));
    h.state.jobs.push(job({ id: "older", createdAt: new Date(Date.now() - 90 * DAY) }));

    const body = await (await post(minimal)).json();

    expect(body.saved.id).toBe("saved-1");
    expect(body.companyHistory.total).toBe(1);
    expect(body.companyHistory.jobs.map((j: any) => j.id)).toEqual(["older"]);
  });

  it("caps companyHistory at five, newest first", async () => {
    for (let i = 1; i <= 7; i++) {
      h.state.jobs.push(job({ id: `h${i}`, createdAt: new Date(Date.now() - (60 + i) * DAY) }));
    }

    const { companyHistory } = await (await post(minimal)).json();

    expect(companyHistory.total).toBe(7);
    expect(companyHistory.jobs.map((j: any) => j.id)).toEqual(["h1", "h2", "h3", "h4", "h5"]);
    expect(companyHistory.jobs[0]).toEqual({
      id: "h1",
      title: "Developer",
      status: "draft",
      applied: false,
      savedAt: h.state.jobs[0].createdAt.toISOString(),
      appliedDate: null,
      jobPath: "/dashboard/myjobs/h1",
    });
  });

  it("counts an applied job older than the five newest", async () => {
    for (let i = 1; i <= 6; i++) {
      h.state.jobs.push(
        job({ id: `h${i}`, applied: i === 6, createdAt: new Date(Date.now() - (60 + i) * DAY) }),
      );
    }

    const { companyHistory } = await (await post(minimal)).json();

    expect(companyHistory.jobs.some((j: any) => j.applied)).toBe(false);
    expect(companyHistory.appliedCount).toBe(1);
  });

  it("reports applied: true with a null appliedDate", async () => {
    h.state.jobs.push(job({ id: "h1", applied: true, appliedDate: null, createdAt: new Date(Date.now() - 90 * DAY) }));

    const { companyHistory } = await (await post(minimal)).json();

    expect(companyHistory.jobs[0]).toMatchObject({ applied: true, appliedDate: null });
    expect(companyHistory.appliedCount).toBe(1);
  });

  it("is all null for an unknown company", async () => {
    vi.mocked(findCompany).mockResolvedValue(null);

    const res = await post({ ...minimal, company: "Globex" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: null, blocked: null, companyHistory: null });
  });

  it("never reads another user's rows", async () => {
    h.state.jobs.push(job({ id: "mine" }), job({ id: "theirs", userId: "user-2", createdAt: new Date() }));

    const body = await (await post({ ...minimal, jobUrl: "https://example.com/job/9" })).json();

    expect(body.saved.id).toBe("mine");
    for (const fn of [h.db.job.findFirst, h.db.job.findMany, h.db.job.count]) {
      for (const [args] of fn.mock.calls) expect(args.where.userId).toBe("user-1");
    }
    for (const [args] of h.db.company.findFirst.mock.calls) {
      expect(args.where.createdBy).toBe("user-1");
    }
    expect(findCompany).toHaveBeenCalled();
    for (const fn of [findCompany, findJobTitle]) {
      for (const call of vi.mocked(fn).mock.calls) expect(call[1]).toBe("user-1");
    }
  });

  it("writes nothing", async () => {
    h.state.jobs.push(job({ id: "saved-1" }), job({ id: "older", createdAt: new Date(Date.now() - 90 * DAY) }));
    h.state.blocked.push({ value: "acme", createdBy: "user-1", label: "Acme", blockReason: "" });

    await post({ ...minimal, jobUrl: "https://example.com/job/1" });

    for (const delegate of Object.values(h.db)) {
      for (const method of writeMethods) expect(delegate[method]).not.toHaveBeenCalled();
    }
  });

  it("never answers 404 and never counts against the rate limit", async () => {
    const statuses: number[] = [];
    statuses.push((await post(minimal)).status);
    statuses.push((await post("{")).status);
    vi.mocked(resolveMcpToken).mockResolvedValueOnce({ ok: false, status: 401, error: "Invalid token" });
    statuses.push((await post(minimal)).status);
    mockToken(["questions:write"]);
    statuses.push((await post(minimal)).status);
    mockToken();
    h.db.company.findFirst.mockRejectedValueOnce(new Error("db down"));
    statuses.push((await post(minimal)).status);

    expect(statuses).toEqual([200, 400, 401, 403, 500]);
    expect(checkMcpRateLimit).not.toHaveBeenCalled();
  });

  it("returns 500 with a fixed message and logs the cause", async () => {
    h.db.company.findFirst.mockRejectedValueOnce(new Error("db down"));

    const res = await post(minimal);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to look up job" });
    expect(log.error).toHaveBeenCalledWith("[API v1] lookup failed", expect.anything());
  });

  it("ignores the rest of an add-job body", async () => {
    const res = await post({
      ...minimal,
      jobUrl: "https://example.com/job/1",
      jobDescription: "## Responsibilities",
      location: "Calgary, AB",
      workplaceType: "REMOTE",
      jobType: "full time",
      salaryRange: "CAD 90k",
      source: "Greenhouse",
      status: "draft",
      allowDuplicate: true,
      via: "Extension",
      extensionVersion: "1.2.3",
    });

    expect(res.status).toBe(200);
  });

  it("traces one job.lookup span with outcome attributes and no posting text", async () => {
    h.state.jobs.push(job({ id: "saved-1" }), job({ id: "older", createdAt: new Date(Date.now() - 90 * DAY) }));
    h.state.blocked.push({ value: "acme", createdBy: "user-1", label: "Acme", blockReason: "" });

    await post({ ...minimal, jobUrl: "https://example.com/job/7" });

    expect(withSpan).toHaveBeenCalledTimes(1);
    expect(vi.mocked(withSpan).mock.calls[0][0]).toBe("job.lookup");
    const attrs = Object.assign(
      {},
      ...[...span.setAttrs.mock.calls, ...span.end.mock.calls].map(([a]) => a ?? {}),
    );
    expect(attrs).toEqual({
      "http.response.status_code": 200,
      "jobsync.user_id": "user-1",
      "jobsync.lookup.saved": true,
      "jobsync.lookup.blocked": true,
      "jobsync.lookup.history_total": 1,
    });
    const recorded = JSON.stringify([
      vi.mocked(withSpan).mock.calls[0][1],
      span.setAttrs.mock.calls,
      span.end.mock.calls,
    ]);
    for (const text of ["Acme", "Developer", "example.com"]) {
      expect(recorded).not.toContain(text);
    }
  });

  it("records the status code on a refused request", async () => {
    const res = await post("{");

    expect(res.status).toBe(400);
    const attrs = Object.assign({}, ...span.setAttrs.mock.calls.map(([a]) => a));
    expect(attrs["http.response.status_code"]).toBe(400);
    expect(attrs["jobsync.lookup.saved"]).toBeUndefined();
  });

  it("returns 400 for bad JSON", async () => {
    const res = await post("{");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid request",
      issues: [{ path: "", message: "Body must be valid JSON" }],
    });
  });

  it("returns 400 naming a missing company", async () => {
    const res = await post({ jobTitle: "Developer" });

    expect(res.status).toBe(400);
    expect((await res.json()).issues[0].path).toBe("company");
  });

  it("returns 401 and 403 from auth", async () => {
    vi.mocked(resolveMcpToken).mockResolvedValueOnce({ ok: false, status: 401, error: "Invalid token" });
    expect((await post(minimal)).status).toBe(401);

    mockToken(["questions:write"]);
    expect((await post(minimal)).status).toBe(403);
    expect(findCompany).not.toHaveBeenCalled();
  });
});
