import {
  MATCH_FAILURE_STATUS,
  matchFailureMessage,
  matchFailureResponse,
  matchFixPath,
} from "@/lib/apiV1/match/failures";
import { APP_CONSTANTS } from "@/lib/constants";
import {
  API_V1_MATCH_FAILURE_REASONS,
  ApiV1MatchSchema,
  type ApiV1MatchFailureReason,
} from "@/models/apiV1.schema";

const description = "d".repeat(250);

describe("MATCH_FAILURE_STATUS", () => {
  it.each<[ApiV1MatchFailureReason, number]>([
    ["aiNotConfigured", 422],
    ["aiCredentialMissing", 422],
    ["noDefaultResume", 422],
    ["resumeTooThin", 422],
    ["descriptionTooShort", 422],
    ["notAJobPosting", 422],
    ["aiUnreachable", 503],
    ["aiRateLimited", 503],
    ["aiAuthRejected", 502],
    ["aiModelUnavailable", 502],
    ["aiContextExceeded", 502],
    ["aiBusy", 503],
    ["aiNoScore", 502],
    ["aiTimeout", 504],
    ["aiError", 502],
  ])("maps every reason to the spec's status: %s → %i", (reason, status) => {
    expect(MATCH_FAILURE_STATUS[reason]).toBe(status);
  });

  it("covers every reason", () => {
    expect(Object.keys(MATCH_FAILURE_STATUS).sort()).toEqual(
      [...API_V1_MATCH_FAILURE_REASONS].sort(),
    );
  });
});

describe("matchFailureMessage", () => {
  it("states the timeout from the constant", () => {
    const seconds = APP_CONSTANTS.AI_API_MATCH_TIMEOUT_MS / 1000;
    expect(matchFailureMessage("aiTimeout", { provider: "ollama" })).toBe(
      `Ollama took longer than ${seconds} seconds. Try again; if it keeps happening, pick a faster model in JobSync under Settings → AI Provider.`,
    );
  });

  it("names the provider by display name", () => {
    expect(matchFailureMessage("aiError", { provider: "openai-compatible" })).toBe(
      "OpenAI-compatible returned an error. Check JobSync's AI settings under Settings → AI Provider and try again.",
    );
  });

  it("falls back to a generic name for an unknown provider", () => {
    expect(matchFailureMessage("notAJobPosting", {})).toBe(
      "your AI provider says this page is not a job posting.",
    );
  });

  it("words a base-URL provider's missing credential", () => {
    expect(matchFailureMessage("aiCredentialMissing", { provider: "ollama" })).toBe(
      "No base URL is set for Ollama. Add one in JobSync under Settings → API Keys, or switch provider under Settings → AI Provider.",
    );
    expect(matchFailureMessage("aiCredentialMissing", { provider: "openai" })).toBe(
      "No API key is set for OpenAI. Add one in JobSync under Settings → API Keys, or switch provider under Settings → AI Provider.",
    );
  });

  it("points an OpenAI-compatible rejection at the server's key, not a re-save", () => {
    expect(matchFailureMessage("aiAuthRejected", { provider: "openai-compatible" })).toBe(
      "OpenAI-compatible rejected the request. Its API key is OPENAI_COMPATIBLE_API_KEY on the JobSync server, sent only when the URL saved under Settings → API Keys matches OPENAI_COMPATIBLE_BASE_URL.",
    );
    expect(matchFailureMessage("aiAuthRejected", { provider: "openai" })).toBe(
      "OpenAI rejected JobSync's credentials. Re-save them in JobSync under Settings → API Keys.",
    );
  });

  it("says the model ran out of room on a length finish", () => {
    expect(
      matchFailureMessage("aiNoScore", { provider: "ollama", finishReason: "length" }),
    ).toBe(
      "Ollama ran out of room before writing a score. Try again, or pick another model in JobSync under Settings → AI Provider.",
    );
    expect(matchFailureMessage("aiNoScore", { provider: "ollama", finishReason: "stop" })).toBe(
      "Ollama replied without a score. Try again, or pick another model in JobSync under Settings → AI Provider.",
    );
  });

  it("names the model where the sentence needs it", () => {
    expect(
      matchFailureMessage("aiModelUnavailable", { provider: "ollama", modelName: "qwen3.5:9b" }),
    ).toBe(
      "Ollama doesn't have the model qwen3.5:9b. Pull it, or pick another model in JobSync under Settings → AI Provider.",
    );
    expect(
      matchFailureMessage("aiContextExceeded", { provider: "ollama", modelName: "qwen3.5:9b" }),
    ).toBe(
      "This posting and your default resume are too long for qwen3.5:9b. Shorten the resume under Profile → Resumes, or pick a model with a larger context under Settings → AI Provider.",
    );
  });

  it("builds the setup sentences", () => {
    expect(matchFailureMessage("resumeTooThin", {})).toBe(
      `Your default resume is too short to score against. Add at least ${APP_CONSTANTS.MIN_RESUME_SECTIONS_FOR_SELECTION} sections (Profile → Resumes in JobSync) before scoring a job.`,
    );
    expect(matchFailureMessage("descriptionTooShort", {})).toBe(
      "This posting's description is under 200 characters, too short to score. Open the full posting and extract it again.",
    );
  });

  it.each([...API_V1_MATCH_FAILURE_REASONS])("has a sentence for %s", (reason) => {
    expect(matchFailureMessage(reason, { provider: "ollama", modelName: "m" })).toMatch(/\.$/);
  });
});

