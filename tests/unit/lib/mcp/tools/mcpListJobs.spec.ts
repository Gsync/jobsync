import { handleListJobs } from "@/lib/mcp/tools/listJobs";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { PrismaClient } from "@/generated/prisma/client";
import { McpListJobsSchema } from "@/models/mcp.schema";
import { HAS_ANALYZED_SCORE, NO_ANALYZED_SCORE } from "@/actions/job/shared";
import { buildPrerankMatchData } from "@/lib/ai/jobMatch/matchResult";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = { job: { findMany: vi.fn(), count: vi.fn() } };
  return { PrismaClient: vi.fn(function () { return mPrismaClient; }) };
});

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const NOT_DISMISSED = {
  OR: [{ discoveryStatus: null }, { discoveryStatus: { not: "dismissed" } }],
};

const A = "2026-09-01T00:00:00Z";
const B = "2026-10-01T00:00:00Z";
const C = "2026-11-01T00:00:00Z";
const D = "2026-12-01T00:00:00Z";

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    jobUrl: null,
    createdAt: new Date("2026-09-18T10:00:00Z"),
    Status: { value: "applied" },
    JobTitle: { label: "Senior UI Engineer" },
    Company: { label: "Atolio" },
    Location: null,
    workplaceType: null,
    applied: false,
    appliedDate: null,
    matchScore: null,
    matchData: null,
    coverLetterId: null,
    createdVia: null,
    tags: [],
    ...overrides,
  };
}

const list = (input: Record<string, unknown>) =>
  handleListJobs(McpListJobsSchema.parse(input), "user-1");

const args = () => (prisma.job.findMany as any).mock.calls[0][0];

