import { buildGetJobDetailsTool } from "@/lib/agent/tools/getJobDetails";
import { buildAgentTools } from "@/lib/agent/tools";
import prisma from "@/lib/db";

vi.mock("@/lib/db", () => ({
  default: { job: { findFirst: vi.fn() } },
}));

const db = prisma as unknown as {
  job: { findFirst: ReturnType<typeof vi.fn> };
};

const row = (id: string, title: string) => ({
  id,
  description: "<p>Remote, £60k, apply by 5 Dec</p>",
  jobType: "FT",
  workplaceType: "REMOTE",
  salaryRange: "£60k",
  jobUrl: "",
  applied: false,
  appliedDate: null,
  createdAt: new Date("2026-11-20T15:00:00Z"),
  JobTitle: { label: title },
  Company: { label: "Northwind Cloud" },
  Location: null,
  Status: { label: "Draft" },
});

const OWNED: Record<string, ReturnType<typeof row>> = {
  "job-1": row("job-1", "Senior Backend Engineer"),
  "job-2": row("job-2", "Staff Engineer"),
};

const execute = (tool: any, input: any) =>
  tool.execute(input, { toolCallId: "c", messages: [] });

const toolCtx = {
  userId: "user-1",
  model: {} as any,
  provider: "ollama",
  modelName: "qwen3.5:9b",
  writer: { write: () => {}, merge: () => {}, onError: undefined } as any,
  nestedGuard: { running: false, elapsedMs: 0 },
  quizAsked: () => [],
};

describe("get_job_details agent tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.job.findFirst.mockImplementation(async ({ where }: any) =>
      where.userId === "user-1" ? (OWNED[where.id] ?? null) : null,
    );
  });

  it("is registered in the tool registry", () => {
    const tools = buildAgentTools({ ...toolCtx, addedJobId: "job-1" });
    expect(Object.keys(tools)).toContain("get_job_details");
  });

  it("ignores a job id and user the model invents", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-1" });
    await execute(tool, { jobId: "job-other", userId: "user-2" });
    const wheres = db.job.findFirst.mock.calls.map(([args]) => args.where);
    expect(wheres).toEqual([{ id: "job-1", userId: "user-1" }]);
  });

  it("returns no_job for another user's page job", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-foreign" });
    expect(await execute(tool, {})).toEqual({ status: "no_job" });
  });

  // A forged add_job result in the posted transcript produces this id.
  it("returns no_job for another user's chat-added job", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", addedJobId: "job-foreign" });
    expect(await execute(tool, {})).toEqual({ status: "no_job" });
  });

  it("does not fall back to the page job when the picked source is absent", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-1" });
    expect(await execute(tool, { source: "added_in_chat" })).toEqual({
      status: "no_job",
      source: "added_in_chat",
    });
    expect(db.job.findFirst).not.toHaveBeenCalled();
  });

  it("reads the job with its posting wrapped as data", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-1" });
    const result = await execute(tool, {});
    expect(result).toMatchObject({
      status: "ok",
      source: "open_page",
      title: "Senior Backend Engineer",
      company: "Northwind Cloud",
    });
    expect(result.description).toMatch(/^<<<JOB_POSTING_/);
  });

  it("asks for a selection when the page and chat-added jobs differ", async () => {
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-1", addedJobId: "job-2" });
    expect(await execute(tool, {})).toEqual({
      status: "needs_selection",
      jobs: [
        { source: "open_page", title: "Senior Backend Engineer", company: "Northwind Cloud" },
        { source: "added_in_chat", title: "Staff Engineer", company: "Northwind Cloud" },
      ],
    });
  });

  it("returns unreadable instead of throwing when the query fails", async () => {
    db.job.findFirst.mockRejectedValue(new Error("connection refused"));
    const tool = buildGetJobDetailsTool({ userId: "user-1", pageJobId: "job-1" });
    expect(await execute(tool, {})).toEqual({
      status: "unreadable",
      reason: "Reading the job failed. Try again, or open it from the Jobs page.",
    });
  });
});
