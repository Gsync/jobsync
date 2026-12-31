import type { UIMessage } from "ai";
import { finishStoppedQuiz } from "@/lib/quiz/finishStopped";
import type { QuizQuestion } from "@/models/quiz.model";

const question = (n: number): QuizQuestion => ({
  question: `Question number ${n}?`,
  options: ["a", "b", "c", "d"],
  correct: 1,
  explanation: "Because.",
  topic: "Topic",
  difficulty: "Easy",
  skills: ["Skill"],
});
const quizPart = (id: string, count: number) => ({
  type: "data-quiz",
  id,
  data: {
    job: { id: "j1", title: "Engineer", company: "Acme" },
    target: 10,
    questions: Array.from({ length: count }, (_, i) => question(i)),
  },
});
const call = (toolCallId: string, extra: object = {}) =>
  ({ type: "tool-start_quiz", toolCallId, state: "input-available", input: {}, ...extra });
const message = (...parts: unknown[]) => ({ id: "a1", role: "assistant", parts }) as UIMessage;

const finished = (count: number) => ({
  state: "output-available",
  output: {
    status: "ok", jobTitle: "Engineer", company: "Acme", questionCount: count, requested: 10, stopped: true,
  },
});
const failed = (jobTitle: string) => ({
  state: "output-available",
  output: { status: "generation_failed", jobTitle, reason: "Stopped before any question arrived." },
});

describe("finishStoppedQuiz", () => {
  it("finishes a stopped quiz with the questions that arrived", () => {
    const stopped = message(call("c1"), quizPart("c1", 4));
    expect(finishStoppedQuiz(stopped)).toEqual(message(call("c1", finished(4)), quizPart("c1", 4)));
    expect(stopped.parts[0]).toMatchObject({ state: "input-available" });
  });

  it.each([
    ["the job was known", [quizPart("c1", 0)], "Engineer"],
    ["the job was not loaded yet", [], ""],
  ])("fails it when no question arrived and %s", (_, parts, jobTitle) => {
    expect(finishStoppedQuiz(message(call("c1"), ...parts)).parts[0]).toEqual(call("c1", failed(jobTitle)));
  });

  it("gives a call stopped before its input arrived an empty input", () => {
    const early = message(call("c1", { state: "input-streaming", input: undefined }));
    expect(finishStoppedQuiz(early).parts[0]).toEqual(call("c1", failed("")));
  });

  it("finishes only the call without a result", () => {
    const done = call("c1", { state: "output-available", output: { status: "no_job" } });
    const { parts } = finishStoppedQuiz(message(done, call("c2"), quizPart("c2", 1)));
    expect(parts[0]).toBe(done);
    expect(parts[1]).toEqual(call("c2", finished(1)));
  });

  it.each([
    ["a finished quiz", message(call("c1", { state: "output-available", output: { status: "no_job" } }))],
    ["a quiz that errored", message(call("c1", { state: "output-error", errorText: "x" }))],
    ["another stopped tool", message(call("c1", { type: "tool-match_job" }))],
    ["plain text", message({ type: "text", text: "hi" })],
  ])("returns %s unchanged", (_, other) => {
    expect(finishStoppedQuiz(other)).toBe(other);
  });
});
