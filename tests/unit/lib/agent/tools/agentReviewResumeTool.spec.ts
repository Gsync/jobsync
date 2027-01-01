import { buildReviewResumeTool } from "@/lib/agent/tools/reviewResume";
import { buildAgentTools } from "@/lib/agent/tools";
import { resolveResumeForAgent } from "@/lib/agent/steps/resumeLookup";
import { preprocessResume } from "@/lib/ai/tools/preprocessing";
import { saveResumeReviewResult } from "@/actions/profile.actions";
import { APP_CONSTANTS, TEMPERATURES } from "@/lib/constants";
import { AGENT_TOOL_META } from "@/lib/agent/registry";
import {
  RESUME_REVIEW_SYSTEM_PROMPT,
  buildResumeReviewPrompt,
} from "@/lib/ai/prompts/resume-review";

vi.mock("@/lib/agent/steps/resumeLookup", () => ({ resolveResumeForAgent: vi.fn() }));
vi.mock("@/lib/ai/tools/preprocessing", () => ({ preprocessResume: vi.fn() }));
vi.mock("@/actions/profile.actions", () => ({
  saveResumeReviewResult: vi.fn(),
}));

const streamText = vi.fn();
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, streamText: (...args: unknown[]) => streamText(...(args as [])) };
});

const resolve = resolveResumeForAgent as unknown as ReturnType<typeof vi.fn>;
const preprocess = preprocessResume as unknown as ReturnType<typeof vi.fn>;
const save = saveResumeReviewResult as unknown as ReturnType<typeof vi.fn>;

const REVIEW =
  "SCORES: overall=78 impact=72 clarity=81 ats=69\n\n## Summary\n\nSolid resume.";

// A resume long enough that the old 12k get_resume ceiling would have cut it.
const LONG_RESUME = "R".repeat(APP_CONSTANTS.AGENT_CHAT_RESUME_MAX_CHARS + 5_000);

function textStreamOf(chunks: string[], finishReason: unknown = "stop") {
  return {
    textStream: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    finishReason: Promise.resolve(finishReason),
  };
}

const writer = { write: vi.fn(), merge: vi.fn(), onError: undefined };

const ctx = () => ({
  userId: "session-user",
  pageResumeId: "page-resume",
  model: { id: "fake-model" } as any,
  provider: "ollama",
  modelName: "qwen3.5:9b",
  writer: writer as any,
  guard: { running: false, elapsedMs: 0 },
});

const progressParts = () =>
  writer.write.mock.calls
    .map(([part]) => part)
    .filter((part) => part.type === "data-tool-progress");
const stepsSoFar = (): string[] => progressParts().at(-1)?.data.steps ?? [];
const REGISTRY_STEPS = AGENT_TOOL_META.review_resume.steps.map((step) => step.id);

const execute = (agentTool: any, input: any) =>
  agentTool.execute(input, { toolCallId: "call-1", messages: [] });

