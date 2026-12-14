import { checkMatchSetup } from "@/lib/apiV1/match/setup";
import { numCtxFor } from "@/lib/ai/numCtx";
import { MissingCredentialError } from "@/lib/ai/tools/errors";

const { resolveAiConfig, getModel, getDefaultResumeForUser } = vi.hoisted(() => ({
  resolveAiConfig: vi.fn(),
  getModel: vi.fn(),
  getDefaultResumeForUser: vi.fn(),
}));
vi.mock("@/lib/ai/aiConfig", () => ({ resolveAiConfig }));
vi.mock("@/lib/ai/providers", () => ({ getModel }));
vi.mock("@/lib/jobs/getDefaultResumeForUser", () => ({ getDefaultResumeForUser }));

const model = { modelId: "qwen3.5:9b" };
const resume = {
  id: "r1",
  title: "Main resume",
  ResumeSections: [{ sectionType: "summary" }, { sectionType: "experience" }],
};
const description = "d".repeat(250);

function configured(provider = "ollama", modelName = "qwen3.5:9b") {
  resolveAiConfig.mockResolvedValue({
    ok: true,
    configuredModel: modelName,
    config: { provider, modelName, numCtx: 16384 },
  });
}

beforeEach(() => {
  configured();
  getModel.mockResolvedValue(model);
  getDefaultResumeForUser.mockResolvedValue(resume);
});

describe("checkMatchSetup", () => {
  it("passes a complete setup with the resolved model and resume", async () => {
    expect(await checkMatchSetup("u1", description)).toEqual({
      ok: true,
      setup: {
        ai: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: 16384, model },
        configuredModel: "qwen3.5:9b",
        resume,
      },
    });
    expect(getModel).toHaveBeenCalledWith("ollama", "qwen3.5:9b", "u1", { ollamaNoTruncate: true });
    expect(getDefaultResumeForUser).toHaveBeenCalledWith("u1");
  });

  it("refuses with aiNotConfigured when no model is selected", async () => {
    resolveAiConfig.mockResolvedValue({ ok: false, reason: "no_model" });
    expect(await checkMatchSetup("u1", description)).toEqual({
      ok: false,
      reason: "aiNotConfigured",
      ctx: {},
    });
  });

  it("refuses with aiCredentialMissing when the provider has no credential", async () => {
    configured("openai", "gpt-4o-mini");
    getModel.mockRejectedValue(new MissingCredentialError("OpenAI"));
    expect(await checkMatchSetup("u1", description)).toEqual({
      ok: false,
      reason: "aiCredentialMissing",
      ctx: { provider: "openai", modelName: "gpt-4o-mini" },
    });
  });

  it("refuses with noDefaultResume when none loads", async () => {
    getDefaultResumeForUser.mockResolvedValue(null);
    expect(await checkMatchSetup("u1", description)).toMatchObject({
      ok: false,
      reason: "noDefaultResume",
    });
  });

  it("refuses with resumeTooThin under the section minimum", async () => {
    getDefaultResumeForUser.mockResolvedValue({ ...resume, ResumeSections: [resume.ResumeSections[0]] });
    expect(await checkMatchSetup("u1", description)).toMatchObject({
      ok: false,
      reason: "resumeTooThin",
      ctx: { resumeId: "r1" },
    });
  });

  it("counts a resume without loaded sections as too thin", async () => {
    getDefaultResumeForUser.mockResolvedValue({ id: "r1", title: "t" });
    expect(await checkMatchSetup("u1", description)).toMatchObject({ reason: "resumeTooThin" });
  });

  it("refuses with descriptionTooShort under 200 characters", async () => {
    expect(await checkMatchSetup("u1", "d".repeat(50))).toMatchObject({
      ok: false,
      reason: "descriptionTooShort",
    });
  });

  it("reports only the first problem when several fail", async () => {
    resolveAiConfig.mockResolvedValue({ ok: false, reason: "no_model" });
    getDefaultResumeForUser.mockResolvedValue(null);
    expect(await checkMatchSetup("u1", "short")).toMatchObject({ reason: "aiNotConfigured" });
    expect(getModel).not.toHaveBeenCalled();
    expect(getDefaultResumeForUser).not.toHaveBeenCalled();
  });

  it("checks the credential before loading the resume", async () => {
    getModel.mockRejectedValue(new MissingCredentialError("Ollama"));
    getDefaultResumeForUser.mockResolvedValue(null);
    expect(await checkMatchSetup("u1", description)).toMatchObject({
      reason: "aiCredentialMissing",
    });
    expect(getDefaultResumeForUser).not.toHaveBeenCalled();
  });

  it("uses the 16k context surface", async () => {
    await checkMatchSetup("u1", description);
    expect(resolveAiConfig).toHaveBeenCalledWith("u1", "api_match", { requireConfigured: true });
    expect(numCtxFor("api_match")).toBe(16384);
  });

  it("counts 200 characters as enough", async () => {
    expect(await checkMatchSetup("u1", "d".repeat(200))).toMatchObject({ ok: true });
    expect(await checkMatchSetup("u1", "d".repeat(199))).toMatchObject({
      reason: "descriptionTooShort",
    });
  });

  it("lets a non-credential getModel error propagate", async () => {
    getModel.mockRejectedValue(new Error("Unknown AI provider: nope"));
    await expect(checkMatchSetup("u1", description)).rejects.toThrow("Unknown AI provider");
  });
});