describe("handleListJobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (checkMcpRateLimit as any).mockReturnValue({ allowed: true, resetIn: 0 });
    (prisma.job.findMany as any).mockResolvedValue([]);
    (prisma.job.count as any).mockResolvedValue(0);
  });

  it("scopes to the user and applies every filter by canonical value", async () => {
    await list({
      company: "Atolio Inc.",
      status: "applied",
      source: "Indeed",
      createdAfter: "2026-09-01T00:00:00Z",
    });

    expect(args().where).toEqual({
      userId: "user-1",
      AND: [NOT_DISMISSED],
      Company: { value: "atolio" },
      Status: { value: "applied" },
      JobSource: { value: "indeed" },
      createdAt: { gte: new Date("2026-09-01T00:00:00Z") },
    });
  });

  it("returns compact rows and the next offset when more remain", async () => {
    (prisma.job.count as any).mockResolvedValue(7);
    (prisma.job.findMany as any).mockResolvedValue([row("a"), row("b")]);

    const result = await list({ limit: 2, offset: 4 });

    expect(args()).toMatchObject({ skip: 4, take: 2 });
    expect(result.structuredContent).toEqual({
      jobs: [
        {
          id: "a",
          company: "Atolio",
          title: "Senior UI Engineer",
          location: null,
          status: "applied",
          createdAt: "2026-09-18T10:00:00.000Z",
          jobUrl: null,
          workplaceType: null,
          applied: false,
          appliedDate: null,
          matchScore: null,
          hasCoverLetter: false,
          tags: [],
          createdVia: null,
        },
        expect.objectContaining({ id: "b" }),
      ],
      total: 7,
      nextOffset: 6,
    });
    expect(result.content[0].text).toMatch(/^7 jobs match, showing 5–6/);
    expect(result.content[0].text).toContain("offset 6");
  });

  it("returns a null next offset on the last page", async () => {
    (prisma.job.count as any).mockResolvedValue(1);
    (prisma.job.findMany as any).mockResolvedValue([row("a")]);

    const result = await list({});

    expect(result.structuredContent?.nextOffset).toBeNull();
    expect(result.content[0].text).toMatch(/^1 job matches, showing 1–1/);
  });

  it("filters on text, location, workplace, letter and dates", async () => {
    await list({
      query: "react",
      location: "Netherlands",
      workplaceType: "remote",
      hasCoverLetter: true,
      createdAfter: A,
      createdBefore: B,
      appliedAfter: C,
      appliedBefore: D,
    });

    const where = args().where;
    expect(where.AND).toContainEqual({
      OR: [
        { JobTitle: { label: { contains: "react", mode: "insensitive" } } },
        { Company: { label: { contains: "react", mode: "insensitive" } } },
        { description: { contains: "react", mode: "insensitive" } },
      ],
    });
    expect(where).toMatchObject({
      Location: { label: { contains: "Netherlands", mode: "insensitive" } },
      workplaceType: "REMOTE",
      coverLetterId: { not: null },
      createdAt: { gte: new Date(A), lt: new Date(B) },
      appliedDate: { gte: new Date(C), lt: new Date(D) },
    });
  });

  it("applies false and zero filters", async () => {
    await expect(
      list({ applied: false, hasCoverLetter: false, hasMatchScore: false, minMatchScore: 0 }),
    ).resolves.toBeDefined();

    const where = args().where;
    expect(where.applied).toBe(false);
    expect(where.coverLetterId).toBeNull();
    expect(where.AND).toContainEqual(NO_ANALYZED_SCORE);
    expect(where.AND).toContainEqual(HAS_ANALYZED_SCORE);
    expect(where.AND).toContainEqual({ matchScore: { gte: 0 } });
  });

  it("filters on an analysed score range", async () => {
    await list({ minMatchScore: 80, maxMatchScore: 90 });

    const where = args().where;
    expect(where.AND).toContainEqual(HAS_ANALYZED_SCORE);
    expect(where.AND).toContainEqual({ matchScore: { gte: 80, lte: 90 } });
  });

  it("matches tags by canonical value", async () => {
    await list({ tags: [" React ", "TYPESCRIPT"] });
    expect(args().where.tags).toEqual({
      some: { value: { in: ["react", "typescript"] } },
    });

    vi.clearAllMocks();
    (prisma.job.findMany as any).mockResolvedValue([]);
    (prisma.job.count as any).mockResolvedValue(0);
    await list({ tags: [] });
    expect(args().where).not.toHaveProperty("tags");
  });

  it("keeps userId in every where", async () => {
    const inputs = [
      { query: "react" },
      { location: "Netherlands" },
      { workplaceType: "remote" },
      { tags: ["react"] },
      { applied: false },
      { hasMatchScore: true },
      { minMatchScore: 80 },
      { maxMatchScore: 90 },
      { hasCoverLetter: false },
      { createdBefore: B },
      { appliedAfter: C },
      { appliedBefore: D },
    ];
    for (const input of inputs) {
      (prisma.job.findMany as any).mockClear();
      await list(input);
      expect(args().where.userId).toBe("user-1");
    }
  });

  it("shows an undated applied job as applied", async () => {
    (prisma.job.count as any).mockResolvedValue(3);
    (prisma.job.findMany as any).mockResolvedValue([
      row("undated", { applied: true, appliedDate: null }),
      row("dated", { applied: true, appliedDate: new Date("2026-12-01T09:00:00Z") }),
      row("unapplied"),
    ]);

    const result = await list({});

    const jobs = result.structuredContent?.jobs as any[];
    expect(jobs[0]).toMatchObject({ applied: true, appliedDate: null });
    expect(jobs[1]).toMatchObject({ applied: true, appliedDate: "2026-12-01T09:00:00.000Z" });
    const lines = result.content[0].text.split("\n");
    expect(lines.find((l) => l.startsWith("- undated"))).toContain("| yes |");
    expect(lines.find((l) => l.startsWith("- dated"))).toContain("| yes (2026-12-01) |");
    expect(lines.find((l) => l.startsWith("- unapplied"))).toContain("| no |");
  });

  it("shows each row's tags in the text", async () => {
    (prisma.job.count as any).mockResolvedValue(2);
    (prisma.job.findMany as any).mockResolvedValue([
      row("tagged", { tags: [{ label: "React" }, { label: "TypeScript" }] }),
      row("untagged"),
    ]);

    const text = (await list({})).content[0].text;

    expect(text).toContain("| letter | tags | saved)");
    const lines = text.split("\n");
    expect(lines.find((l) => l.startsWith("- tagged"))).toContain(
      "| no | React, TypeScript | 2026-09-18",
    );
    expect(lines.find((l) => l.startsWith("- untagged"))).toContain("| no | - | 2026-09-18");
  });

  it("hides a pre-rank score in rows", async () => {
    (prisma.job.count as any).mockResolvedValue(1);
    (prisma.job.findMany as any).mockResolvedValue([
      row("a", {
        matchScore: 41,
        matchData: buildPrerankMatchData({ prerankScore: 41, prerankComponents: {} as any }),
      }),
    ]);

    const result = await list({});

    expect((result.structuredContent?.jobs as any[])[0].matchScore).toBeNull();
  });

  it("sorts createdAt ascending and ends on id", async () => {
    await list({ sortBy: "createdAt", sortOrder: "asc" });

    const orderBy = args().orderBy;
    expect(orderBy[0]).toEqual({ createdAt: "asc" });
    expect(orderBy[orderBy.length - 1]).toEqual({ id: "desc" });
  });

  it("sorts by analysed score with blanks last", async () => {
    (prisma.job.count as any).mockResolvedValue(3);

    await list({ sortBy: "matchScore" });

    expect(args().where.AND).toContainEqual(HAS_ANALYZED_SCORE);
    expect(args().orderBy[0]).toEqual({ matchScore: "desc" });
  });

  it("reports an offset past the end", async () => {
    (prisma.job.count as any).mockResolvedValue(3);
    (prisma.job.findMany as any).mockResolvedValue([]);

    const result = await list({ offset: 10 });

    expect(result.structuredContent?.nextOffset).toBeNull();
    expect(result.content[0].text).toBe(
      "3 jobs match; none on this page (offset 10). Call list_jobs with offset 0 to start over.",
    );
  });

  it("short-circuits when rate limited", async () => {
    (checkMcpRateLimit as any).mockReturnValue({ allowed: false, resetIn: 3000 });

    const result = await list({});

    expect(result.content[0].text).toContain("Rate limit exceeded");
    expect(prisma.job.findMany).not.toHaveBeenCalled();
    expect(prisma.job.count).not.toHaveBeenCalled();
  });
});
