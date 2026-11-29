import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { heldAfterSilence, unresolvedHeld, type HeldItem } from "@/components/agent/agent-chat-messages/heldQuestions";
import { buildHeldSubmission, inputsForPick } from "@/components/agent/agent-chat-messages/heldQuestionPicks";
import type { SaveQuestionInput, SaveQuestionResult } from "@/models/question.model";

const candidates = ["t", "u"].map(id => ({
  id, question: "Saved " + id, score: 0.8, canReplace: true, hasAnswer: true,
}));
const held: HeldItem = { index: 1, status: "similar", question: "Why Postgres?", candidates, hasIncomingAnswer: true };
const copies = [
  { question: "Why Postgres?", answer: "Transactions", tags: ["db"] },
  { question: "why Postgres!", answer: "Indexes", tags: ["sql"] },
];
const inputs: SaveQuestionInput[] = copies.map(copy => ({
  ...copy, mergeInto: { questionId: "old", mode: "replace" }, notSameAs: ["old"],
}));
const entry = { held, inputs };
const skip = { kind: "skip" } as const;

function call(questions: SaveQuestionInput[] | undefined, ...items: SaveQuestionResult[]): UIMessage["parts"][number] {
  return { type: "tool-add_question", toolCallId: "call", state: "output-available", input: { questions }, output: { items } };
}

describe("held question choices", () => {
  it("recovers repeats from the winning call, including after prose and a reworded resolution", () => {
    const winning = [{ ...inputs[0], question: "Why Post\u0000gres?" }, inputs[1]];
    const other: HeldItem = { index: 2, question: "Other?", status: "exists", existing: { ...candidates[0], id: "other" } };
    const reworded = { question: "Reworded", mergeInto: { questionId: "other", mode: "append" } } as const;
    const message: UIMessage = { role: "assistant", id: "a", parts: [
      call([{ question: held.question, answer: "old" }, { question: other.question }], held, other),
      call(winning, held, { question: winning[1].question, index: 2, status: "repeat", of: 1 }),
      { type: "text", text: "How should I save it?" },
      call([reworded], { ...reworded, index: 1, status: "merged", savedQuestion: "Other?", hadAnswer: true,
        mode: "append", tags: [], droppedTags: [] }),
    ] };
    expect(unresolvedHeld(message)).toEqual({ waiting: [{ held, inputs: winning }], changed: new Set(["other"]) });
    expect(heldAfterSilence(message)).toBeUndefined();
  });

  it("keeps the directive on the held copy when an earlier duplicate was invalid", () => {
    const invalid = { question: held.question, answer: "x".repeat(50000) };
    const message: UIMessage = { role: "assistant", id: "a", parts: [
      call([invalid, ...copies], { index: 1, question: held.question, status: "invalid", error: "answer too long" },
        { ...held, index: 2 }, { index: 3, question: copies[1].question, status: "repeat", of: 2 }),
    ] };
    const [source] = unresolvedHeld(message)!.waiting;
    expect(source.inputs.map(input => input.answer?.length)).toEqual(copies.map(copy => copy.answer.length));
    expect(inputsForPick(source, { kind: "new" })).toEqual([{ ...copies[0], notSameAs: ["t", "u"] }, copies[1]]);
  });

  it("preserves silent fallback when the source input is unavailable", () => {
    const message: UIMessage = { role: "assistant", id: "a", parts: [call(undefined, held)] };
    expect(unresolvedHeld(message)?.waiting).toEqual([{ held, inputs: [] }]);
    expect(heldAfterSilence(message)?.waiting).toEqual([held]);
  });

  it("replaces stale directives on the first copy and strips them from repeats", () => {
    const before = structuredClone(entry);
    for (const mode of ["append", "replace"] as const) {
      const mergeInto = { questionId: "t", mode };
      expect(inputsForPick(entry, { kind: "merge", ...mergeInto })).toEqual([{ ...copies[0], mergeInto }, copies[1]]);
    }
    expect(inputsForPick(entry, { kind: "new" })).toEqual([{ ...copies[0], notSameAs: ["t", "u"] }, copies[1]]);
    expect(inputsForPick(entry, skip)).toEqual([]);
    expect(entry).toEqual(before);
  });

  it("keeps groups in pick order and names merge targets and skipped questions", () => {
    const second = { held: { ...held, question: "Second?" }, inputs: [{ question: "Second?", answer: "Second answer" }] };
    const merge = { kind: "merge", questionId: "t" } as const;
    const skipped = ["X", "Y"].map(question => ({ entry: { held: { ...held, question }, inputs: [{ question }] }, pick: skip }));
    expect(buildHeldSubmission([
      { entry: second, pick: { ...merge, mode: "replace" } }, ...skipped,
      { entry, pick: { ...merge, mode: "append" } },
    ])).toEqual({
      questions: [{ ...second.inputs[0], mergeInto: { questionId: "t", mode: "replace" } },
        { ...copies[0], mergeInto: { questionId: "t", mode: "append" } }, copies[1]],
      skipped: ["X", "Y"],
      text: 'Replace the answer for “Saved t” with the answer for “Second?”\nSkip “X”\nSkip “Y”\nAppend the answer for “Why Postgres?” to “Saved t”',
    });
  });
});
