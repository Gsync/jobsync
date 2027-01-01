import { describe, it, expect } from "vitest";
import { createQuizCollector } from "@/lib/quiz/stream";

const OPTIONS = ["first", "second", "third", "fourth"];

const block = (question: string, options = OPTIONS) => `### Question
Topic: Testing
Difficulty: Easy
Skills: Testing
Question: ${question}
Options:
${options.map((option, i) => `- ${"ABCDE"[i]}) ${option}`).join("\n")}
Explanation: It follows from the definition.
Correct: B
`;

const collector = (over: Partial<Parameters<typeof createQuizCollector>[0]> = {}) =>
  createQuizCollector({ target: 10, asked: [], ...over });

const texts = (questions: readonly { question: string }[]) => questions.map((q) => q.question);

describe("createQuizCollector", () => {
  it("drops a bad block between two good ones", () => {
    const quiz = collector();
    quiz.push(block("What is one?") + block("What is two?", [...OPTIONS, "fifth"]) + block("What is three?"));
    expect(texts(quiz.accepted)).toEqual(["What is one?", "What is three?"]);
    expect(quiz.dropped).toHaveLength(1);
  });

  it("returns each question once, as it completes", () => {
    const quiz = collector();
    const returned: string[][] = [];
    for (const char of block("What is one?") + block("What is two?")) {
      const accepted = quiz.push(char);
      if (accepted.length) returned.push(texts(accepted));
    }
    expect(returned).toEqual([["What is one?"], ["What is two?"]]);
    expect(quiz.end()).toEqual([]);
  });

  it("accepts nothing past the target", () => {
    const quiz = collector({ target: 1 });
    expect(texts(quiz.push(block("What is one?") + block("What is two?")))).toEqual(["What is one?"]);
    expect(quiz.push(block("What is three?"))).toEqual([]);
    expect(quiz.accepted).toHaveLength(1);
    expect(quiz.dropped).toEqual([]);
  });

  it("accepts a last block without a newline only when the call finished", () => {
    const quiz = collector();
    expect(quiz.push(block("What is one?").trimEnd())).toEqual([]);
    expect(texts(quiz.end())).toEqual(["What is one?"]);
  });

  it("never joins a cut-off tail to the first question of the next call", () => {
    const quiz = collector();
    const cut = block("What is one?");
    quiz.push(cut.slice(0, cut.indexOf("- C)")));
    quiz.startCall();
    quiz.push(block("What is two?"));
    expect(texts(quiz.accepted)).toEqual(["What is two?"]);
    expect(quiz.dropped).toEqual(["unfinished block"]);
  });

  it("drops a repeat of an earlier quiz, of this call and of the call before", () => {
    const quiz = collector({ asked: ["What is zero?"] });
    quiz.push(block("What is ZERO?") + block("What is one?") + block("What is one"));
    quiz.startCall();
    quiz.push(block("what is one?") + block("What is two?"));
    expect(texts(quiz.accepted)).toEqual(["What is one?", "What is two?"]);
    expect(quiz.dropped).toHaveLength(3);
  });

  it("ignores a <think> block split across pushes", () => {
    const quiz = collector();
    for (const char of `<think>\n${block("What is a draft?")}</think>\n${block("What is one?")}`) quiz.push(char);
    expect(texts(quiz.accepted)).toEqual(["What is one?"]);
  });

  it("ignores a <think> block that never closes", () => {
    const quiz = collector();
    quiz.push(`${block("What is one?")}<think>\n${block("What is a draft?")}`);
    quiz.end();
    expect(texts(quiz.accepted)).toEqual(["What is one?"]);
  });

  it("shuffles the options and keeps correct on the same text", () => {
    const quiz = collector({ random: () => 0 });
    const [question] = quiz.push(block("What is one?"));
    expect(question.options).not.toEqual(OPTIONS);
    expect([...question.options].sort()).toEqual([...OPTIONS].sort());
    expect(question.options[question.correct]).toBe("second");
  });

  it("can put the correct option in every position", () => {
    const positions = new Set<number>();
    for (let i = 0; i < 200; i++) positions.add(collector().push(block("What is one?"))[0].correct);
    expect([...positions].sort()).toEqual([0, 1, 2, 3]);
  });
});
