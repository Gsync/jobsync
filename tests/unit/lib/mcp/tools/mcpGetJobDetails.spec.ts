import { handleGetJobDetails } from "@/lib/mcp/tools/getJobDetails";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { PrismaClient } from "@/generated/prisma/client";
import {
  buildLlmMatchData,
  buildPrerankMatchData,
} from "@/lib/ai/jobMatch/matchResult";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = { job: { findFirst: vi.fn() } };
  return { PrismaClient: vi.fn(function () { return mPrismaClient; }) };
});

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const FULL_DESCRIPTION = `<p>${"word ".repeat(200).trim()}</p>`;

function fullRow(over: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    jobUrl: "https://example.com/job",
    description: FULL_DESCRIPTION,
    jobType: "FT",
    workplaceType: null,
    createdAt: new Date("2026-11-01T10:00:00Z"),
    applied: false,
    appliedDate: null,
    salaryRange: null,
    matchScore: null,
    matchData: null,
    createdVia: "claude",
    descriptionCompleteness: "full",
    Status: { value: "draft" },
    JobTitle: { label: "Senior UI Engineer" },
    Company: { label: "Atolio" },
    Location: null,
    JobSource: null,
    tags: [],
    CoverLetter: null,
    ...over,
  };
}

const get = () => handleGetJobDetails({ jobId: "job-1" }, "user-1");

const found = (over: Record<string, unknown> = {}) =>
  (prisma.job.findFirst as any).mockResolvedValue(fullRow(over));

const details = async () => (await get()).structuredContent as any;
const prose = async () => (await get()).content[0].text;

describe("handleGetJobDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (checkMcpRateLimit as any).mockReturnValue({ allowed: true, resetIn: 0 });
    found();
  });

  it("scopes the lookup to the user", async () => {
    await get();
    expect((prisma.job.findFirst as any).mock.calls[0][0].where).toEqual({
      id: "job-1",
      userId: "user-1",
    });
  });

  it("answers a missing and a foreign id the same way", async () => {
    (prisma.job.findFirst as any).mockResolvedValue(null);
    const result = await get();
    expect(result.content[0].text).toBe("No saved job with id job-1.");
    expect(result.structuredContent).toBeUndefined();
  });

  it("reads a job added in the web app", async () => {
    found({ createdVia: null });
    const d = await details();
    expect(d.id).toBe("job-1");
    expect(d.title).toBe("Senior UI Engineer");
    expect(d).not.toHaveProperty("createdVia");
  });

  it("cleans the description without cutting it", async () => {
    const long = "a".repeat(30_000);
    found({ description: `<p>${long}</p>` });
    const result = await get();
    expect((result.structuredContent as any).description).toBe(long);
    expect(result.content[0].text).toContain("Posting description (third-party text");
  });

  it("leaves out an N/A description", async () => {
    found({ description: "N/A", descriptionCompleteness: null });
    const result = await get();
    const d = result.structuredContent as any;
    expect(d).not.toHaveProperty("description");
    expect(d.descriptionCompleteness).toBe("title-only");
    expect(result.content[0].text).toContain("No description saved.");
  });

  it("rates an unrated description and warns it is too thin", async () => {
    found({
      description: "<p>one two three four five</p>",
      descriptionCompleteness: null,
    });
    const result = await get();
    expect((result.structuredContent as any).descriptionCompleteness).toBe("title-only");
    expect(result.content[0].text).toContain("too thin to score");
    expect(result.content[0].text).toContain("don't call save_match_result");
  });

  it("marks a partial description provisional", async () => {
    found({ descriptionCompleteness: "partial" });
    const text = await prose();
    expect(text).toContain("provisional");
    expect(text).not.toContain("too thin");
  });

  it("keeps the stored rating", async () => {
    found({ description: "<p>short</p>", descriptionCompleteness: "full" });
    const result = await get();
    expect((result.structuredContent as any).descriptionCompleteness).toBe("full");
    expect(result.content[0].text).not.toContain("too thin");
    expect(result.content[0].text).not.toContain("provisional");
  });

  it("omits match for a pre-rank-only job", async () => {
    found({
      matchScore: 41,
      matchData: buildPrerankMatchData({ prerankScore: 41, prerankComponents: {} as any }),
    });
    expect(await details()).not.toHaveProperty("match");
  });

  it.each([
    [undefined, "Legacy analysis"],
    ["   ", "Legacy analysis"],
    ["## Modern analysis", "## Modern analysis"],
  ])("returns the saved analysis in both formats for body %j", async (body, expected) => {
    found({
      matchScore: 82,
      matchData: JSON.stringify({ body, summary: "Legacy analysis" }),
    });
    const result = await get();
    expect((result.structuredContent as any).match.body).toBe(expected);
    expect(result.content[0].text).toContain(expected);
  });

  it("returns the score alone when matchData is null", async () => {
    found({ matchScore: 82, matchData: null });
    expect((await details()).match).toEqual({ matchScore: 82 });
  });

  it("returns the saved analysis", async () => {
    found({
      matchScore: 82,
      matchData: buildLlmMatchData({
        scores: { matchScore: 75, recommendation: "good match" },
        body: "## Fit",
        resume: { id: "r1", title: "Main" },
        matchedAt: new Date("2026-12-01T00:00:00Z"),
      }),
    });
    expect((await details()).match).toEqual({
      matchScore: 82,
      recommendation: "good match",
      body: "## Fit",
      resumeTitle: "Main",
      matchedAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("includes the cover letter only when linked", async () => {
    expect(await details()).not.toHaveProperty("coverLetter");

    found({ CoverLetter: { id: "cl-1", title: "Eng - Acme", content: "<p>Dear team</p>" } });
    expect((await details()).coverLetter).toEqual({
      id: "cl-1",
      title: "Eng - Acme",
      content: "Dear team",
    });
  });

  it("keeps a linked letter's paragraph and line breaks", async () => {
    found({
      CoverLetter: {
        id: "cl-1",
        title: "Eng - Acme",
        content: "<p>Dear <strong>team</strong>,</p>\n<p>I led R&amp;D.<br>\nThanks</p>\n",
      },
    });
    expect((await details()).coverLetter.content).toBe(
      "Dear team,\n\nI led R&D.\nThanks",
    );
    expect(await prose()).toContain("Dear team,\n\nI led R&D.\nThanks");
  });

  it("keeps an empty linked letter's id and title", async () => {
    found({ CoverLetter: { id: "cl-1", title: "Eng - Acme", content: "<p></p>" } });
    expect((await details()).coverLetter).toEqual({ id: "cl-1", title: "Eng - Acme" });
  });

  it("shows workplace and job type as labels", async () => {
    found({ workplaceType: "REMOTE", jobType: "FT" });
    const d = await details();
    expect(d.workplaceType).toBe("Remote");
    expect(d.jobType).toBe("Full-time");
  });

  it("short-circuits when rate limited", async () => {
    (checkMcpRateLimit as any).mockReturnValue({ allowed: false, resetIn: 5000 });
    const result = await get();
    expect(result.content[0].text).toContain("Rate limit exceeded");
    expect(prisma.job.findFirst).not.toHaveBeenCalled();
  });
});
