import { analyzeDiscoveredJob } from "@/actions/automation/analyze";
import { buildPrerankMatchData } from "@/lib/ai/jobMatch/matchResult";
import prisma from "@/lib/db";
import { getModel } from "@/lib/ai";
import { startAiCall } from "@/lib/aiUsage/tracker";
import { genAiRequestAttrs } from "@/lib/telemetry";
import { checkRateLimit } from "@/lib/ai/rate-limiter";

vi.mock("@/lib/db", () => ({
  default: {
    job: { findFirst: vi.fn(), update: vi.fn() },
    userSettings: { findUnique: vi.fn() },
  },
}));
vi.mock("@/actions/shared", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1" })),
}));
vi.mock("@/actions/profile.actions", () => ({
  getResumeById: vi.fn(async () => ({ data: { title: "R" } })),
}));
vi.mock("@/actions/job.actions", () => ({
  getJobDetails: vi.fn(async () => ({ job: {} })),
}));
vi.mock("@/lib/automation-logger", () => ({
  automationLogger: { isRunning: vi.fn(() => false) },
}));
vi.mock("@/lib/ai", () => ({
  getModel: vi.fn(async () => ({ id: "m" })),
  preprocessResume: vi.fn(async () => ({ success: true, data: { normalizedText: "x" } })),
  preprocessJob: vi.fn(async () => ({ success: true, data: { normalizedText: "x" } })),
  parseJobMatch: () => ({ scores: { matchScore: 80, recommendation: "good" }, body: "" }),
  JOB_MATCH_SYSTEM_PROMPT: "SYS",
  buildJobMatchPrompt: () => "PROMPT",
}));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    generateText: vi.fn(async () => ({ text: "x", usage: {}, finishReason: "stop" })),
  };
});
vi.mock("@/lib/telemetry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/telemetry")>();
  return { ...actual, genAiRequestAttrs: vi.fn(actual.genAiRequestAttrs) };
});
vi.mock("@/lib/aiUsage/tracker", () => ({
  startAiCall: vi.fn(() => ({ finish: vi.fn() })),
}));
vi.mock("@/lib/ai/rate-limiter", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true, remaining: 4, resetIn: 60000 })),
}));

const db = vi.mocked(prisma, true);
const settings = (ai: Record<string, string>) => {
  db.userSettings.findUnique.mockResolvedValue({
    settings: JSON.stringify({ ai }),
  } as Awaited<ReturnType<typeof prisma.userSettings.findUnique>>);
};

beforeEach(() => {
  db.job.findFirst.mockResolvedValue({
    id: "job-1",
    automationId: "auto-1",
    matchData: buildPrerankMatchData({
      prerankScore: 0.4,
      prerankComponents: { titleScore: 1, keywordScore: 0, locScore: 0, titleHits: [], keywordHits: [] },
    }),
    automation: { resumeId: "res-1" },
  } as unknown as Awaited<ReturnType<typeof prisma.job.findFirst>>);
  db.job.update.mockResolvedValue({} as Awaited<ReturnType<typeof prisma.job.update>>);
});

describe("analyze discovered job rate limit", () => {
  it("refuses before any AI call once the user's analysis budget is spent", async () => {
    settings({ provider: "openai" });
    vi.mocked(checkRateLimit).mockReturnValueOnce({ allowed: false, remaining: 0, resetIn: 42_000 });

    expect(await analyzeDiscoveredJob("job-1")).toEqual({
      success: false,
      message: "Rate limit exceeded. Try again in 42 seconds.",
    });
    expect(checkRateLimit).toHaveBeenCalledWith("user-1");
    expect(getModel).not.toHaveBeenCalled();
    expect(db.job.update).not.toHaveBeenCalled();
  });
});

describe("analyze discovered job model", () => {
  it("overwrites a pre-ranked row and marks it analyzed", async () => {
    settings({ provider: "openai" });
    await analyzeDiscoveredJob("job-1");
    const data = JSON.parse(db.job.update.mock.calls[0][0].data.matchData as string);
    expect(data).not.toHaveProperty("model");
    expect(data.analyzed).toBe(true);
    expect(data).not.toHaveProperty("prerankScore");
    expect(data).not.toHaveProperty("prerankComponents");
  });

  it("carries the job's own description completeness into the match", async () => {
    settings({ provider: "openai" });
    db.job.findFirst.mockResolvedValueOnce({
      id: "job-1", automationId: "auto-1", descriptionCompleteness: "title-only",
      matchData: null, automation: { resumeId: "res-1" },
    } as unknown as Awaited<ReturnType<typeof prisma.job.findFirst>>);
    await analyzeDiscoveredJob("job-1");
    const data = JSON.parse(db.job.update.mock.calls[0][0].data.matchData as string);
    expect(data.descriptionCompleteness).toBe("title-only");
  });

  it.each([
    ["openai", "gpt-4o-mini"],
    ["deepseek", "deepseek-chat"],
    ["gemini", "gemini-2.0-flash"],
    ["openrouter", "anthropic/claude-3.5-sonnet"],
  ])("uses %s's default model when none is picked", async (provider, model) => {
    settings({ provider });
    await analyzeDiscoveredJob("job-1");
    expect(getModel).toHaveBeenCalledWith(provider, model, "user-1");
    expect(startAiCall).toHaveBeenCalledWith(expect.objectContaining({ provider, model }));
    expect(genAiRequestAttrs).toHaveBeenCalledWith(expect.objectContaining({ provider, model }));
  });

  it("treats an empty model as unset", async () => {
    settings({ provider: "openai", model: "" });
    await analyzeDiscoveredJob("job-1");
    expect(getModel).toHaveBeenCalledWith("openai", "gpt-4o-mini", "user-1");
  });

  it("refuses an OpenAI-compatible analysis with no model picked", async () => {
    settings({ provider: "openai-compatible" });
    expect(await analyzeDiscoveredJob("job-1")).toEqual({
      success: false, message: "No AI model is selected. Pick one in Settings → AI Provider.",
    });
    expect(getModel).not.toHaveBeenCalled();
  });

  it("keeps qwen3.5:9b for Ollama with no settings row", async () => {
    db.userSettings.findUnique.mockResolvedValue(null);
    await analyzeDiscoveredJob("job-1");
    expect(getModel).toHaveBeenCalledWith("ollama", "qwen3.5:9b", "user-1");
  });

  it("uses the picked model as-is", async () => {
    settings({ provider: "deepseek", model: "deepseek-reasoner" });
    const result = await analyzeDiscoveredJob("job-1");
    expect(getModel).toHaveBeenCalledWith("deepseek", "deepseek-reasoner", "user-1");
    expect(result).toEqual({ success: true, matchScore: 80 });
  });
});
