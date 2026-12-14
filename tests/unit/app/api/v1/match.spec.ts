import { APICallError } from "ai";

const h = vi.hoisted(() => {
  const methods = ["findFirst", "findUnique", "findMany", "create", "update", "upsert", "delete"] as const;
  const delegate = () => Object.fromEntries(methods.map((m) => [m, vi.fn()]));
  return { db: { job: delegate(), company: delegate(), userSettings: delegate() } };
});

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: vi.fn() }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: vi.fn() }));
vi.mock("@/lib/db", () => ({ default: h.db }));
vi.mock("@/lib/ai/aiConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/aiConfig")>()),
  resolveAiConfig: vi.fn(),
}));
vi.mock("@/lib/ai/providers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/providers")>()),
  getModel: vi.fn(),
}));
vi.mock("@/lib/jobs/getDefaultResumeForUser", () => ({ getDefaultResumeForUser: vi.fn() }));
vi.mock("@/lib/scraper/automation-run/resumeText", () => ({ convertResumeForMatch: vi.fn() }));
vi.mock("@/lib/aiUsage/tracker", () => ({ startAiCall: vi.fn() }));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: vi.fn(),
}));

import { generateText } from "ai";
import { POST } from "@/app/api/v1/match/route";
import { resolveAiConfig } from "@/lib/ai/aiConfig";
import { getModel } from "@/lib/ai/providers";
import { startAiCall } from "@/lib/aiUsage/tracker";
import { getDefaultResumeForUser } from "@/lib/jobs/getDefaultResumeForUser";
import { resolveMcpToken } from "@/lib/mcp/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { convertResumeForMatch } from "@/lib/scraper/automation-run/resumeText";
import { log } from "@/lib/telemetry";

const SENTINEL = "SENTINEL-7f3a";
const resume = {
  id: "r1",
  title: "Main resume",
  ResumeSections: [{ sectionType: "summary" }, { sectionType: "experience" }],
};
const job = {
  jobTitle: "Senior Frontend Engineer",
  company: "Acme",
  jobDescription: "We build things. ".repeat(20),
};
const scored = { text: "SCORES: match=72 recommendation=good", finishReason: "stop", usage: { inputTokens: 900 } };

function post(body: unknown, init: { signal?: AbortSignal } = {}) {
  return POST(
    new Request("http://localhost/api/v1/match", {
      method: "POST",
      headers: { authorization: "Bearer t", "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal: init.signal,
    }),
  );
}

function mockToken(scopes = ["jobs:write"]) {
  vi.mocked(resolveMcpToken).mockResolvedValue({
    ok: true,
    userId: "user-1",
    tokenName: "Chrome extension",
    scopes,
    expiresAt: new Date("2027-02-13T10:00:00.000Z"),
  });
}

function configure(provider = "ollama", modelName = "qwen3.5:9b") {
  vi.mocked(resolveAiConfig).mockResolvedValue({
    ok: true,
    configuredModel: modelName,
    config: { provider: provider as never, modelName, numCtx: 16384 },
  });
}

function reply(over: Record<string, unknown> = {}) {
  vi.mocked(generateText).mockResolvedValue({ ...scored, ...over } as never);
}

function providerError(statusCode: number, message: string, responseHeaders?: Record<string, string>) {
  return new APICallError({
    message,
    url: "http://127.0.0.1:11434/api/chat",
    requestBodyValues: {},
    statusCode,
    responseHeaders,
  });
}

// A generateText that never settles until its abortSignal fires
function holdUntilAborted() {
  let called!: () => void;
  const started = new Promise<void>((resolve) => (called = resolve));
  vi.mocked(generateText).mockImplementation((async ({ abortSignal }: { abortSignal: AbortSignal }) => {
    called();
    await new Promise((_, reject) =>
      abortSignal.addEventListener("abort", () => reject(abortSignal.reason)),
    );
  }) as never);
  return started;
}

// A generateText held open until the test settles it
function holdOpen() {
  let settle!: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
  let called!: () => void;
  const started = new Promise<void>((resolve) => (called = resolve));
  vi.mocked(generateText).mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        settle = { resolve, reject };
        called();
      }) as never,
  );
  return { started, settle: () => settle };
}

function promptSent(): string {
  return vi.mocked(generateText).mock.calls[0][0].prompt as string;
}

async function failure(res: Response) {
  return { status: res.status, ...(await res.json()) };
}

