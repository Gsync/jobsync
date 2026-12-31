import type { UIMessage } from "ai";
import { keepNewerProgress } from "@/lib/quiz/merge";
import { quizProgressOf } from "@/lib/quiz/parts";
import type { QuizProgress } from "@/models/quiz.model";

const progress = (rev: number): QuizProgress => ({
  rev, phase: "question", answers: [], total: 10, missed: [], unticked: [],
});
const part = (id: string, data: unknown) => ({ type: "data-quiz-progress", id, data });
const text = { type: "text", text: "hi" };
const message = (id: string, ...parts: unknown[]) => ({ id, role: "assistant", parts }) as UIMessage;
const revOf = (messages: UIMessage[], index = 0, call = "c1") => quizProgressOf(messages[index], call)?.rev;

describe("keepNewerProgress", () => {
  it("copies stored progress into a message that has none", () => {
    const merged = keepNewerProgress([message("a1", text)], [message("a1", part("c1", progress(3)))]);
    expect(merged).toEqual([message("a1", text, part("c1", progress(3)))]);
  });

  it("keeps whichever progress has the higher rev", () => {
    const at = (rev: number) => [message("a1", part("c1", progress(rev)), text)];
    expect(keepNewerProgress(at(5), at(6))).toEqual(at(6));
    const newer = at(7);
    expect(keepNewerProgress(newer, at(6))).toEqual(at(7));
    expect(keepNewerProgress(newer, at(7))[0]).toBe(newer[0]);
  });

  it("matches each quiz in a message by its own tool call", () => {
    const next = [message("a1", part("c1", progress(1)), part("c2", progress(9)))];
    const stored = [message("a1", part("c1", progress(4)), part("c2", progress(2)))];
    const merged = keepNewerProgress(next, stored);
    expect([revOf(merged, 0, "c1"), revOf(merged, 0, "c2")]).toEqual([4, 9]);
  });

  it("never adds or removes a message", () => {
    const next = [message("a2", text), message("a3", text)];
    const stored = [message("a1", part("c1", progress(3))), message("a2", text)];
    expect(keepNewerProgress(next, stored)).toEqual(next);
  });

  it("does not let malformed stored progress win", () => {
    const next = [message("a1", part("c1", progress(2)))];
    expect(keepNewerProgress(next, [message("a1", part("c1", { rev: 99 }))])).toEqual(next);
  });

  it("changes neither input", () => {
    const next = [message("a1", part("c1", progress(1)))];
    const stored = [message("a1", part("c1", progress(2)))];
    const before = structuredClone([next, stored]);
    keepNewerProgress(next, stored);
    expect([next, stored]).toEqual(before);
  });
});
