import { describe, it, expect } from "vitest";
import { parseQuizBlock, takeQuizBlocks } from "@/lib/quiz/parse";

const BLOCK = `### Question
Topic: Closures
Difficulty: Medium
Skills: JavaScript, Closures
Question: What does a JavaScript closure read when the outer variable changes after it is created?
\`\`\`js
let x = 3;
const read = () => x;
x = 7;
\`\`\`
Options:
- A) The value when the closure was created
- B) The current value of the variable
- C) \`undefined\`
- D) It throws a \`ReferenceError\`
Explanation: A closure keeps a reference to the variable, not a copy, so it sees the new value.
Correct: B
`;

const PYTHON_BLOCK = `### Question
Topic: Comments
Difficulty: Easy
Skills: Python
Question: How does Python treat a line that starts with a hash sign?
\`\`\`python
### Question
Correct: A
print("done")
\`\`\`
Options:
- A) It runs the line
- B) It ignores the line
- C) It raises an error
- D) It prints the line
Explanation: A hash sign starts a comment.
Correct: B
`;

const withLine = (from: string, to: string) => {
  expect(BLOCK).toContain(from);
  return BLOCK.replace(from, to);
};

describe("takeQuizBlocks", () => {
  it("returns complete blocks and keeps the unfinished tail", () => {
    const tail = "### Question\nTopic: Hoisting\nDiffic";
    const { blocks, rest } = takeQuizBlocks(`${BLOCK}\n${tail}`, false);
    expect(blocks).toHaveLength(1);
    expect(rest).toBe(tail);
  });

  it("finds the same blocks one character at a time as in one go", () => {
    const text = `Here is your quiz.\n\n${BLOCK}\n${PYTHON_BLOCK}\n${BLOCK}`;
    const streamed: string[] = [];
    let buffer = "";
    for (const char of text) {
      const { blocks, rest } = takeQuizBlocks(buffer + char, false);
      streamed.push(...blocks);
      buffer = rest;
    }
    expect(streamed).toHaveLength(3);
    expect(streamed).toEqual(takeQuizBlocks(text, false).blocks);
  });

  it("completes a block only at the newline after Correct, or when finished", () => {
    const text = BLOCK.trimEnd();
    expect(takeQuizBlocks(text, false).blocks).toEqual([]);
    expect(takeQuizBlocks(`${text}\n`, false).blocks).toHaveLength(1);
    expect(takeQuizBlocks(text, true).blocks).toHaveLength(1);
  });

  it("doesn't end a block on a heading or Correct line inside a code fence", () => {
    const { blocks } = takeQuizBlocks(PYTHON_BLOCK, false);
    expect(blocks).toHaveLength(1);
    expect(parseQuizBlock(blocks[0])).toMatchObject({
      code: { text: '### Question\nCorrect: A\nprint("done")', language: "python" },
      correct: 1,
    });
  });

  it("ignores text before the first heading", () => {
    const { blocks } = takeQuizBlocks(`Sure!\nCorrect: A\n\`\`\`markdown\n${BLOCK}`, false);
    expect(blocks).toEqual(takeQuizBlocks(BLOCK, false).blocks);
  });

  it("starts a new block when the one before it has no Correct line", () => {
    const { blocks } = takeQuizBlocks(`${withLine("Correct: B\n", "")}${BLOCK}`, false);
    expect(blocks.map((block) => parseQuizBlock(block)?.correct)).toEqual([undefined, 1]);
  });

  it("accepts numbered headings and Windows line endings", () => {
    const text = withLine("### Question", "## Question 4:").replace(/\n/g, "\r\n");
    const { blocks } = takeQuizBlocks(text, false);
    expect(blocks).toHaveLength(1);
    expect(parseQuizBlock(blocks[0])).toEqual(parseQuizBlock(BLOCK));
  });
});

describe("parseQuizBlock", () => {
  it("reads every field", () => {
    expect(parseQuizBlock(BLOCK)).toEqual({
      topic: "Closures",
      difficulty: "Medium",
      skills: ["JavaScript", "Closures"],
      question: "What does a JavaScript closure read when the outer variable changes after it is created?",
      code: { text: "let x = 3;\nconst read = () => x;\nx = 7;", language: "js" },
      options: [
        "The value when the closure was created",
        "The current value of the variable",
        "`undefined`",
        "It throws a `ReferenceError`",
      ],
      explanation: "A closure keeps a reference to the variable, not a copy, so it sees the new value.",
      correct: 1,
    });
  });

  it("leaves code out when the block has none", () => {
    const parsed = parseQuizBlock(BLOCK.replace(/```js[\s\S]*?```\n/, ""));
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty("code");
  });

  it("keeps a multi-line explanation whole, including its code and field-like lines", () => {
    const explanation = "It keeps a reference.\n\nQuestion: why?\n```js\nCorrect: A\n```\nSo it sees 7.";
    const parsed = parseQuizBlock(BLOCK.replace(/Explanation: .*/, `Explanation: ${explanation}`));
    expect(parsed?.explanation).toBe(explanation);
    expect(parsed?.correct).toBe(1);
  });

  it.each(["Correct: B)", "**Correct:** B", "**Correct**: B", "Correct: **B**", "Correct: b"])(
    "reads %s as B",
    (line) => {
      expect(parseQuizBlock(withLine("Correct: B", line))?.correct).toBe(1);
    },
  );

  it.each(["Topic", "Difficulty", "Skills", "Question", "Options", "Explanation", "Correct"])(
    "returns null without a %s line",
    (field) => {
      expect(parseQuizBlock(BLOCK.replace(new RegExp(`^${field}:.*\n`, "m"), ""))).toBeNull();
    },
  );

  it.each([
    ["a fifth option", "- D) It throws a `ReferenceError`", "- D) It throws\n- E) Nothing"],
    ["only three options", "- D) It throws a `ReferenceError`\n", ""],
    ["Correct: E", "Correct: B", "Correct: E"],
    ["two correct letters", "Correct: B", "Correct: A and B"],
  ])("returns null for %s", (_, from, to) => {
    expect(parseQuizBlock(withLine(from, to))).toBeNull();
  });
});
