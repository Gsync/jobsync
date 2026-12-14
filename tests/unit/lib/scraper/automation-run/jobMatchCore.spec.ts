const { runTrackedGeneration } = vi.hoisted(() => ({ runTrackedGeneration: vi.fn() }));

vi.mock("@/lib/ai/trackedGeneration", () => ({ runTrackedGeneration }));
vi.mock("@/lib/ai", () => ({
  getModel: vi.fn(async () => ({ id: "m" })),
  parseJobMatch: () => ({ scores: { matchScore: 80, recommendation: "good" }, body: "" }),
  AUTOMATION_JOB_MATCH_SYSTEM_PROMPT: "SYS",
  buildAutomationJobMatchPrompt: (resume: string, job: string) => `${resume}|${job}`,
  removeHtmlTags: (s: string) => s,
}));
vi.mock("@/lib/scraper/automation-run/resumeText", () => ({ convertResumeForMatch: async () => "resume" }));
vi.mock("@/lib/telemetry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/telemetry")>();
  return { ...actual, log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } };
});

import {
  buildMatchPrompt,
  matchJobToResume,
  runJobMatchCore,
} from "@/lib/scraper/automation-run/match";
import { SURFACES } from "@/lib/telemetry";

const resume = {} as never;
const join = (resumeText: string, jobText: string) => `${resumeText}|${jobText}`;
const job = { title: "Dev", company: "Acme", location: "Remote", description: "d" };
const jobDetails = { ...job, url: "https://example.com/job" };
const generated = { text: "SCORES: match=80 recommendation=good", usage: {}, finishReason: "stop" };

const coreInput = (overrides: Partial<Parameters<typeof runJobMatchCore>[0]> = {}) => ({
  userId: "user-1",
  ai: { provider: "ollama" as const, modelName: "qwen", model: "test/model" },
  system: "SYSTEM",
  built: { resumeText: "resume", jobText: "job text", prompt: "PROMPT" },
  telemetry: {
    feature: "automations" as const,
    spanName: "job.match_score.model_call",
    surface: SURFACES.AUTOMATION_MATCH,
    attrs: { "jobsync.caller": "api" },
  },
  ...overrides,
});

describe("buildMatchPrompt", () => {
  it("builds the automation job text unchanged", async () => {
    expect((await buildMatchPrompt(resume, job, join)).jobText)
      .toBe("Title: Dev\nCompany: Acme\nLocation: Remote\n\n\nDescription:\nd");
    expect((await buildMatchPrompt(resume, { ...job, salary: "100k" }, join)).jobText)
      .toBe("Title: Dev\nCompany: Acme\nLocation: Remote\nSalary: 100k\n\nDescription:\nd");
  });

  it("returns the resume text and the caller's prompt", async () => {
    const built = await buildMatchPrompt(resume, job, join);
    expect(built.resumeText).toBe("resume");
    expect(built.prompt).toBe(`resume|${built.jobText}`);
  });

  it("adds the workplace type and drops a missing location", async () => {
    const { location: _location, ...noLocation } = job;
    expect((await buildMatchPrompt(resume, { ...noLocation, workplaceType: "Remote" }, join)).jobText)
      .toBe("Title: Dev\nCompany: Acme\nWorkplace type: Remote\n\n\nDescription:\nd");
  });

  it("keeps the description's paragraph and line breaks", async () => {
    const description = "<p>Duties</p><ul><li>Patrol</li><li>Report</li></ul>";
    expect((await buildMatchPrompt(resume, { ...job, description }, join)).jobText)
      .toMatch(/\nDescription:\nDuties\n\n- Patrol\n- Report$/);
  });
});

describe("runJobMatchCore", () => {
  beforeEach(() => runTrackedGeneration.mockResolvedValue(generated));

  it("runs the generation at 0 with the caller's telemetry", async () => {
    await expect(runJobMatchCore(coreInput())).resolves.toBe(generated);
    expect(runTrackedGeneration).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      feature: "automations",
      spanName: "job.match_score.model_call",
      surface: SURFACES.AUTOMATION_MATCH,
      system: "SYSTEM",
      prompt: "PROMPT",
      temperature: 0,
      attrs: {
        "jobsync.input.resume_chars": 6,
        "jobsync.input.job_chars": 8,
        "jobsync.caller": "api",
      },
    }));
  });

  it("passes the signal through as the abort signal", async () => {
    const signal = new AbortController().signal;
    await runJobMatchCore(coreInput({ signal }));
    expect(runTrackedGeneration.mock.calls[0][0].abortSignal).toBe(signal);
  });

  it("passes maxRetries through only when given", async () => {
    await runJobMatchCore(coreInput({ maxRetries: 0 }));
    await matchJobToResume(jobDetails, resume, "greenhouse", { provider: "ollama", modelName: "qwen" }, "user-1");
    expect(runTrackedGeneration.mock.calls[0][0].maxRetries).toBe(0);
    expect(runTrackedGeneration.mock.calls[1][0].maxRetries).toBeUndefined();
  });

  it("rethrows a provider error", async () => {
    const error = new Error("provider failed");
    runTrackedGeneration.mockRejectedValueOnce(error);
    await expect(runJobMatchCore(coreInput())).rejects.toBe(error);
  });
});

describe("matchJobToResume", () => {
  beforeEach(() => runTrackedGeneration.mockResolvedValue(generated));

  it("keeps the automation telemetry and prompt", async () => {
    await matchJobToResume(jobDetails, resume, "greenhouse", { provider: "ollama", modelName: "qwen" }, "user-1");
    expect(runTrackedGeneration).toHaveBeenCalledWith(expect.objectContaining({
      feature: "automations",
      spanName: "scraper.match",
      system: "SYS",
      prompt: "resume|Title: Dev\nCompany: Acme\nLocation: Remote\n\n\nDescription:\nd",
      temperature: 0,
      attrs: {
        "jobsync.input.resume_chars": 6,
        "jobsync.input.job_chars": 58,
        "jobsync.job_board": "greenhouse",
        "jobsync.user_id": "user-1",
      },
    }));
  });
});
