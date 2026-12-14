import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  API_JOB_MATCH_SYSTEM_PROMPT,
  AUTOMATION_JOB_MATCH_SYSTEM_PROMPT,
  buildApiJobMatchPrompt,
  buildAutomationJobMatchPrompt,
} from "@/lib/ai/prompts/automation-match";
import { MATCH_SCORING_GUIDELINES } from "@/lib/ai/prompts/automation-match/guidelines";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

describe("AUTOMATION_JOB_MATCH_SYSTEM_PROMPT", () => {
  it("contains the exact SCORES line spec", () => {
    expect(AUTOMATION_JOB_MATCH_SYSTEM_PROMPT).toContain(
      "SCORES: match=<0-100> recommendation=<strong|good|partial|weak>",
    );
  });

  it("requires a ## Summary heading", () => {
    expect(AUTOMATION_JOB_MATCH_SYSTEM_PROMPT).toContain("## Summary");
  });

  it("does not contain the full-analysis section headings", () => {
    const fullSections = [
      "## Requirements",
      "## Skills",
      "## Experience",
      "## Keywords",
      "## Deal Breakers",
      "## Tailoring Tips",
    ];
    for (const section of fullSections) {
      expect(AUTOMATION_JOB_MATCH_SYSTEM_PROMPT).not.toContain(section);
    }
  });
});

// Hashes recorded from the prompts before the guidelines were extracted
describe("automation prompts stay byte-identical", () => {
  it("keeps the automation system prompt byte-identical", () => {
    expect(sha(AUTOMATION_JOB_MATCH_SYSTEM_PROMPT))
      .toBe("1d0d4bd2ab28f6198097796928d5436325551c02b679d49873b09ec5870e12cc");
  });

  it("keeps the automation user prompt byte-identical", () => {
    vi.useFakeTimers({ now: new Date("2026-12-12T12:00:00Z") });
    try {
      expect(sha(buildAutomationJobMatchPrompt("R", "J")))
        .toBe("f93d7997da9fec4cc9d417132f84f85f1105ebe63cf312563b61a2a159a09e03");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("API_JOB_MATCH_SYSTEM_PROMPT", () => {
  it("shares the guidelines between both prompts", () => {
    expect(AUTOMATION_JOB_MATCH_SYSTEM_PROMPT).toContain(MATCH_SCORING_GUIDELINES);
    expect(API_JOB_MATCH_SYSTEM_PROMPT).toContain(MATCH_SCORING_GUIDELINES);
  });

  it("asks the API prompt for the score line only", () => {
    expect(API_JOB_MATCH_SYSTEM_PROMPT).toContain("\nScore: 72\n");
    expect(API_JOB_MATCH_SYSTEM_PROMPT).toContain("\nScore: none\n");
    expect(API_JOB_MATCH_SYSTEM_PROMPT).not.toContain("## Summary");
    expect(API_JOB_MATCH_SYSTEM_PROMPT).not.toContain("SCORES");
    expect(API_JOB_MATCH_SYSTEM_PROMPT).not.toContain("recommendation");
  });

  it("ends the API user prompt without a summary", () => {
    const prompt = buildApiJobMatchPrompt("R", "J");
    expect(prompt.endsWith("Output only the score line.")).toBe(true);
    expect(prompt).toContain("RESUME:\nR\n\nJOB DESCRIPTION:\nJ");
  });
});