describe("review_resume agent tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolve.mockResolvedValue({
      status: "ok",
      resume: { id: "r1", title: "Senior Engineer Resume" },
      source: "default",
      ambiguousTitle: false,
    });
    preprocess.mockResolvedValue({
      success: true,
      data: { normalizedText: LONG_RESUME, metadata: {}, isValid: true },
    });
    streamText.mockReturnValue(textStreamOf([REVIEW]));
    save.mockResolvedValue({ success: true });
  });


  it("is registered in the tool registry", () => {
    const tools = buildAgentTools({ ...ctx(), nestedGuard: ctx().guard, quizAsked: () => [] });
    expect(Object.keys(tools)).toContain("review_resume");
  });

  it("passes the SESSION userId, never one supplied by the model", async () => {
    await execute(buildReviewResumeTool(ctx()), { userId: "attacker-user" });
    expect(resolve).toHaveBeenCalledWith("session-user", expect.anything());
  });

  it("ignores a resumeId the model invents and forwards only the title", async () => {
    await execute(buildReviewResumeTool(ctx()), {
      resumeId: "someone-elses-resume",
      resumeTitle: "Senior Engineer Resume",
    });
    expect(resolve).toHaveBeenCalledWith("session-user", {
      title: "Senior Engineer Resume",
      pageResumeId: "page-resume",
    });
  });

  // Parity, asserted on the exact five inputs the dedicated route uses.
  it("generates with the dedicated route's prompt, temperature and context", async () => {
    await execute(buildReviewResumeTool(ctx()), {});
    const args = streamText.mock.calls[0][0];
    expect(args.instructions).toBe(RESUME_REVIEW_SYSTEM_PROMPT);
    expect(args.prompt).toBe(buildResumeReviewPrompt(LONG_RESUME));
    expect(args.temperature).toBe(TEMPERATURES.ANALYSIS);
    expect(args.providerOptions.ollama.options.num_ctx).toBe(
      APP_CONSTANTS.AGENT_CHAT_NUM_CTX,
    );
    expect(args.abortSignal).toBeDefined();
  });

  it("sends the resume untruncated, unlike get_resume", async () => {
    await execute(buildReviewResumeTool(ctx()), {});
    expect(streamText.mock.calls[0][0].prompt).toContain(LONG_RESUME);
  });

  it("relabels the resume step with the resume it chose", async () => {
    await execute(buildReviewResumeTool(ctx()), {});
    expect(progressParts().find((part) => part.data.labels)?.data.resumeId).toBe("r1");
    expect(progressParts().at(-1).data.resumeId).toBe("r1");
    expect(progressParts().at(-1).data.labels).toEqual({
      resume: 'Using resume "Senior Engineer Resume" (default)',
    });
  });

  it("reports each step in order, with the stream between generate and check", async () => {
    streamText.mockReturnValue(textStreamOf(["SCORES: ", "overall=78 ", "impact=72 clarity=81 ats=69\n\nBody"]));
    await execute(buildReviewResumeTool(ctx()), {});
    const events = writer.write.mock.calls.map(([part]) => part);
    const labelled = events.map((part) =>
      part.type === "data-tool-progress"
        ? part.data.steps.at(-1)
        : "token",
    );
    expect(labelled).toEqual([
      "resume", "prepare", "generate", "token", "token", "token", "check", "save",
    ]);
    expect(progressParts().at(-1).data.steps).toEqual(REGISTRY_STEPS);
    expect(progressParts().every((part) => part.id === "call-1" && !("transient" in part))).toBe(true);
    const streamed = events.filter((part) => part.type === "data-nested-stream");
    expect(streamed.every((part) => part.id === "call-1" && part.transient)).toBe(true);
    expect(streamed.map((part) => part.data.delta).join("")).toContain("SCORES: overall=78");
  });

  it("reports each step while its work runs, not before", async () => {
    resolve.mockImplementation(async () => {
      expect(stepsSoFar()).toEqual(["resume"]);
      return { status: "ok", resume: { id: "r1", title: "Senior Engineer Resume" } };
    });
    preprocess.mockImplementation(async () => {
      expect(stepsSoFar()).toEqual(["resume", "prepare"]);
      return { success: true, data: { normalizedText: LONG_RESUME } };
    });
    streamText.mockImplementation(() => {
      expect(stepsSoFar()).toEqual(["resume", "prepare", "generate"]);
      return textStreamOf([REVIEW]);
    });
    save.mockImplementation(async () => {
      expect(stepsSoFar()).toEqual(REGISTRY_STEPS);
      return { success: true };
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("ok");
  });

  it("returns scores and the markdown body, with the scores line stripped", async () => {
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("ok");
    expect(result.resumeId).toBe("r1");
    expect(result.title).toBe("Senior Engineer Resume");
    expect(result.scores).toEqual({
      overall: 78,
      impact: 72,
      clarity: 81,
      atsCompatibility: 69,
    });
    expect(result.body).not.toContain("SCORES:");
    expect(result.body).toContain("## Summary");
    expect(result.saved).toBe(true);
  });

  it("does not return the resume text to the model", async () => {
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(JSON.stringify(result)).not.toContain(LONG_RESUME);
  });

  it("saves the review itself, scoped to the resume it reviewed", async () => {
    await execute(buildReviewResumeTool(ctx()), {});
    expect(save).toHaveBeenCalledTimes(1);
    const [resumeId, payload] = save.mock.calls[0];
    expect(resumeId).toBe("r1");
    const data = JSON.parse(payload);
    expect(data.overall).toBe(78);
    expect(data.atsCompatibility).toBe(69);
    expect(data.body).toContain("## Summary");
    expect(data.provider).toBe("ollama");
    expect(data.model).toBe("qwen3.5:9b");
    expect(data.surface).toBe(APP_CONSTANTS.AGENT_CHAT_REVIEW_SURFACE);
    expect(typeof data.reviewedAt).toBe("string");
  });

  it("reports a save failure in the result instead of swallowing it", async () => {
    save.mockResolvedValue({ success: false, message: "Database is locked." });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("ok");
    expect(result.saved).toBe(false);
    expect(result.saveError).toBe("Database is locked.");
  });

  // A half review must never be saved: reviewData is overwrite-only.
  it("fails the generation and saves nothing when no scores line arrives", async () => {
    streamText.mockReturnValue(textStreamOf(["No scores here, just prose."]));
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("generation_failed");
    expect(save).not.toHaveBeenCalled();
  });

  // The SCORES line is the FIRST line, so it survives any cut-off after the
  // first few tokens. Without a completion check a half review parses, scores
  // and all, and overwrites the last good one.
  it("saves nothing when the sub-call is aborted mid-stream", async () => {
    const abortError = Object.assign(new Error("This operation was aborted"), {
      name: "AbortError",
    });
    const rejected = Promise.reject(abortError);
    rejected.catch(() => {});
    streamText.mockReturnValue({
      textStream: (async function* () {
        yield "SCORES: overall=78 impact=72 clarity=81 ats=69\n\n## Summary\nKhuram presents an";
      })(),
      finishReason: rejected,
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("generation_failed");
    // No signal of ours fired, so the user did not stop it.
    expect(result).not.toHaveProperty("interrupted");
    expect(save).not.toHaveBeenCalled();
  });

  it("reports a deadline as timed out, not interrupted", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    streamText.mockReturnValue({
      textStream: (async function* () {
        throw new Error("The operation timed out");
      })(),
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result).toMatchObject({ status: "generation_failed", timedOut: true });
    expect(result).not.toHaveProperty("interrupted");
    expect(save).not.toHaveBeenCalled();
    vi.mocked(AbortSignal.timeout).mockRestore();
  });

  it("reports the caller's abort as a plain failure", async () => {
    const controller = new AbortController();
    controller.abort();
    streamText.mockReturnValue({
      textStream: (async function* () {
        throw new Error("aborted");
      })(),
    });
    const result = await (buildReviewResumeTool(ctx()) as any).execute({}, {
      toolCallId: "call-1",
      messages: [],
      abortSignal: controller.signal,
    });
    expect(result.status).toBe("generation_failed");
    expect(result).not.toHaveProperty("interrupted");
    expect(result).not.toHaveProperty("timedOut");
  });

  it("does not report generate when the guard is busy", async () => {
    const busy = { ...ctx(), guard: { running: true, elapsedMs: 0 } };
    const result = await execute(buildReviewResumeTool(busy), {});
    expect(result).toMatchObject({ status: "generation_failed", busy: true });
    expect(stepsSoFar()).toEqual(["resume", "prepare"]);
  });

  it.each(["other", "length"])(
    "saves nothing when the stream ends with finishReason %s",
    async (finishReason) => {
      streamText.mockReturnValue(
        textStreamOf(
          ["SCORES: overall=78 impact=72 clarity=81 ats=69\n\n## Summary\nCut off mid-"],
          finishReason,
        ),
      );
      const result = await execute(buildReviewResumeTool(ctx()), {});
      expect(result).toMatchObject({
        status: "generation_failed",
        reason: "The review stopped before it finished, so nothing was saved.",
      });
      expect(result).not.toHaveProperty("interrupted");
      expect(save).not.toHaveBeenCalled();
    },
  );

  it("returns generation_failed rather than throwing when the sub-call errors", async () => {
    streamText.mockReturnValue({
      textStream: (async function* () {
        throw new Error("connect ECONNREFUSED 127.0.0.1:11434");
      })(),
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("generation_failed");
    expect(JSON.stringify(result)).not.toContain("ECONNREFUSED");
    expect(save).not.toHaveBeenCalled();
  });

  it("passes needs_selection straight through without generating", async () => {
    resolve.mockResolvedValue({
      status: "needs_selection",
      resumes: [{ id: "r1", title: "A" }, { id: "r2", title: "B" }],
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result).toEqual({
      status: "needs_selection",
      resumes: [{ id: "r1", title: "A" }, { id: "r2", title: "B" }],
    });
    expect(streamText).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("returns no_resumes without generating", async () => {
    resolve.mockResolvedValue({ status: "no_resumes" });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result).toEqual({ status: "no_resumes" });
    expect(streamText).not.toHaveBeenCalled();
  });

  it("returns unreadable when preprocessing fails", async () => {
    preprocess.mockResolvedValue({
      success: false,
      error: { code: "TOO_SHORT", message: "Resume is too short" },
    });
    const result = await execute(buildReviewResumeTool(ctx()), {});
    expect(result.status).toBe("unreadable");
    expect(result.title).toBe("Senior Engineer Resume");
    expect(streamText).not.toHaveBeenCalled();
  });
});
