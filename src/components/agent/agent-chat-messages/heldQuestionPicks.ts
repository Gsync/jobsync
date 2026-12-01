import type { QuestionMergeMode, SaveQuestionInput } from "@/models/question.model";
import type { HeldItem, HeldSource } from "./heldQuestions";

export type HeldPick =
  | { kind: "skip" | "new" }
  | { kind: "merge"; questionId: string; mode: QuestionMergeMode };

function targets(held: HeldItem) {
  return held.status === "exists" ? [held.existing] : held.candidates;
}

export function inputsForPick(entry: HeldSource, pick: HeldPick): SaveQuestionInput[] {
  if (pick.kind === "skip") return [];
  const directive = pick.kind === "merge"
    ? { mergeInto: { questionId: pick.questionId, mode: pick.mode } }
    : { notSameAs: targets(entry.held).map(target => target.id) };
  return entry.inputs.map(({ question, answer, tags }, index) => ({
    question,
    ...(answer !== undefined && { answer }),
    ...(tags && { tags: [...tags] }),
    ...(index === 0 && directive),
  }));
}

function decisionText(held: HeldItem, pick: HeldPick): string {
  const question = `“${held.question}”`;
  if (pick.kind === "merge") {
    const target = targets(held).find(target => target.id === pick.questionId);
    if (!target) throw new Error("Merge target missing from held question");
    return pick.mode === "replace"
      ? `Replace the answer for “${target.question}” with the answer for ${question}`
      : `Append the answer for ${question} to “${target.question}”`;
  }
  return pick.kind === "skip" ? `Skip ${question}` : `Save ${question} as new`;
}

export function buildHeldSubmission(picks: readonly { entry: HeldSource; pick: HeldPick }[]) {
  return {
    text: picks.map(({ entry, pick }) => decisionText(entry.held, pick)).join("\n"),
    questions: picks.flatMap(({ entry, pick }) => inputsForPick(entry, pick)),
    skipped: picks.filter(({ pick }) => pick.kind === "skip").map(({ entry }) => entry.held.question),
  };
}
