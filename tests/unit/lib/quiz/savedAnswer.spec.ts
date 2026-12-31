// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderAnswerMarkdown } from "@/lib/questions/renderAnswer";
import { buildQuizAnswer, fencedCode, literalMarkdown } from "@/lib/quiz/savedAnswer";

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
