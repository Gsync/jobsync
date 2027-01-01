import { describe, it, expect } from "vitest";
import { buildTechnicalQuizPrompt, TECHNICAL_QUIZ_SYSTEM_PROMPT } from "@/lib/ai/prompts/technical-quiz";
import { parseQuizBlock, takeQuizBlocks } from "@/lib/quiz/parse";
import { checkQuizQuestion } from "@/lib/quiz/validate";

const JOB = "<<<JOB_POSTING_X>>>\nSenior Go engineer\n<<<END_JOB_POSTING_X>>>";

describe("technical quiz prompt", () => {
  it("shows the model an example the app accepts", () => {
    const { blocks } = takeQuizBlocks(TECHNICAL_QUIZ_SYSTEM_PROMPT, true);
    expect(blocks).toHaveLength(1);
    const raw = parseQuizBlock(blocks[0]);
    expect(raw).not.toBeNull();
    expect(checkQuizQuestion(raw!, new Set())).toMatchObject({ ok: true });
  });

  it("states how many questions to write", () => {
    expect(buildTechnicalQuizPrompt({ jobText: JOB, count: 10, asked: [] })).toContain("exactly 10 ");
    expect(buildTechnicalQuizPrompt({ jobText: JOB, count: 3, asked: [] })).toContain("exactly 3 ");
  });

  it("includes the posting as given", () => {
    expect(buildTechnicalQuizPrompt({ jobText: JOB, count: 10, asked: [] })).toContain(JOB);
  });

  it("lists earlier questions only when there are some", () => {
    const asked = ["What is a goroutine?", "What does `defer` do in Go?"];
    const first = buildTechnicalQuizPrompt({ jobText: JOB, count: 10, asked: [] });
    const more = buildTechnicalQuizPrompt({ jobText: JOB, count: 10, asked });
    expect(first).not.toMatch(/already asked/i);
    expect(more).toMatch(/already asked/i);
    for (const question of asked) expect(more).toContain(`- ${question}`);
  });
});
