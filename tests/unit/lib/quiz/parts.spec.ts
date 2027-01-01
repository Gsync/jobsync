import type { UIMessage } from "ai";
import { askedQuestions, quizPartOf, quizProgressOf } from "@/lib/quiz/parts";
import type { QuizPartData, QuizProgress, QuizQuestion } from "@/models/quiz.model";

const question = (text: string): QuizQuestion => ({
  question: text, options: ["a", "b", "c", "d"], correct: 1, explanation: "Because.",
  topic: "Testing", difficulty: "Easy", skills: ["Testing"],
});
const quiz = (jobId: string, ...texts: string[]): QuizPartData => ({
  job: { id: jobId, title: "Engineer", company: "Acme" }, target: 10, questions: texts.map(question),
});
const progress: QuizProgress = { rev: 3, phase: "question", answers: [{ q: 0, pick: 2 }], total: 10, missed: [0], unticked: [] };

const quizPart = (id: string, data: unknown) => ({ type: "data-quiz", id, data });
const message = (...parts: unknown[]) => ({ id: "a1", role: "assistant", parts }) as UIMessage;

describe("quizPartOf and quizProgressOf", () => {
  const both = message(
    quizPart("c1", quiz("job-1", "What is one?")),
    { type: "data-quiz-progress", id: "c1", data: progress },
    quizPart("c2", quiz("job-2", "What is two?")),
  );

  it("find the part of their own tool call", () => {
    expect(quizPartOf(both, "c2")?.job.id).toBe("job-2");
    expect(quizProgressOf(both, "c1")).toEqual(progress);
  });

  it("return the stored object itself, so a card is not redrawn for nothing", () => {
    expect(quizPartOf(both, "c1")).toBe(quizPartOf(both, "c1"));
  });

  it("return undefined when there is none", () => {
    expect(quizPartOf(both, "c3")).toBeUndefined();
    expect(quizProgressOf(both, "c2")).toBeUndefined();
  });

  it("skip a malformed part instead of throwing", () => {
    expect(quizPartOf(message(quizPart("c1", { job: { id: "job-1" } })), "c1")).toBeUndefined();
    expect(quizProgressOf(message({ type: "data-quiz-progress", id: "c1", data: { rev: "3" } }), "c1")).toBeUndefined();
  });
});

describe("quizProgressOf with progress that doesn't fit its quiz", () => {
  const read = (over: object) => quizProgressOf(message(
    quizPart("c1", quiz("job-1", "What is one?", "What is two?")),
    { type: "data-quiz-progress", id: "c1", data: { ...progress, ...over } },
  ), "c1");

  it.each([
    ["feedback with no answers", { phase: "feedback", answers: [] }],
    ["an answer to a question past the end", { answers: [{ q: 2, pick: 0 }] }],
    ["an answer past the last option", { answers: [{ q: 0, pick: 4 }] }],
    ["a pick past the last option", { pick: 4 }],
    ["a round past the end", { answers: [], round: [2] }],
    ["more answers than the round asks", { round: [0], answers: [{ q: 0, pick: 1 }, { q: 0, pick: 1 }] }],
    ["a miss past the end", { missed: [2] }],
  ])("ignores %s", (_label, over) => {
    expect(read(over)).toBeUndefined();
  });

  it("keeps a finished retry round", () => {
    expect(read({ phase: "results", round: [1], answers: [{ q: 1, pick: 3 }], missed: [1], unticked: [1] })).toBeDefined();
  });
});

describe("askedQuestions", () => {
  it("collects every question of that job's quizzes in the chat", () => {
    expect(askedQuestions([
      message(quizPart("c1", quiz("job-1", "What is one?", "What is two?"))),
      { id: "u1", role: "user", parts: [{ type: "text", text: "5 more" }] },
      message(quizPart("c2", quiz("job-1", "What is three?"))),
    ], "job-1")).toEqual(["What is one?", "What is two?", "What is three?"]);
  });

  it("ignores another job's quiz", () => {
    expect(askedQuestions([message(quizPart("c1", quiz("job-2", "What is one?")))], "job-1")).toEqual([]);
  });

  it.each([
    ["no data", undefined], ["null", null], ["a string", "quiz"], ["no job", { target: 10, questions: [] }],
    ["questions that are not a list", { ...quiz("job-1"), questions: "What is one?" }],
    ["a question without text", { ...quiz("job-1"), questions: [{ options: [] }] }],
  ])("skips a part with %s", (_label, data) => {
    const good = quizPart("c2", quiz("job-1", "What is two?"));
    expect(askedQuestions([message(quizPart("c1", data), good)], "job-1")).toEqual(["What is two?"]);
  });
});