describe("matchFixPath", () => {
  it.each<[ApiV1MatchFailureReason, string]>([
    ["aiNotConfigured", "/dashboard/settings?tab=ai-provider"],
    ["aiModelUnavailable", "/dashboard/settings?tab=ai-provider"],
    ["aiCredentialMissing", "/dashboard/settings?tab=api-keys"],
    ["aiAuthRejected", "/dashboard/settings?tab=api-keys"],
    ["noDefaultResume", "/dashboard/profile"],
  ])("links %s to %s", (reason, path) => {
    expect(matchFixPath(reason, {})).toBe(path);
  });

  it("links resumeTooThin to the default resume's page", () => {
    expect(matchFixPath("resumeTooThin", { resumeId: "r1" })).toBe("/dashboard/profile/resume/r1");
  });

  it.each<ApiV1MatchFailureReason>([
    "descriptionTooShort",
    "notAJobPosting",
    "aiUnreachable",
    "aiRateLimited",
    "aiContextExceeded",
    "aiBusy",
    "aiNoScore",
    "aiTimeout",
    "aiError",
  ])("gives %s no link", (reason) => {
    expect(matchFixPath(reason, { resumeId: "r1" })).toBeUndefined();
  });
});

describe("matchFailureResponse", () => {
  it("sends fixPath when the reason has one", async () => {
    const res = matchFailureResponse("aiCredentialMissing", { provider: "openai" });
    expect(await res.json()).toEqual({
      error: matchFailureMessage("aiCredentialMissing", { provider: "openai" }),
      reason: "aiCredentialMissing",
      fixPath: "/dashboard/settings?tab=api-keys",
    });
  });

  it("sends the reason, sentence and status", async () => {
    const res = matchFailureResponse("aiError", { provider: "openai" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: matchFailureMessage("aiError", { provider: "openai" }),
      reason: "aiError",
    });
  });

  it("sets Retry-After only when given", () => {
    expect(matchFailureResponse("aiBusy", {}, 10).headers.get("Retry-After")).toBe("10");
    expect(matchFailureResponse("aiRateLimited", {}).headers.get("Retry-After")).toBeNull();
  });
});

describe("ApiV1MatchSchema", () => {
  const base = { jobTitle: "Engineer", company: "Acme", jobDescription: description };

  it.each([
    ["blank", { ...base, jobDescription: "   " }],
    ["missing", { jobTitle: "Engineer", company: "Acme" }],
  ])("rejects a %s jobDescription on that field", (_label, body) => {
    const parsed = ApiV1MatchSchema.safeParse(body);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.path.join("."))).toEqual(["jobDescription"]);
  });

  it("rejects a description over 50,000 characters", () => {
    const parsed = ApiV1MatchSchema.safeParse({ ...base, jobDescription: "x".repeat(50_001) });
    expect(parsed.success).toBe(false);
  });

  it("strips the fields it does not pick", () => {
    const parsed = ApiV1MatchSchema.parse({
      ...base,
      jobUrl: "https://example.com/job",
      salaryRange: "$100k",
      extensionVersion: "1.0.0",
    });
    expect(Object.keys(parsed).sort()).toEqual(["company", "jobDescription", "jobTitle"]);
  });

  it("normalizes workplaceType as add-job does", () => {
    expect(ApiV1MatchSchema.parse({ ...base, workplaceType: "REMOTE" }).workplaceType).toBe(
      "Remote",
    );
  });

  it("trims the description", () => {
    expect(ApiV1MatchSchema.parse({ ...base, jobDescription: `  ${description}  ` }).jobDescription).toBe(
      description,
    );
  });
});
