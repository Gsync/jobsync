import { handleSaveMatchResult } from "@/lib/mcp/tools/saveMatchResult";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { PrismaClient } from "@/generated/prisma/client";

import { getDefaultResumeRefForUser } from "@/lib/jobs/getDefaultResumeForUser";

vi.mock("@/lib/jobs/getDefaultResumeForUser", () => ({ getDefaultResumeRefForUser: vi.fn() }));

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = {
    job: { update: vi.fn(), findFirst: vi.fn() },
    resume: { findFirst: vi.fn() },
  };
  return { PrismaClient: vi.fn(function () { return mPrismaClient; }) };
});

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const validMatchText =
  "SCORES: match=78 recommendation=good\n\n## Strengths\nSolid backend experience.";

describe("handleSaveMatchResult", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDefaultResumeRefForUser).mockResolvedValue({
      id: "resume-1",
      title: "My Resume",
    });
    (prisma.job.update as any).mockResolvedValue({ id: "job-1" });
    (prisma.job.findFirst as any).mockResolvedValue({
      description: "Short text",
      descriptionCompleteness: "full",
    });
  });

  it("parses a valid matchText and persists clamped score + shaped matchData", async () => {
    const result = await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-1",
      "my-token",
    );

    expect(prisma.job.update).toHaveBeenCalledWith({
      where: { id: "job-1", userId: "user-1" },
      data: {
        matchScore: 78,
        matchData: expect.any(String),
      },
    });

    const call = (prisma.job.update as any).mock.calls[0][0];
    const matchData = JSON.parse(call.data.matchData);
    expect(matchData).toMatchObject({
      matchScore: 78,
      recommendation: "good match",
      resumeId: "resume-1",
      resumeTitle: "My Resume",
      provider: "mcp",
      model: "my-token",
      analyzed: true,
    });
    expect(matchData.body).toContain("Solid backend experience.");
    expect(typeof matchData.matchedAt).toBe("string");

    expect(result.content[0].text).toContain("Match saved for job job-1");
    expect(result.content[0].text).toContain("good match");
    expect(result.content[0].text).toContain("78");
  });

  it("returns a parse-error message when matchText has no SCORES line", async () => {
    const result = await handleSaveMatchResult(
      { jobId: "job-1", matchText: "Just some prose with no scores line at all here." },
      "user-2",
      "my-token",
    );

    expect(result.content[0].text).toContain("Could not parse a SCORES line");
    expect(prisma.job.update).not.toHaveBeenCalled();
  });

  it("answers a missing or foreign job with the generic not-found reply", async () => {
    (prisma.job.update as any).mockRejectedValue({ code: "P2025" });

    const result = await handleSaveMatchResult(
      { jobId: "someone-elses-job", matchText: validMatchText },
      "user-3",
      "my-token",
    );

    expect(result.content[0].text).toBe("No saved job with id someone-elses-job.");
  });

  it("overwrites a prior match (last-write-wins, no pre-check)", async () => {
    await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-4",
      "my-token",
    );
    await handleSaveMatchResult(
      {
        jobId: "job-1",
        matchText: "SCORES: match=40 recommendation=weak\n\nUpdated analysis.",
      },
      "user-4",
      "my-token",
    );

    expect(prisma.job.update).toHaveBeenCalledTimes(2);
    const secondCall = (prisma.job.update as any).mock.calls[1][0];
    expect(secondCall.data.matchScore).toBe(40);
  });

  it("omits resumeId/resumeTitle when no default resume is set (best-effort)", async () => {
    vi.mocked(getDefaultResumeRefForUser).mockResolvedValue(null);

    await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-5",
      "my-token",
    );

    const call = (prisma.job.update as any).mock.calls[0][0];
    const matchData = JSON.parse(call.data.matchData);
    expect(matchData.resumeId).toBeUndefined();
    expect(matchData.resumeTitle).toBeUndefined();
  });

  it("prefers the echoed resumeId for provenance over the current default", async () => {
    (prisma.resume.findFirst as any).mockResolvedValue({
      id: "resume-scored",
      title: "Scored Resume",
    });

    await handleSaveMatchResult(
      { jobId: "job-1", resumeId: "resume-scored", matchText: validMatchText },
      "user-6",
      "my-token",
    );

    expect(prisma.resume.findFirst).toHaveBeenCalledWith({
      where: { id: "resume-scored", profile: { userId: "user-6" } },
      select: { id: true, title: true },
    });
    // Echoed id resolved, so the default lookup is skipped entirely.
    expect(getDefaultResumeRefForUser).not.toHaveBeenCalled();

    const call = (prisma.job.update as any).mock.calls[0][0];
    const matchData = JSON.parse(call.data.matchData);
    expect(matchData.resumeId).toBe("resume-scored");
    expect(matchData.resumeTitle).toBe("Scored Resume");
  });

  it("falls back to the current default when an echoed resumeId no longer resolves", async () => {
    // Echoed id doesn't resolve; default lookup then succeeds.
    (prisma.resume.findFirst as any).mockResolvedValueOnce(null);

    await handleSaveMatchResult(
      { jobId: "job-1", resumeId: "stale-resume", matchText: validMatchText },
      "user-7",
      "my-token",
    );

    expect(getDefaultResumeRefForUser).toHaveBeenCalledWith("user-7");
    const call = (prisma.job.update as any).mock.calls[0][0];
    const matchData = JSON.parse(call.data.matchData);
    expect(matchData.resumeId).toBe("resume-1");
  });

  it("returns a rate-limit message and never persists when the limit is exceeded", async () => {
    (checkMcpRateLimit as any).mockReturnValueOnce({
      allowed: false,
      resetIn: 60000,
    });

    const result = await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-8",
      "my-token",
    );

    expect(result.content[0].text).toContain("Rate limit exceeded");
    expect(prisma.job.update).not.toHaveBeenCalled();
  });

  it("clamps an out-of-range score into 0-100", async () => {
    await handleSaveMatchResult(
      {
        jobId: "job-1",
        matchText: "SCORES: match=150 recommendation=strong\n\nOverqualified.",
      },
      "user-9",
      "my-token",
    );

    const call = (prisma.job.update as any).mock.calls[0][0];
    expect(call.data.matchScore).toBe(100);
    const matchData = JSON.parse(call.data.matchData);
    expect(matchData.matchScore).toBe(100);
    expect(matchData.recommendation).toBe("strong match");
  });

  it("surfaces a generic error message on a non-P2025 DB failure", async () => {
    (prisma.job.update as any).mockRejectedValue({ message: "connection reset" });

    const result = await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-10",
      "my-token",
    );

    expect(result.content[0].text).toContain("Error: connection reset");
  });

  it("stamps the job's descriptionCompleteness onto matchData", async () => {
    (prisma.job.findFirst as any).mockResolvedValue({
      description: "Short text",
      descriptionCompleteness: "partial",
    });

    await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-1",
      "my-token",
    );

    const data = (prisma.job.update as any).mock.calls[0][0].data;
    expect(JSON.parse(data.matchData).descriptionCompleteness).toBe("partial");
  });

  it("scopes the completeness lookup to the caller's jobs", async () => {
    await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-1",
      "my-token",
    );

    expect(prisma.job.findFirst).toHaveBeenCalledWith({
      where: { id: "job-1", userId: "user-1" },
      select: { description: true, descriptionCompleteness: true },
    });
  });

  it("saves a match on a job added in the web app", async () => {
    (prisma.job.findFirst as any).mockResolvedValue({
      description: "word ".repeat(150),
      descriptionCompleteness: null,
    });

    const result = await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-1",
      "my-token",
    );

    const call = (prisma.job.update as any).mock.calls[0][0];
    expect(call.where).toEqual({ id: "job-1", userId: "user-1" });
    expect(result.content[0].text).toMatch(/^Match saved for job job-1/);
    expect(JSON.parse(call.data.matchData).descriptionCompleteness).toBe("full");
  });

  it("marks an unrated partial posting provisional using only visible text", async () => {
    (prisma.job.findFirst as any).mockResolvedValue({
      description: `<p title="${"hidden ".repeat(150)}">${"word ".repeat(40)}</p>`,
      descriptionCompleteness: null,
    });

    await handleSaveMatchResult(
      { jobId: "job-1", matchText: validMatchText },
      "user-1",
      "my-token",
    );

    const data = (prisma.job.update as any).mock.calls[0][0].data;
    expect(JSON.parse(data.matchData).descriptionCompleteness).toBe("partial");
  });
});
