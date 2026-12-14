import { describe, it, expect } from "vitest";
import { isNotAJobPosting, parseJobMatch, parseMatchScore } from "@/lib/ai/jobMatch/parse";

describe("parseJobMatch", () => {
  it("parses a well-formed scores line and strips it from the body", () => {
    const { scores, body } = parseJobMatch(
      "SCORES: match=82 recommendation=good\n\n## Summary\nStrong fit",
    );
    expect(scores).toEqual({ matchScore: 82, recommendation: "good match" });
    expect(body).toBe("## Summary\nStrong fit");
  });

  it("clamps an out-of-range score into 0-100", () => {
    const { scores } = parseJobMatch(
      "SCORES: match=1000 recommendation=strong\n\nBody",
    );
    expect(scores?.matchScore).toBe(100);
  });

  it("returns undefined scores when no scores line is present", () => {
    const { scores, body } = parseJobMatch("## Summary\nNo score header here");
    expect(scores).toBeUndefined();
    expect(body).toBe("## Summary\nNo score header here");
  });

  it("hides a partial leading SCORES line while it is still streaming", () => {
    const { scores, body } = parseJobMatch("SCORES: match=8");
    expect(scores).toBeUndefined();
    expect(body).toBe("");
  });

  it("maps the recommendation token case-insensitively", () => {
    const { scores } = parseJobMatch(
      "SCORES: match=70 RECOMMENDATION=STRONG\n\nBody",
    );
    expect(scores?.recommendation).toBe("strong match");
  });

  it("strips a leading <think> block before parsing", () => {
    const { scores, body } = parseJobMatch(
      "<think>weighing the fit</think>SCORES: match=50 recommendation=partial\n\nBody",
    );
    expect(scores).toEqual({ matchScore: 50, recommendation: "partial match" });
    expect(body).toBe("Body");
  });
});

describe("parseMatchScore", () => {
  it("reads a score line", () => {
    expect(parseMatchScore("Score: 72")).toBe(72);
  });

  // A small model may copy a <placeholder> or wrap the label in markdown
  it.each(["Score: <95>", "**Score:** 95", "score: 95"])("reads %s", (reply) => {
    expect(parseMatchScore(reply)).toBe(95);
  });

  it("reads the score after a think block and clamps it", () => {
    expect(parseMatchScore("<think>Score: 10</think>\nScore: 1000")).toBe(100);
  });

  it.each(["Score: none", "SCORES: match=72"])("is undefined for %s", (reply) => {
    expect(parseMatchScore(reply)).toBeUndefined();
  });
});

describe("isNotAJobPosting", () => {
  it("treats a Score: none reply as not a posting", () => {
    expect(isNotAJobPosting("Score: none")).toBe(true);
  });

  it("treats a Score: none reply after a think block as not a posting", () => {
    expect(isNotAJobPosting("<think>It is a login page.</think>\nScore: none")).toBe(true);
  });

  it("treats a leading Score: none line as not a posting", () => {
    expect(isNotAJobPosting("score: none\n\nThis is a sign-in page.")).toBe(true);
  });

  it("is false for a scored reply", () => {
    expect(isNotAJobPosting("Score: none\nScore: 70")).toBe(false);
  });

  it.each(["**Score: none**", "**Score:** none", "`Score: none`", "_Score: none_"])(
    "reads a markdown-wrapped %s as not a posting",
    (reply) => {
      expect(isNotAJobPosting(reply)).toBe(true);
    },
  );

  it("is false for a word that only starts with none", () => {
    expect(isNotAJobPosting("Score: nonesuch")).toBe(false);
  });

  it("is false for a reply with no score line", () => {
    expect(isNotAJobPosting("This posting looks great.\nScore: none")).toBe(false);
  });
});
