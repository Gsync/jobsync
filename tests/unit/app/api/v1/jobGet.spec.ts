import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: vi.fn() }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: vi.fn() }));
vi.mock("@/lib/telemetry", () => ({ log: { error: vi.fn() } }));
vi.mock("@/lib/db", () => ({ default: { job: { findFirst: vi.fn() } } }));

import { GET } from "@/app/api/v1/jobs/[id]/route";
import { resolveMcpToken } from "@/lib/mcp/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import prisma from "@/lib/db";

const db = prisma as unknown as { job: { findFirst: ReturnType<typeof vi.fn> } };
const call = (id: string) =>
  GET(new Request(`http://localhost/api/v1/jobs/${id}`, { headers: { authorization: "Bearer t" } }), { params: Promise.resolve({ id }) });
const row = {
  id: "j1", jobUrl: "https://careers.example.com/1", description: "<p>Lead UPI integrations</p>", jobType: "FT", workplaceType: "Hybrid",
  salaryRange: null, applied: true, appliedDate: new Date("2026-12-01T10:00:00Z"), createdAt: new Date("2026-11-30T10:00:00Z"),
  Status: { value: "applied" }, JobTitle: { label: "Senior TPM" }, Company: { label: "TIAA" }, Location: { label: "Pune" }, JobSource: null,
  tags: [{ label: "payments" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveMcpToken).mockResolvedValue({ ok: true, userId: "u1", tokenName: "pm-prep", scopes: ["jobs:write"], expiresAt: new Date("2027-01-01") });
  vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: true, remaining: 99, resetIn: 3_600_000 });
});

describe("GET /api/v1/jobs/{id}", () => {
  it("returns the caller's job with its description", async () => {
    db.job.findFirst.mockResolvedValue(row);
    const res = await call("j1");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(db.job.findFirst.mock.calls[0][0].where).toEqual({ id: "j1", userId: "u1" });
    expect(body.jobPath).toBe("/dashboard/myjobs/j1");
    expect(body.job).toMatchObject({ id: "j1", jobTitle: "Senior TPM", company: "TIAA", location: "Pune", status: "applied", source: null,
      jobDescription: "<p>Lead UPI integrations</p>", appliedDate: "2026-12-01T10:00:00.000Z", tags: ["payments"] });
  });

  it("answers 404 for a job that isn't yours or doesn't exist", async () => {
    db.job.findFirst.mockResolvedValue(null);
    expect((await call("other")).status).toBe(404);
  });

  it("rejects a bad token and a token without jobs:write before reading", async () => {
    vi.mocked(resolveMcpToken).mockResolvedValue({ ok: false, status: 401, error: "Invalid token" });
    expect((await call("j1")).status).toBe(401);
    vi.mocked(resolveMcpToken).mockResolvedValue({ ok: true, userId: "u1", tokenName: "x", scopes: ["questions:write"], expiresAt: new Date("2027-01-01") });
    expect((await call("j1")).status).toBe(403);
    expect(db.job.findFirst).not.toHaveBeenCalled();
  });

  it("counts against the shared rate limit", async () => {
    vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: false, remaining: 0, resetIn: 9_000 });
    const res = await call("j1");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("9");
  });
});
