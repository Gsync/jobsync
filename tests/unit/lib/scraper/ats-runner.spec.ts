import { PrismaClient } from "@/generated/prisma/client";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const m = {
    automationRun: {
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      updateManyAndReturn: vi.fn(),
    },
    automation: { findUnique: vi.fn(), update: vi.fn() },
    resume: { findUnique: vi.fn() },
    userSettings: { findUnique: vi.fn() },
    job: { findMany: vi.fn(), create: vi.fn() },
    jobTitle: { findUnique: vi.fn(), create: vi.fn() },
    location: { findUnique: vi.fn(), create: vi.fn() },
    company: { findUnique: vi.fn(), create: vi.fn() },
    jobSource: { findUnique: vi.fn(), create: vi.fn() },
    jobStatus: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    jobStage: { create: vi.fn() },
    jobStageType: {
      findUnique: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
    },
  };
  return {
    PrismaClient: vi.fn(function () {
      return m;
    }),
  };
});

vi.mock("@/lib/scraper/greenhouse", () => ({
  searchGreenhouseJobs: vi.fn(),
}));

vi.mock("@/lib/scraper/lever", () => ({
  searchLeverJobs: vi.fn(),
}));

vi.mock("@/lib/api-key-resolver", () => ({
  resolveApiKey: vi.fn().mockResolvedValue("http://127.0.0.1:11434"),
}));

vi.mock("@/lib/ai/provider-registry.server", () => ({
  PROVIDER_VERIFIERS: { ollama: vi.fn().mockResolvedValue({ success: true }) },
}));

vi.mock("ai", () => ({ generateText: vi.fn() }));

vi.mock("@/lib/notifications/record", () => ({
  recordRunNotifications: vi.fn(),
}));

vi.mock("@/lib/jobs/companyBlock", () => ({ findBlockedBoards: vi.fn() }));
vi.mock("@/lib/scraper/utils", { spy: true });
vi.mock("@/lib/scraper/ats/pipeline", { spy: true });

vi.mock("@/lib/ai", async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, getModel: vi.fn().mockResolvedValue({}) };
});

vi.mock("@/lib/telemetry/config", async (original) => ({
  ...await original<typeof import("@/lib/telemetry/config")>(), METRICS_ENABLED: true,
}));
import { resetMetricsForTests } from "@/lib/telemetry/metrics";
import { reapStaleRuns } from "@/lib/scheduler";
import { runAutomation, AutomationAlreadyRunningError } from "@/lib/scraper/runner";
import { searchGreenhouseJobs } from "@/lib/scraper/greenhouse";
import { searchLeverJobs } from "@/lib/scraper/lever";
import { generateText } from "ai";
import { recordRunNotifications } from "@/lib/notifications/record";
import { findBlockedBoards } from "@/lib/jobs/companyBlock";
import { automationLogger } from "@/lib/automation-logger";
import { dedupeJobs } from "@/lib/scraper/utils";
import { runAtsPipeline } from "@/lib/scraper/ats/pipeline";
import type { Automation } from "@/models/automation.model";

function makeJob(title: string, description = "", extra = {}) {
  return {
    title,
    company: "Acme",
    location: "Remote",
    description,
    url: `https://jobs.lever.co/acme/${Math.random()}`,
    postedDate: "2026-06-01T00:00:00Z",
    ...extra,
  };
}

