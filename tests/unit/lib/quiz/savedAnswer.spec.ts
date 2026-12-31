// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderAnswerMarkdown } from "@/lib/questions/renderAnswer";
import { buildQuizAnswer, fencedCode, literalMarkdown } from "@/lib/quiz/savedAnswer";
import { saveQuestions } from "@/lib/questions/saveQuestions";

const { bank } = vi.hoisted(() => ({ bank: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() } }));
vi.mock("@/lib/db", () => ({ default: { question: bank } }));
vi.mock("@/lib/jobs/resolve", () => ({
  resolveTags: vi.fn(async () => ({ resolved: [{ id: "tag-1", label: "JavaScript", created: false }], dropped: [] })),
}));

function render(markdown: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = renderAnswerMarkdown(markdown);
  return root;
}

const answerWith = (option: string) =>
  buildQuizAnswer({
    options: ["wrong one", option, "wrong two", "wrong three"],
    correct: 1,
    explanation: "Because of the rules.",
  });

describe("literalMarkdown", () => {
  it.each([
    "__init__",
    "# comment",
    "1. x",
    "- x",
    "&amp;",
    "<b>x</b>",
    "a ` lone backtick",
    "[x](http://e)",
    "C:\\temp\\*",
  ])("shows %s exactly as typed", (option) => {
    expect(render(literalMarkdown(option)).textContent?.trim()).toBe(option);
    const saved = render(answerWith(option));
    expect(saved.querySelector("p")?.textContent).toBe(`Answer: ${option}`);
    expect(saved.querySelector("a, h1, li, b")).toBeNull();
  });

  it("keeps inline code as code", () => {
    const root = render(literalMarkdown("`__init__` method"));
    expect(root.querySelector("code")?.textContent).toBe("__init__");
    expect(root.textContent?.trim()).toBe("__init__ method");
  });
});

describe("fencedCode", () => {
  it("keeps code containing a triple backtick in one block", () => {
    const text = "const md = `\n```js\nx\n```\n`;";
    const root = render(fencedCode({ text, language: "js" }));
    expect(root.querySelectorAll("pre")).toHaveLength(1);
    expect(root.children).toHaveLength(1);
    expect(root.querySelector("code")?.textContent).toBe(`${text}\n`);
  });
});

describe("buildQuizAnswer", () => {
  const question = {
    code: { text: "let x = 3;", language: "js" },
    options: ["wrong one", "It is `3`", "wrong two", "wrong three"],
    correct: 1,
    explanation: "It was set to 3.",
  };

  it("saves the code, the correct option and the explanation", () => {
    expect(buildQuizAnswer(question)).toBe(
      "```js\nlet x = 3;\n```\n\n**Answer:** It is `3`\n\nIt was set to 3.",
    );
  });

  it("starts with the answer when there is no code", () => {
    expect(buildQuizAnswer({ ...question, code: undefined })).toBe(
      "**Answer:** It is `3`\n\nIt was set to 3.",
    );
  });

  it("never includes the wrong options", () => {
    expect(buildQuizAnswer(question)).not.toContain("wrong");
  });
});

describe("saving missed quiz questions", () => {
  const missed = (type: string, correct: string) => ({
    question: `What does \`typeof ${type}\` return in JavaScript?`,
    code: { text: `typeof ${type};`, language: "js" },
    options: [correct, "wrong one", "wrong two", "wrong three"],
    correct: 0,
    explanation: `The rule for ${type} says so.`,
    topic: "Types",
    difficulty: "Easy" as const,
    skills: ["JavaScript"],
  });
  const quiz = [missed("null", "`\"object\"`"), missed("undefined", "__init__"), missed("NaN", "# comment")];

  it("saves three similar misses as three entries, as written", async () => {
    bank.findMany.mockResolvedValue([
      {
        id: "old",
        question: "What does `typeof []` return in JavaScript?",
        answer: "<p>object</p>",
        createdVia: "chat",
        tags: [],
      },
    ]);
    const results = await saveQuestions(
      quiz.map((q) => ({ question: q.question, answer: buildQuizAnswer(q), tags: q.skills })),
      "user-1",
      { createdVia: "chat", replaceAgentCreatedOnly: true, similarAsNew: true },
    );

    expect(results.map((r) => r.status)).toEqual(["saved", "saved", "saved"]);
    expect(bank.create).toHaveBeenCalledTimes(3);
    bank.create.mock.calls.forEach(([{ data }], i) => {
      expect(data.tags).toEqual({ connect: [{ id: "tag-1" }] });
      const root = document.createElement("div");
      root.innerHTML = data.answer;
      expect(root.querySelector("pre code")?.textContent).toBe(`${quiz[i].code.text}\n`);
      const shown = quiz[i].options[0].replace(/`/g, "");
      expect(root.querySelector("p")?.textContent).toBe(`Answer: ${shown}`);
      expect(root.textContent).toContain(quiz[i].explanation);
      expect(root.textContent).not.toContain("wrong");
    });
  });
});