beforeEach(() => {
  mockToken();
  vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: true, remaining: 99, resetIn: 0 } as never);
  configure();
  vi.mocked(getModel).mockResolvedValue({ modelId: "m" } as never);
  vi.mocked(getDefaultResumeForUser).mockResolvedValue(resume as never);
  vi.mocked(convertResumeForMatch).mockResolvedValue("resume");
  vi.mocked(startAiCall).mockReturnValue({ finish: vi.fn().mockResolvedValue(undefined) } as never);
  vi.spyOn(log, "error").mockImplementation(() => {});
  reply();
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/v1/match", () => {
  describe("scored", () => {
    it("returns exactly matchScore, resume and model", async () => {
      const res = await post(job);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["matchScore", "model", "resume"]);
      expect(body).toEqual({
        matchScore: 72,
        resume: { id: "r1", title: "Main resume", resumePath: "/dashboard/profile/resume/r1" },
        model: { provider: "ollama", providerName: "Ollama", name: "qwen3.5:9b" },
      });
    });

    it("accepts a token with only jobs:write", async () => {
      mockToken(["jobs:write"]);
      expect((await post(job)).status).toBe(200);
    });

    it("turns off SDK retries", async () => {
      await post(job);
      expect(vi.mocked(generateText).mock.calls[0][0]).toMatchObject({ maxRetries: 0 });
    });

    it("records the call under api_match", async () => {
      await post(job);
      expect(startAiCall).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "user-1", feature: "api_match", provider: "ollama" }),
      );
    });

    it("writes no job", async () => {
      await post(job);
      for (const delegate of Object.values(h.db)) {
        for (const op of ["create", "update", "upsert", "delete"]) {
          expect(delegate[op]).not.toHaveBeenCalled();
        }
      }
    });

    it("keeps text between a literal < and > in a Markdown description", async () => {
      const requirements = "Travel <10%. Required: TypeScript, React and SQL. Salary >$100k.";
      await post({ ...job, jobDescription: job.jobDescription + requirements });
      expect(promptSent()).toContain(requirements);
    });

    it("sends the workplace type and location to the model", async () => {
      await post({ ...job, location: "Toronto, ON", workplaceType: "hybrid" });
      expect(promptSent()).toContain("Location: Toronto, ON");
      expect(promptSent()).toContain("Workplace type: Hybrid");
    });
  });

  describe("auth, limits and validation", () => {
    it("answers 401 for a bad token", async () => {
      vi.mocked(resolveMcpToken).mockResolvedValue({ ok: false, error: "Invalid token", status: 401 } as never);
      expect((await post(job)).status).toBe(401);
    });

    it("answers 403 without jobs:write", async () => {
      mockToken(["jobs:read"]);
      expect((await post(job)).status).toBe(403);
    });

    it("answers 429 with Retry-After on JobSync's own limit, before any model call", async () => {
      vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: false, remaining: 0, resetIn: 5000 } as never);
      const res = await post(job);
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("5");
      expect(checkMcpRateLimit).toHaveBeenCalledWith("user-1");
      expect(generateText).not.toHaveBeenCalled();
    });

    it("answers 400 for bad JSON", async () => {
      expect((await post("{not json")).status).toBe(400);
    });

    it("answers 400 for a missing description", async () => {
      const res = await post({ jobTitle: "x", company: "Acme" });
      expect(res.status).toBe(400);
      expect((await res.json()).issues.map((i: { path: string }) => i.path)).toEqual([
        "jobDescription",
      ]);
    });

    it("answers 500 without the real error on a database failure", async () => {
      vi.mocked(getDefaultResumeForUser).mockRejectedValue(new Error(`db down ${SENTINEL}`));
      const res = await post(job);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Failed to score job" });
      expect(log.error).toHaveBeenCalled();
    });
  });

  describe("setup failures", () => {
    it.each([
      ["aiNotConfigured", () => vi.mocked(resolveAiConfig).mockResolvedValue({ ok: false, reason: "no_model" })],
      ["aiCredentialMissing", async () => {
        const { MissingCredentialError } = await import("@/lib/ai/tools/errors");
        vi.mocked(getModel).mockRejectedValue(new MissingCredentialError("Ollama"));
      }],
      ["noDefaultResume", () => vi.mocked(getDefaultResumeForUser).mockResolvedValue(null)],
      ["resumeTooThin", () => vi.mocked(getDefaultResumeForUser).mockResolvedValue({ ...resume, ResumeSections: [] } as never)],
    ])("answers 422 %s with no model call", async (reason, arrange) => {
      await arrange();
      expect(await failure(await post(job))).toMatchObject({ status: 422, reason });
      expect(generateText).not.toHaveBeenCalled();
    });

    it("links resumeTooThin to the default resume", async () => {
      vi.mocked(getDefaultResumeForUser).mockResolvedValue({ ...resume, ResumeSections: [] } as never);
      expect(await failure(await post(job))).toMatchObject({
        reason: "resumeTooThin",
        fixPath: "/dashboard/profile/resume/r1",
      });
    });

    it("answers 422 descriptionTooShort with no model call", async () => {
      expect(await failure(await post({ ...job, jobDescription: "short" }))).toMatchObject({
        status: 422,
        reason: "descriptionTooShort",
      });
      expect(generateText).not.toHaveBeenCalled();
    });

    it("refuses setup problems before any model call, reporting the first", async () => {
      vi.mocked(resolveAiConfig).mockResolvedValue({ ok: false, reason: "no_model" });
      vi.mocked(getDefaultResumeForUser).mockResolvedValue(null);
      expect(await failure(await post({ ...job, jobDescription: "short" }))).toMatchObject({
        reason: "aiNotConfigured",
      });
      expect(getDefaultResumeForUser).not.toHaveBeenCalled();
      expect(generateText).not.toHaveBeenCalled();
    });

    it("never reads another user's resume", async () => {
      vi.mocked(getDefaultResumeForUser).mockResolvedValue(null);
      expect(await failure(await post(job))).toMatchObject({ reason: "noDefaultResume" });
      expect(getDefaultResumeForUser).toHaveBeenCalledTimes(1);
      expect(getDefaultResumeForUser).toHaveBeenCalledWith("user-1");
    });
  });

  describe("the reply", () => {
    it("answers 422 notAJobPosting for SCORES: none", async () => {
      reply({ text: "SCORES: none" });
      expect(await failure(await post(job))).toMatchObject({ status: 422, reason: "notAJobPosting" });
    });

    it("reads SCORES: none after a think block as notAJobPosting, not aiNoScore", async () => {
      reply({ text: "<think>This is a login page.</think>\nSCORES: none" });
      expect(await failure(await post(job))).toMatchObject({ reason: "notAJobPosting" });
    });

    it("answers 502 aiNoScore for a reply without a scores line", async () => {
      reply({ text: "I think this is a decent fit." });
      const body = await failure(await post(job));
      expect(body).toMatchObject({ status: 502, reason: "aiNoScore" });
      expect(body.error).toContain("replied without a score");
    });

    it("says the model ran out of room on a length finish with no scores line", async () => {
      reply({ text: "<think>Let me weigh each requirement", finishReason: "length" });
      const body = await failure(await post(job));
      expect(body).toMatchObject({ status: 502, reason: "aiNoScore" });
      expect(body.error).toContain("ran out of room");
    });
  });

  describe("provider failures", () => {
    it.each([
      ["aiUnreachable", 503, () => new Error(`fetch failed ${SENTINEL}`)],
      ["aiAuthRejected", 502, () => providerError(401, `bad key ${SENTINEL}`)],
      ["aiModelUnavailable", 502, () => providerError(404, `model not found ${SENTINEL}`)],
      ["aiContextExceeded", 502, () => providerError(400, `context length exceeded ${SENTINEL}`)],
      ["aiError", 502, () => providerError(500, `internal ${SENTINEL}`)],
    ])("answers %s with %i", async (reason, status, error) => {
      vi.mocked(generateText).mockRejectedValue(error());
      expect(await failure(await post(job))).toMatchObject({ status, reason });
    });

    it("answers aiRateLimited with the provider's Retry-After, never 429", async () => {
      vi.mocked(generateText).mockRejectedValue(providerError(429, "slow down", { "retry-after": "30" }));
      const res = await post(job);
      expect(await failure(res)).toMatchObject({ status: 503, reason: "aiRateLimited" });
      expect(res.headers.get("Retry-After")).toBe("30");
    });

    it("sends no Retry-After when the provider gave none", async () => {
      vi.mocked(generateText).mockRejectedValue(providerError(429, "slow down"));
      expect((await post(job)).headers.get("Retry-After")).toBeNull();
    });

    it.each([
      ["aiError", () => providerError(500, `internal ${SENTINEL}`)],
      ["aiAuthRejected", () => providerError(401, `bad key ${SENTINEL}`)],
      ["aiUnreachable", () => new Error(`fetch failed ${SENTINEL}`)],
    ])("never echoes the provider's message (%s)", async (reason, error) => {
      vi.mocked(generateText).mockRejectedValue(error());
      const res = await post(job);
      const text = await res.text();
      expect(JSON.parse(text).reason).toBe(reason);
      expect(text).not.toContain(SENTINEL);
      expect(log.error).toHaveBeenCalledWith(
        "[API v1] match failed",
        { error: expect.stringContaining(SENTINEL) },
      );
    });

    it("never answers 404", async () => {
      vi.mocked(generateText).mockRejectedValue(providerError(404, "model not found"));
      expect((await post(job)).status).toBe(502);
    });

    it("answers aiTimeout when 60 seconds pass", async () => {
      const deadline = new AbortController();
      const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
      const started = holdUntilAborted();
      const pending = post(job);
      await started;
      deadline.abort();
      const res = await pending;
      expect(timeout).toHaveBeenCalledWith(60_000);
      expect(await failure(res)).toMatchObject({ status: 504, reason: "aiTimeout" });
    });

    it("records no model call when the client leaves before generation", async () => {
      const client = new AbortController();
      vi.mocked(getDefaultResumeForUser).mockImplementation(async () => {
        client.abort();
        return resume as never;
      });
      const res = await post(job, { signal: client.signal });
      expect(res.status).toBe(499);
      expect(generateText).not.toHaveBeenCalled();
      expect(startAiCall).not.toHaveBeenCalled();
    });

    it("stops generation when the client disconnects", async () => {
      const client = new AbortController();
      const started = holdUntilAborted();
      const pending = post(job, { signal: client.signal });
      await started;
      client.abort();
      const res = await pending;
      const { abortSignal } = vi.mocked(generateText).mock.calls[0][0];
      expect(abortSignal?.aborted).toBe(true);
      expect(res.status).toBe(499);
      expect(await res.text()).toBe("");
    });
  });

  describe("one match at a time", () => {
    it("answers aiBusy to a concurrent second request", async () => {
      const first = holdOpen();
      const pending = post(job);
      await first.started;
      const res = await post(job);
      expect(await failure(res)).toMatchObject({ status: 503, reason: "aiBusy" });
      expect(res.headers.get("Retry-After")).toBe("10");
      first.settle().resolve(scored);
      expect((await pending).status).toBe(200);
    });

    it.each([
      ["succeeds", (s: ReturnType<ReturnType<typeof holdOpen>["settle"]>) => s.resolve(scored)],
      ["fails", (s: ReturnType<ReturnType<typeof holdOpen>["settle"]>) => s.resolve({ ...scored, text: "no score" })],
      ["throws", (s: ReturnType<ReturnType<typeof holdOpen>["settle"]>) => s.reject(new Error("boom"))],
    ])("lets the next request through after the first %s", async (_label, settle) => {
      const first = holdOpen();
      const pending = post(job);
      await first.started;
      settle(first.settle());
      await pending;
      expect((await post(job)).status).toBe(200);
    });

    it("a refused request does not hold the slot", async () => {
      expect((await post({ ...job, jobDescription: "short" })).status).toBe(422);
      expect((await post("{bad")).status).toBe(400);
      expect((await post(job)).status).toBe(200);
    });

    it("keeps users apart", async () => {
      const first = holdOpen();
      const pending = post(job);
      await first.started;
      vi.mocked(resolveMcpToken).mockResolvedValue({
        ok: true, userId: "user-2", tokenName: "t", scopes: ["jobs:write"], expiresAt: new Date(),
      });
      expect((await post(job)).status).toBe(200);
      first.settle().resolve(scored);
      await pending;
    });
  });

  describe("context size", () => {
    const longDescription = "Z".repeat(30_000);

    it.each(["ollama", "openai"])("trims an over-cap description before the call (%s)", async (provider) => {
      configure(provider, provider === "ollama" ? "qwen3.5:9b" : "gpt-4o-mini");
      await post({ ...job, jobDescription: longDescription });
      expect(promptSent()).toMatch(/Z{20000}/);
      expect(promptSent()).not.toMatch(/Z{20001}/);
    });

    it("refuses an Ollama prompt that cannot fit, with no call", async () => {
      vi.mocked(convertResumeForMatch).mockResolvedValue("r".repeat(60_000));
      expect(await failure(await post(job))).toMatchObject({ status: 502, reason: "aiContextExceeded" });
      expect(generateText).not.toHaveBeenCalled();
    });

    it("calls a non-Ollama provider with the same resume", async () => {
      configure("openai", "gpt-4o-mini");
      vi.mocked(convertResumeForMatch).mockResolvedValue("r".repeat(60_000));
      expect((await post(job)).status).toBe(200);
      expect(generateText).toHaveBeenCalledTimes(1);
    });

    it("asks Ollama to refuse an oversized prompt instead of cutting it", async () => {
      await post(job);
      expect(getModel).toHaveBeenCalledWith("ollama", "qwen3.5:9b", "user-1", { ollamaNoTruncate: true });
    });

    it("answers aiContextExceeded when Ollama refuses the prompt", async () => {
      vi.mocked(generateText).mockRejectedValue(
        new APICallError({
          message: "Bad Request",
          url: "http://127.0.0.1:11434/api/chat",
          requestBodyValues: {},
          statusCode: 400,
          responseBody: '{"error":"request (22025 tokens) exceeds the available context size (16384 tokens), try increasing it"}',
        }),
      );
      expect(await failure(await post(job))).toMatchObject({ status: 502, reason: "aiContextExceeded" });
    });
  });
});
