import db from "@/lib/db";
import { changeJobStatus } from "@/lib/jobs/timeline";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { handleSetJobStatus, McpSetJobStatusSchema } from "@/lib/mcp/tools/setJobStatus";

vi.mock("@/lib/db", () => ({
  default: { jobStatus: { findUnique: vi.fn(), findMany: vi.fn() } },
}));

vi.mock("@/lib/jobs/timeline", () => {
  class JobNotFoundError extends Error {}
  return { changeJobStatus: vi.fn(), JobNotFoundError };
});

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const mockDb = db as unknown as {
  jobStatus: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
};
const mockChange = changeJobStatus as unknown as ReturnType<typeof vi.fn>;

describe("handleSetJobStatus", () => {
  beforeEach(() => vi.clearAllMocks());

  it("changes the status through the timeline for the token's user", async () => {
    mockDb.jobStatus.findUnique.mockResolvedValue({ id: "st-int", value: "interview" });
    mockChange.mockResolvedValue({ appliedDate: new Date("2026-12-01T10:00:00Z") });

    const input = McpSetJobStatusSchema.parse({ jobId: "j1", status: "Interview" });
    const res = await handleSetJobStatus(input, "u1");

    expect(mockDb.jobStatus.findUnique).toHaveBeenCalledWith({ where: { value: "interview" } });
    expect(mockChange).toHaveBeenCalledWith({ jobId: "j1", userId: "u1", statusId: "st-int" });
    expect(res.structuredContent).toEqual({
      updated: true,
      jobId: "j1",
      status: "interview",
      appliedDate: "2026-12-01T10:00:00.000Z",
    });
  });

  it("rejects an unknown status without touching the job", async () => {
    mockDb.jobStatus.findUnique.mockResolvedValue(null);
    mockDb.jobStatus.findMany.mockResolvedValue([{ value: "applied" }, { value: "rejected" }]);

    const res = await handleSetJobStatus({ jobId: "j1", status: "hired" }, "u1");

    expect(mockChange).not.toHaveBeenCalled();
    expect(res.content[0].text).toContain('Invalid status "hired"');
  });

  it("reports a job the user doesn't own as not updated", async () => {
    const { JobNotFoundError } = await import("@/lib/jobs/timeline");
    mockDb.jobStatus.findUnique.mockResolvedValue({ id: "st-rej", value: "rejected" });
    mockChange.mockRejectedValue(new JobNotFoundError());

    const res = await handleSetJobStatus({ jobId: "other", status: "rejected" }, "u1");

    expect(res.structuredContent).toEqual({ updated: false, jobId: "other" });
  });

  it("stops at the rate limit", async () => {
    (checkMcpRateLimit as ReturnType<typeof vi.fn>).mockReturnValueOnce({ allowed: false, resetIn: 30000 });

    const res = await handleSetJobStatus({ jobId: "j1", status: "applied" }, "u1");

    expect(mockDb.jobStatus.findUnique).not.toHaveBeenCalled();
    expect(res.content[0].text).toContain("Rate limit exceeded");
  });
});
