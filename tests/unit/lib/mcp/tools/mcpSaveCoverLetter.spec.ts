import { handleSaveCoverLetter } from "@/lib/mcp/tools/saveCoverLetter";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { McpSaveCoverLetterSchema } from "@/models/mcp.schema";
import { PrismaClient } from "@/generated/prisma/client";

const prisma = new PrismaClient({} as never);

const tx = {
  coverLetter: { create: vi.fn() },
  job: { update: vi.fn() },
};

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = {
    job: { findUnique: vi.fn(), update: vi.fn() },
    profile: { findFirst: vi.fn() },
    coverLetter: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  return { PrismaClient: vi.fn(function () { return mPrismaClient; }) };
});

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const LETTER = "Dear team, I would like to apply.";

function jobRow(over: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    userId: "user-1",
    createdVia: "claude",
    coverLetterId: null,
    JobTitle: { label: "Senior Engineer" },
    Company: { label: "Acme" },
    CoverLetter: null,
    ...over,
  };
}

const save = (coverLetterText = LETTER) =>
  handleSaveCoverLetter({ jobId: "job-1", coverLetterText }, "user-1");

const prose = (result: Awaited<ReturnType<typeof save>>) =>
  result.content[0].text;

describe("handleSaveCoverLetter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (checkMcpRateLimit as any).mockReturnValue({ allowed: true, resetIn: 0 });
    (prisma.job.findUnique as any).mockResolvedValue(jobRow());
    (prisma.profile.findFirst as any).mockResolvedValue({ id: "profile-1" });
    (prisma.coverLetter.findMany as any).mockResolvedValue([]);
    (prisma.$transaction as any).mockImplementation(
      (cb: (t: typeof tx) => unknown) => cb(tx),
    );
    tx.coverLetter.create.mockImplementation(({ data }: any) =>
      Promise.resolve({ id: "cl-new", title: data.title }),
    );
    tx.job.update.mockResolvedValue({});
  });

  it("scopes the job lookup to the user", async () => {
    await save();

    expect(prisma.job.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job-1", userId: "user-1" } }),
    );
    expect(tx.job.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job-1", userId: "user-1" } }),
    );
  });

  it("scopes the profile and existing letter lookups to the user", async () => {
    await save();

    expect(prisma.profile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } }),
    );
    expect(prisma.coverLetter.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { profile: { userId: "user-1" } } }),
    );
  });

  it("answers a missing and a foreign id the same way", async () => {
    (prisma.job.findUnique as any).mockResolvedValue(null);

    const result = await save();

    expect(prose(result)).toBe("No saved job with id job-1.");
    expect(tx.coverLetter.create).not.toHaveBeenCalled();
  });

  it("saves to a job added in the web app", async () => {
    (prisma.job.findUnique as any).mockResolvedValue(
      jobRow({ createdVia: null }),
    );

    const result = await save();

    expect(result.structuredContent).toMatchObject({
      jobId: "job-1",
      coverLetterId: "cl-new",
    });
    expect(tx.coverLetter.create).toHaveBeenCalledTimes(1);
  });

  it("refuses text that is too short once trimmed", async () => {
    const padded = `${" ".repeat(12)}hi`;
    expect(
      McpSaveCoverLetterSchema.safeParse({
        jobId: "job-1",
        coverLetterText: padded,
      }).success,
    ).toBe(true);

    const result = await save(padded);

    expect(prose(result)).toBe(
      "Cover letter is too short to save: send at least 10 characters of text.",
    );
    expect(tx.coverLetter.create).not.toHaveBeenCalled();
    expect(prisma.coverLetter.create).not.toHaveBeenCalled();
  });

  it("de-duplicates the title", async () => {
    (prisma.coverLetter.findMany as any).mockResolvedValue([
      { title: "Senior Engineer - Acme" },
    ]);

    const result = await save();

    expect(result.structuredContent?.title).toBe("Senior Engineer - Acme (2)");
  });

  it("creates and links in one transaction", async () => {
    await save();

    expect(tx.coverLetter.create).toHaveBeenCalledTimes(1);
    expect(tx.job.update).toHaveBeenCalledTimes(1);
    expect(tx.job.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { coverLetterId: "cl-new" } }),
    );
    expect(prisma.coverLetter.create).not.toHaveBeenCalled();
    expect(prisma.job.update).not.toHaveBeenCalled();
  });

  it("keeps the replaced letter and reports it", async () => {
    (prisma.job.findUnique as any).mockResolvedValue(
      jobRow({
        coverLetterId: "cl-old",
        CoverLetter: { id: "cl-old", title: "Old - Acme" },
      }),
    );

    const result = await save();

    expect(result.structuredContent?.previousCoverLetterId).toBe("cl-old");
    expect(prisma.coverLetter.delete).not.toHaveBeenCalled();
    expect(prisma.coverLetter.update).not.toHaveBeenCalled();
    expect(prose(result)).toContain('"Old - Acme"');
    expect(prose(result)).toContain("still in Documents");
  });

  it("omits previousCoverLetterId when nothing was linked", async () => {
    const result = await save();

    expect(result.structuredContent).not.toHaveProperty("previousCoverLetterId");
  });

  it("escapes raw HTML in the letter", async () => {
    await save(`${LETTER}\n\n<script>alert(1)</script>`);

    const { content } = tx.coverLetter.create.mock.calls[0][0].data;
    expect(content).not.toContain("<script>");
  });

  it("short-circuits when rate limited", async () => {
    (checkMcpRateLimit as any).mockReturnValue({
      allowed: false,
      resetIn: 5000,
    });

    const result = await save();

    expect(prose(result)).toContain("Rate limit exceeded");
    expect(prisma.job.findUnique).not.toHaveBeenCalled();
  });

  it("caps coverLetterText at 20,000 characters", () => {
    const parse = (length: number) =>
      McpSaveCoverLetterSchema.safeParse({
        jobId: "job-1",
        coverLetterText: "a".repeat(length),
      }).success;

    expect(parse(20_001)).toBe(false);
    expect(parse(20_000)).toBe(true);
  });
});
