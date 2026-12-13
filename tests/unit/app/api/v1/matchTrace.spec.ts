import { queuedSpans } from "../../../lib/telemetry/chatTurnHarness";
import { loadTelemetry, mockFetchOk } from "../../../lib/telemetry/helpers";

const m = vi.hoisted(() => ({
  resolveMcpToken: vi.fn(),
  checkMcpRateLimit: vi.fn(),
  resolveAiConfig: vi.fn(),
  getModel: vi.fn(),
  getDefaultResumeForUser: vi.fn(),
  convertResumeForMatch: vi.fn(),
  startAiCall: vi.fn(),
  generateText: vi.fn(),
}));

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: m.resolveMcpToken }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: m.checkMcpRateLimit }));
vi.mock("@/lib/db", () => ({ default: {} }));
vi.mock("@/lib/ai/aiConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/aiConfig")>()),
  resolveAiConfig: m.resolveAiConfig,
}));
vi.mock("@/lib/ai/providers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/providers")>()),
  getModel: m.getModel,
}));
vi.mock("@/lib/jobs/getDefaultResumeForUser", () => ({
  getDefaultResumeForUser: m.getDefaultResumeForUser,
}));
vi.mock("@/lib/scraper/automation-run/resumeText", () => ({
  convertResumeForMatch: m.convertResumeForMatch,
}));
vi.mock("@/lib/aiUsage/tracker", () => ({ startAiCall: m.startAiCall }));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: m.generateText,
}));

const ENV = { endpoint: "http://homelab:5080/api/default" };
const job = { jobTitle: "Engineer", company: "Acme", jobDescription: "We build things. ".repeat(20) };
const ollamaBody = {
  done: true,
  load_duration: 2_000_000_000,
  prompt_eval_duration: 900_000_000,
  prompt_eval_count: 1500,
  eval_duration: 300_000_000,
};

async function post(body: unknown) {
  mockFetchOk();
  await loadTelemetry(ENV);
  const { POST } = await import("@/app/api/v1/match/route");
  const res = await POST(
    new Request("http://localhost/api/v1/match", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  const spans = queuedSpans(ENV);
  return {
    res,
    root: spans.find((s) => s.name === "job.match_score"),
    child: spans.find((s) => s.name === "job.match_score.model_call"),
  };
}

function reply(responseBody: unknown) {
  m.generateText.mockResolvedValue({
    text: "SCORES: match=72 recommendation=good",
    finishReason: "stop",
    usage: { inputTokens: 1500, outputTokens: 10 },
    response: { body: responseBody },
  });
}

beforeEach(() => {
  m.resolveMcpToken.mockResolvedValue({
    ok: true, userId: "user-1", tokenName: "t", scopes: ["jobs:write"], expiresAt: new Date(),
  });
  m.checkMcpRateLimit.mockReturnValue({ allowed: true, remaining: 99, resetIn: 0 });
  m.resolveAiConfig.mockResolvedValue({
    ok: true,
    configuredModel: "qwen3.5:9b",
    config: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: 16384 },
  });
  m.getModel.mockResolvedValue({ modelId: "m" });
  m.getDefaultResumeForUser.mockResolvedValue({
    id: "r1", title: "Main", ResumeSections: [{ sectionType: "a" }, { sectionType: "b" }],
  });
  m.convertResumeForMatch.mockResolvedValue("resume");
  m.startAiCall.mockReturnValue({ finish: vi.fn().mockResolvedValue(undefined) });
  reply(ollamaBody);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/v1/match tracing", () => {
  it("traces a scored request as a root with a model-call child", async () => {
    const { res, root, child } = await post(job);
    expect(res.status).toBe(200);
    expect(root?.attrs).toMatchObject({
      "http.response.status_code": 200,
      "jobsync.api.match_score": 72,
      "jobsync.user_id": "user-1",
      "jobsync.input.job_chars": job.jobDescription.trim().length,
      "jobsync.input.job_chars_sent": job.jobDescription.trim().length,
      "jobsync.input.resume_chars": "resume".length,
    });
    expect(root?.attrs).not.toHaveProperty(["jobsync.api.reason"]);
    expect(child?.parentSpanId).toBe(root?.spanId);
    expect(child?.traceId).toBe(root?.traceId);
  });

  it("traces an early 422 with its reason and no child", async () => {
    const { res, root, child } = await post({ ...job, jobDescription: "short" });
    expect(res.status).toBe(422);
    expect(root?.attrs).toMatchObject({
      "http.response.status_code": 422,
      "jobsync.api.reason": "descriptionTooShort",
      "jobsync.input.job_chars": "short".length,
    });
    expect(child).toBeUndefined();
  });

  it("puts Ollama timings on the model-call span", async () => {
    const { child } = await post(job);
    expect(child?.attrs).toMatchObject({
      "jobsync.ollama.load_ms": 2000,
      "jobsync.ollama.prompt_eval_ms": 900,
      "jobsync.ollama.prompt_eval_tokens": 1500,
      "jobsync.ollama.eval_ms": 300,
    });
  });

  it("puts none for an OpenAI-shaped body", async () => {
    reply({ id: "chatcmpl-1", choices: [{ message: { content: "SCORES: match=72" } }] });
    const { child } = await post(job);
    expect(Object.keys(child?.attrs ?? {}).filter((k) => k.startsWith("jobsync.ollama."))).toEqual([
      "jobsync.ollama.num_ctx",
    ]);
  });
});
