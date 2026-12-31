import { resolveQuizJob } from "@/lib/agent/steps/quizJob";
import { APP_CONSTANTS } from "@/lib/constants";
import prisma from "@/lib/db";

vi.mock("@/lib/db", () => ({ default: { job: { findFirst: vi.fn() } } }));

const findFirst = prisma.job.findFirst as unknown as ReturnType<typeof vi.fn>;

const POSTING = "Build and run TypeScript services on Postgres. ".repeat(10).trim();
const JOBS: Record<string, { userId: string; description: string; title?: string; company?: string }> = {
  page: { userId: "user-1", description: `<p>${POSTING}</p>` },
  added: { userId: "user-1", description: POSTING },
  button: { userId: "user-1", description: POSTING },
  foreign: { userId: "user-2", description: POSTING },
};

const queriedIds = () => findFirst.mock.calls.map(([args]) => args.where.id);
const jobIdOf = (result: Awaited<ReturnType<typeof resolveQuizJob>>) =>
  result.status === "ok" ? result.job.id : undefined;

describe("resolveQuizJob", () => {
  beforeEach(() => {
    findFirst.mockImplementation(async ({ where }: { where: { id: string; userId: string } }) => {
      const job = JOBS[where.id];
      if (!job || job.userId !== where.userId) return null;
      return {
        id: where.id,
        description: job.description,
        JobTitle: { label: job.title ?? "Engineer" },
        Company: { label: job.company ?? "Acme" },
      };
    });
  });

  it("queries only the button's job, even with another job's page open", async () => {
    const result = await resolveQuizJob("user-1", {
      request: { jobId: "button" }, pageJobId: "page", addedJobId: "added",
    });
    expect(jobIdOf(result)).toBe("button");
    expect(queriedIds()).toEqual(["button"]);
  });

  it.each([["empty", ""], ["deleted", "gone"], ["another user's", "foreign"]])(
    "never falls back when the button's job is %s", async (_label, jobId) => {
      const result = await resolveQuizJob("user-1", { request: { jobId }, pageJobId: "page", addedJobId: "added" });
      expect(result).toEqual({ status: "job_not_found" });
      expect(queriedIds()).not.toContain("page");
      expect(queriedIds()).not.toContain("added");
    },
  );

  it("uses the open page before the added job", async () => {
    const result = await resolveQuizJob("user-1", { request: {}, pageJobId: "page", addedJobId: "added" });
    expect(jobIdOf(result)).toBe("page");
    expect(queriedIds()).toEqual(["page"]);
  });

  it("does not switch to the added job when the open page's job can't be used", async () => {
    const result = await resolveQuizJob("user-1", { pageJobId: "foreign", addedJobId: "added" });
    expect(result).toEqual({ status: "job_not_found" });
    expect(queriedIds()).toEqual(["foreign"]);
  });

  it("uses the added job when no job page is open", async () => {
    expect(jobIdOf(await resolveQuizJob("user-1", { addedJobId: "added" }))).toBe("added");
  });

  it("returns no_job without a query when there is neither", async () => {
    expect(await resolveQuizJob("user-1", {})).toEqual({ status: "no_job" });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["button", { request: { jobId: "button" } }],
    ["page", { pageJobId: "page" }],
    ["added", { addedJobId: "added" }],
  ])("scopes the %s lookup to the session user", async (id, targets) => {
    await resolveQuizJob("user-1", targets);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id, userId: "user-1" } }));
  });

  it("returns the description as plain text", async () => {
    expect(await resolveQuizJob("user-1", { pageJobId: "page" })).toMatchObject({ status: "ok", description: POSTING });
  });

  it.each([
    ["empty", "<p></p>"], ["N/A", "N/A"], ["N/A in a paragraph", "<p>n/a</p>"],
    ["39 words", "word ".repeat(39)],
  ])("refuses a description that is %s, however long the title and company are", async (_label, description) => {
    const title = "Senior Engineer ".repeat(30).trim();
    findFirst.mockResolvedValue({
      id: "job-1", description, JobTitle: { label: title }, Company: { label: "Acme Holdings ".repeat(30) },
    });
    expect(await resolveQuizJob("user-1", { pageJobId: "job-1" })).toEqual({
      status: "no_description", jobId: "job-1", jobTitle: title,
    });
  });

  it.each([[0, "ok"], [1, "description_too_long"]])("at %i characters over the limit returns %s", async (over, status) => {
    const description = "word ".repeat(APP_CONSTANTS.QUIZ_DESCRIPTION_MAX_CHARS)
      .slice(0, APP_CONSTANTS.QUIZ_DESCRIPTION_MAX_CHARS - 1 + over) + "x";
    findFirst.mockResolvedValue({
      id: "job-1", description, JobTitle: { label: "Engineer" }, Company: { label: "Acme" },
    });
    expect((await resolveQuizJob("user-1", { pageJobId: "job-1" })).status).toBe(status);
  });
});