const leverAutomation: Automation = {
  id: "auto-lever",
  userId: "user1",
  name: "Lever",
  jobBoard: "lever",
  keywords: "",
  location: "",
  sourceConfig: JSON.stringify({
    lever: {
      companies: [{ name: "Acme", token: "acme", host: "eu" }],
      targetTitles: ["Frontend Engineer"],
      keywords: [],
      locations: [],
      strictLocation: false,
    },
  }),
  resumeId: "resume1",
  matchThreshold: 80,
  scheduleHour: 8,
  nextRunAt: null,
  lastRunAt: null,
  status: "active",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("runAutomation (lever)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMetricsForTests();
    vi.mocked(findBlockedBoards).mockResolvedValue({ boards: new Map(), byName: new Map() });

    (prisma.automationRun.create as any).mockResolvedValue({ id: "run1" });
    (prisma.automationRun.update as any).mockResolvedValue({
      id: "run1",
      automationId: "auto-lever",
    });
    (prisma.automation.findUnique as any).mockResolvedValue({ scheduleHour: 8 });
    (prisma.automation.update as any).mockResolvedValue({});
    (prisma.userSettings.findUnique as any).mockResolvedValue(null);
    (prisma.resume.findUnique as any).mockResolvedValue({
      id: "resume1",
      title: "My Resume",
      ContactInfo: null,
      ResumeSections: [],
    });
    (prisma.job.findMany as any).mockResolvedValue([]);
    (prisma.job.create as any).mockResolvedValue({});
    (prisma.jobTitle.findUnique as any).mockResolvedValue({ id: "jt" });
    (prisma.location.findUnique as any).mockResolvedValue({ id: "loc" });
    (prisma.company.findUnique as any).mockResolvedValue({ id: "co" });
    (prisma.jobSource.findUnique as any).mockResolvedValue({ id: "src" });
    (prisma.jobStatus.findFirst as any).mockResolvedValue({ id: "st" });
    // Every saved job now gets its first current stage, which resolves the
    // status-named stage type through the same Prisma mock.
    (prisma.jobStatus.findUnique as any).mockResolvedValue({
      id: "st",
      label: "New",
    });
    (prisma.jobStageType.findUnique as any).mockResolvedValue({
      id: "stage-type-new",
      label: "New",
    });
    (prisma.jobStage.create as any).mockResolvedValue({ id: "stage-1" });

    (generateText as any).mockResolvedValue({
      text: "SCORES: match=90 recommendation=strong match\n\n## Summary\nGreat fit",
    });
  });

  it("counts a slow run once with its final persisted result", async () => {
    vi.mocked(prisma.automationRun.updateManyAndReturn).mockResolvedValueOnce([{ id: "run1" }] as never);
    vi.mocked(searchLeverJobs).mockImplementationOnce(async () => {
      expect(await reapStaleRuns()).toBe(1);
      return { jobs: [], errors: [] };
    });
    expect((await runAutomation(leverAutomation)).status).toBe("completed");
    expect(prisma.automationRun.update).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "run1" }, data: expect.objectContaining({ status: "completed" }),
    }));
    expect(globalThis.jobsyncMetrics?.runs.get("completed")).toBe(1);
    expect(globalThis.jobsyncMetrics?.runs.get("failed")).toBe(0);
  });

  it("counts only completion when the stale update response arrives late", async () => {
    let release!: () => void;
    let cleanup!: Promise<number>;
    vi.mocked(prisma.automationRun.updateManyAndReturn).mockImplementationOnce(() =>
      new Promise(resolve => { release = () => resolve([{ id: "run1" }]); }) as never,
    );
    vi.mocked(searchLeverJobs).mockImplementationOnce(async () => {
      cleanup = reapStaleRuns();
      return { jobs: [], errors: [] };
    });

    expect((await runAutomation(leverAutomation)).status).toBe("completed");
    release();
    expect(await cleanup).toBe(1);
    expect(globalThis.jobsyncMetrics?.runs.get("completed")).toBe(1);
    expect(globalThis.jobsyncMetrics?.runs.get("failed")).toBe(0);
  });

  it("counts the last persisted result when the schedule write fails", async () => {
    vi.mocked(prisma.resume.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.automation.update).mockRejectedValue(Error("schedule write failed"));
    await expect(runAutomation(leverAutomation)).rejects.toThrow("schedule write failed");
    expect(globalThis.jobsyncMetrics?.runs.get("failed")).toBe(1);
  });

  it("counts nothing for a refused claim", async () => {
    vi.mocked(prisma.automationRun.create).mockRejectedValueOnce({ code: "P2002" });
    await expect(runAutomation(leverAutomation)).rejects.toBeInstanceOf(AutomationAlreadyRunningError);
    expect(globalThis.jobsyncMetrics).toBeUndefined();
  });

  it("releases its live id if finalization throws", async () => {
    vi.mocked(prisma.resume.findUnique).mockRejectedValueOnce(Error("load failed"));
    vi.mocked(prisma.automationRun.update).mockRejectedValueOnce(Error("write failed"));
    await expect(runAutomation(leverAutomation)).rejects.toThrow("write failed");
    expect(globalThis.jobsyncMetrics?.live.size).toBe(0);
  });

  it("dispatches to the Lever provider (reads the lever config key), not Greenhouse", async () => {
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "React")],
      errors: [],
    });

    const result = await runAutomation(leverAutomation);

    expect(result.status).toBe("completed");
    expect((searchLeverJobs as any).mock.calls.length).toBe(1);
    expect((searchGreenhouseJobs as any).mock.calls.length).toBe(0);
    // The lever config's companies (with host) are passed through.
    expect((searchLeverJobs as any).mock.calls[0][0]).toEqual([
      { name: "Acme", token: "acme", host: "eu" },
    ]);
    expect(result.jobsSaved).toBe(1);
  });

  it("does not save an analyzed job scoring below the match threshold", async () => {
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "React")],
      errors: [],
    });
    (generateText as any).mockResolvedValue({
      text: "SCORES: match=40 recommendation=weak match\n\n## Summary\nThin fit",
    });

    const result = await runAutomation(leverAutomation);

    expect(result.status).toBe("completed");
    expect(result.jobsProcessed).toBe(1); // analyzed
    expect(result.jobsMatched).toBe(0);
    expect(result.jobsSaved).toBe(0);
    expect((prisma.job.create as any).mock.calls.length).toBe(0);
  });

  it("persists Lever's workplaceType through to the job record", async () => {
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "React", { workplaceType: "HYBRID" })],
      errors: [],
    });

    await runAutomation(leverAutomation);

    const createArg = (prisma.job.create as any).mock.calls[0][0];
    expect(createArg.data.workplaceType).toBe("HYBRID");
  });

  it("fails cleanly with no_companies when the lever config is empty", async () => {
    const auto = {
      ...leverAutomation,
      sourceConfig: JSON.stringify({ lever: { companies: [] } }),
    };

    const result = await runAutomation(auto);
    expect(result.status).toBe("failed");
    expect(result.errorMessage).toBe("no_companies");
    expect((searchLeverJobs as any).mock.calls.length).toBe(0);
  });

  it("strips HTML and decodes entities from the resume before matching", async () => {
    (prisma.resume.findUnique as any).mockResolvedValue({
      id: "resume1",
      title: "My Resume",
      ContactInfo: null,
      ResumeSections: [
        {
          sectionType: "experience",
          workExperiences: [
            {
              description: "<p>Sales &amp; Marketing</p>",
              startDate: new Date("2020-01-01"),
              endDate: null,
              Company: { label: "Acme" },
              jobTitle: { label: "Engineer" },
              location: { label: "Remote" },
            },
          ],
        },
      ],
    });
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "React")],
      errors: [],
    });

    await runAutomation(leverAutomation);

    const prompt = (generateText as any).mock.calls[0][0].prompt as string;
    expect(prompt).toContain("Sales & Marketing");
    expect(prompt).not.toContain("&amp;");
    expect(prompt).not.toContain("<p>");
  });

  it("tags a saved job with the resume skills its posting mentions", async () => {
    (prisma.resume.findUnique as any).mockResolvedValue({
      id: "resume1",
      title: "My Resume",
      ContactInfo: null,
      ResumeSections: [
        {
          sectionType: "skills",
          skills: [
            { category: null, order: 0, Tag: { id: "tag-react", label: "React" } },
            { category: null, order: 1, Tag: { id: "tag-rust", label: "Rust" } },
          ],
        },
      ],
    });
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "We build with React every day")],
      errors: [],
    });

    await runAutomation(leverAutomation);

    const createArg = (prisma.job.create as any).mock.calls[0][0];
    expect(createArg.data.tags).toEqual({ connect: [{ id: "tag-react" }] });
  });

  it("omits tags when the resume has no skills section", async () => {
    (searchLeverJobs as any).mockResolvedValue({
      jobs: [makeJob("Frontend Engineer", "We build with React every day")],
      errors: [],
    });

    await runAutomation(leverAutomation);

    const createArg = (prisma.job.create as any).mock.calls[0][0];
    expect("tags" in createArg.data).toBe(false);
  });

  describe("blocked companies", () => {
    const acme = { name: "Acme", token: "acme" };
    const globex = { name: "Globex", token: "globex" };
    const acmeBlock = { company: "Acme", reason: "Rejected 3 times" };
    const withCompanies = (companies: { name: string; token: string }[]) => ({
      ...leverAutomation,
      sourceConfig: JSON.stringify({ lever: { companies, targetTitles: ["Frontend Engineer"] } }),
    });

    beforeEach(() => {
      vi.mocked(searchLeverJobs).mockResolvedValue({ jobs: [], errors: [] });
      vi.mocked(findBlockedBoards).mockResolvedValue({
        boards: new Map([["acme", acmeBlock]]),
        byName: new Map([["acme", acmeBlock]]),
      });
    });

    afterEach(() => vi.restoreAllMocks());

    it("skips a blocked board before fetching", async () => {
      const log = vi.spyOn(automationLogger, "log");
      await runAutomation(withCompanies([acme, globex]));

      expect(findBlockedBoards).toHaveBeenCalledWith("user1", "lever", [acme, globex]);
      expect(searchLeverJobs).toHaveBeenCalledWith([globex]);
      expect(log).toHaveBeenCalledWith(
        "auto-lever", "info", "[Lever] Skipped Acme — on your block list: Rejected 3 times",
      );
      expect(recordRunNotifications).toHaveBeenCalledWith(
        "run1", expect.objectContaining({ companiesBlocked: ["Acme"] }),
      );
    });

    it("completes without fetching when every board is blocked", async () => {
      const result = await runAutomation(withCompanies([acme]));

      expect(searchLeverJobs).not.toHaveBeenCalled();
      expect(result).toMatchObject({ status: "completed", jobsSearched: 0, jobsSaved: 0 });
      expect(recordRunNotifications).toHaveBeenCalledWith(
        "run1", expect.objectContaining({ companiesBlocked: ["Acme"], allCompaniesBlocked: true }),
      );
    });

    it("counts unreachable boards against the boards fetched", async () => {
      vi.mocked(searchLeverJobs).mockResolvedValue({
        jobs: [], errors: [{ token: "globex", reason: "Board 'globex' timed out" }],
      });
      const result = await runAutomation(withCompanies([acme, globex, { name: "Beta", token: "beta" }]));

      expect(result.errorMessage).toBe("1 of 2 boards unreachable");
    });

    it("drops a blocked employer's jobs from an allowed board and logs it once", async () => {
      const log = vi.spyOn(automationLogger, "log");
      const allowed = makeJob("Frontend Engineer", "React", { company: "Globex" });
      vi.mocked(searchLeverJobs).mockResolvedValue({
        jobs: [
          makeJob("Frontend Engineer", "React", { company: "Acme, Inc." }),
          makeJob("Frontend Engineer", "React", { company: "ACME" }),
          allowed,
        ],
        errors: [],
      });
      const result = await runAutomation(withCompanies([globex]));

      expect(result.jobsSearched).toBe(1);
      expect(dedupeJobs).toHaveBeenCalledWith([allowed], expect.any(Map));
      expect(runAtsPipeline).toHaveBeenCalledWith(
        [allowed], expect.anything(), expect.anything(), expect.objectContaining({ corpus: [allowed] }),
      );
      expect(log.mock.calls.filter(([, , message]) => message.includes("Skipped Acme"))).toEqual([
        ["auto-lever", "info", "[Lever] Skipped Acme — on your block list: Rejected 3 times"],
      ]);
      expect(recordRunNotifications).toHaveBeenCalledWith(
        "run1", expect.objectContaining({ companiesBlocked: ["Acme"] }),
      );
    });

    it("fetches the saved board again after unblocking it", async () => {
      const automation = withCompanies([acme, globex]);

      await runAutomation(automation);
      vi.mocked(findBlockedBoards).mockResolvedValue({ boards: new Map(), byName: new Map() });
      await runAutomation(automation);

      expect(searchLeverJobs).toHaveBeenNthCalledWith(1, [globex]);
      expect(searchLeverJobs).toHaveBeenNthCalledWith(2, [acme, globex]);
      for (const [update] of vi.mocked(prisma.automation.update).mock.calls) {
        expect(update.data).not.toHaveProperty("sourceConfig");
      }
    });
  });

  describe("board failures", () => {
    const twoBoards: Automation = {
      ...leverAutomation,
      sourceConfig: JSON.stringify({
        lever: {
          companies: [
            { name: "Acme", token: "acme" },
            { name: "Globex", token: "globex" },
          ],
          targetTitles: ["Frontend Engineer"],
          keywords: [],
          locations: [],
          strictLocation: false,
        },
      }),
    };

    it("fails the run when every board errored", async () => {
      (searchLeverJobs as any).mockResolvedValue({
        jobs: [],
        errors: [
          { token: "acme", reason: "Board 'acme' returned 404" },
          { token: "globex", reason: "Board 'globex' timed out" },
        ],
      });

      const result = await runAutomation(twoBoards);

      expect(result.status).toBe("failed");
      expect(result.errorMessage).toBe("All 2 boards unreachable");
      const finalizeData = (recordRunNotifications as any).mock.calls[0][1];
      expect(finalizeData.boardErrors).toEqual([
        { token: "acme", name: "Acme", reason: "Board 'acme' returned 404" },
        { token: "globex", name: "Globex", reason: "Board 'globex' timed out" },
      ]);
    });

    it("completes with errors when only some boards errored", async () => {
      (searchLeverJobs as any).mockResolvedValue({
        jobs: [],
        errors: [{ token: "acme", reason: "Board 'acme' returned 404" }],
      });

      const result = await runAutomation(twoBoards);

      // Takes the "nothing new" early return, which must still carry it.
      expect(result.status).toBe("completed_with_errors");
      expect(result.errorMessage).toBe("1 of 2 boards unreachable");
      const finalizeData = (recordRunNotifications as any).mock.calls[0][1];
      expect(finalizeData.boardErrors).toHaveLength(1);
    });

    it("stays completed when no board errored", async () => {
      (searchLeverJobs as any).mockResolvedValue({ jobs: [], errors: [] });
      const result = await runAutomation(twoBoards);
      expect(result.status).toBe("completed");
      expect(result.errorMessage).toBeUndefined();
    });
  });
});
