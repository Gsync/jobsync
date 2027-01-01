import { describe, it, expect } from "vitest";
import { APP_CONSTANTS } from "@/lib/constants";
import { buildAnswerHtml } from "@/lib/questions/renderAnswer";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import type { RawQuizQuestion } from "@/lib/quiz/parse";
import { buildQuizAnswer } from "@/lib/quiz/savedAnswer";
import { checkQuizQuestion } from "@/lib/quiz/validate";

const NONE = new Set<string>();

const raw = (over: Partial<RawQuizQuestion> = {}): RawQuizQuestion => ({
  question: "What does `typeof null` return in JavaScript?",
  options: ["`null`", "`object`", "`undefined`", "`string`"],
  correct: 1,
  explanation: "A bug from the first version of the language that was never fixed.",
  topic: "Types",
  difficulty: "Easy",
  skills: ["JavaScript"],
  ...over,
});

const rejected = (over: Partial<RawQuizQuestion>, seen: ReadonlySet<string> = NONE) => {
  const result = checkQuizQuestion(raw(over), seen);
  return result.ok ? undefined : result.reason;
};

describe("checkQuizQuestion", () => {
  it("accepts a valid question unchanged", () => {
    expect(checkQuizQuestion(raw(), NONE)).toEqual({ ok: true, question: raw() });
  });

  it("removes unstorable characters and trims before checking", () => {
    const result = checkQuizQuestion(
      raw({
        question: "  What is \u0000a closure?  ",
        code: { text: "let x\u0000 = 1;", language: "js" },
        options: [" a ", "b\u0000", "c", "d"],
        explanation: " Because. ",
        topic: " Types ",
        skills: [" JavaScript ", ""],
      }),
      NONE,
    );
    expect(result).toMatchObject({
      question: {
        question: "What is a closure?",
        code: { text: "let x = 1;", language: "js" },
        options: ["a", "b", "c", "d"],
        explanation: "Because.",
        topic: "Types",
        skills: ["JavaScript"],
      },
    });
  });

  it.each([
    ["under 5 characters", "Why?"],
    ["over 500 characters", "x".repeat(501)],
    ["under 5 once cleaned", "Why?\u0000\u0000 "],
  ])("drops a question %s", (_, question) => {
    expect(rejected({ question })).toMatch(/question length/);
  });

  it.each([
    ["three options", ["a", "b", "c"], /four options/],
    ["five options", ["a", "b", "c", "d", "e"], /four options/],
    ["an empty option", ["a", "b", " ", "d"], /empty option/],
    ["two options equal after trimming", ["a", "b", "a ", "d"], /same option/],
  ])("drops %s", (_, options, reason) => {
    expect(rejected({ options })).toMatch(reason);
  });

  it.each([
    "Both A and B", "Both **A** and **B**", "A and C", "Neither A nor B", "Option A or B",
    "All of the above", "None of the above.", "All of these",
  ])("drops an option that refers to others: %s", (option) => {
    expect(rejected({ options: ["a", "b", option, "d"] })).toMatch(/refers to another option/);
  });

  it.each([
    "All of the rows are locked", "Both threads wait", "It loads above existing text", "All of these rows are locked",
  ])("keeps an option that only looks like it: %s", (option) => {
    expect(rejected({ options: ["a", "b", option, "d"] })).toBeUndefined();
  });

  it("keeps options that differ only by case", () => {
    expect(rejected({ options: ["`Map`", "`map`", "`set`", "`Set`"] })).toBeUndefined();
  });

  it("drops an unknown difficulty and corrects its case", () => {
    expect(rejected({ difficulty: "Expert" })).toMatch(/difficulty/);
    expect(checkQuizQuestion(raw({ difficulty: "hard" }), NONE)).toMatchObject({
      question: { difficulty: "Hard" },
    });
  });

  it("drops an empty topic, explanation or skill list", () => {
    expect(rejected({ topic: " " })).toMatch(/topic/);
    expect(rejected({ explanation: " " })).toMatch(/explanation/);
    expect(rejected({ skills: [" "] })).toMatch(/skills/);
  });

  it("cuts more than 5 skills to 5", () => {
    const result = checkQuizQuestion(raw({ skills: ["a", "b", "c", "d", "e", "f"] }), NONE);
    expect(result).toMatchObject({ ok: true, question: { skills: ["a", "b", "c", "d", "e"] } });
  });

  it("drops a question already seen, ignoring case, spacing and the question mark", () => {
    const seen = new Set([normalizeQuestionText("what does  `typeof null` return in JavaScript")]);
    expect(rejected({}, seen)).toMatch(/repeat/);
  });

  it("drops a saved answer too long as markdown", () => {
    expect(rejected({ explanation: "x".repeat(5000) })).toMatch(/saved answer/);
  });

  it("drops a saved answer that fits as markdown but not as HTML", () => {
    const code = { text: "<".repeat(2000), language: "html" };
    const markdown = buildQuizAnswer(raw({ code }));
    expect(markdown.length).toBeLessThan(APP_CONSTANTS.MAX_QUESTION_ANSWER_LENGTH);
    expect(buildAnswerHtml([markdown]).length).toBeGreaterThan(APP_CONSTANTS.MAX_QUESTION_ANSWER_LENGTH);
    expect(rejected({ code })).toMatch(/saved answer/);
  });

  it.each([
    "That makes option B the right one.",
    "Answer C is what the engine returns.",
    "Options A and D describe other languages.",
    "Option **B** follows from the spec.",
    "B is correct because the check comes first.",
    "The correct answer is B.",
    "The answer is C because it reads the variable.",
    "So the right choice is (A).",
    "The answer is **A**, since it runs first.",
    "Answer: B, since it is a reference.",
    "**B** is correct because of a legacy rule.",
    "`B` is correct.",
    "B and C are wrong.",
    "A, C and D are all incorrect because they copy the value.",
  ])("drops an explanation that names an option by letter: %s", (explanation) => {
    expect(rejected({ explanation })).toMatch(/letter/);
  });

  it.each([
    "The answer: A closure keeps a reference.",
    "An answer a user sends is validated first.",
    "C is compiled ahead of time.",
    "The answer is A closure over the variable.",
    "The answer is C++ because it has destructors.",
    "The answer: B-tree indexes keep keys sorted.",
    "`C` and `D` are compiled ahead of time.",
  ])("keeps an explanation that only looks like it: %s", (explanation) => {
    expect(rejected({ explanation })).toBeUndefined();
  });
});
