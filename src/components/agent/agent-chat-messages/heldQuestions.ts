import type { UIMessage } from "ai";
import { sanitizeString } from "@/lib/postgresText";
import { mergeChoices } from "@/lib/questions/choices";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import type { AgentAddQuestionResult } from "@/models/agent.model";
import type { SaveQuestionInput, SaveQuestionResult } from "@/models/question.model";

export type HeldItem = Extract<SaveQuestionResult, { status: "exists" | "similar" }>;

export type HeldSource = { held: HeldItem; inputs: SaveQuestionInput[] };

// Questions still waiting after the turn, and targets a merge in it changed
export type HeldOutcome = { waiting: HeldItem[]; changed: ReadonlySet<string> };

type Part = UIMessage["parts"][number];
type State = { waiting: Map<string, HeldSource>; changed: Set<string>; explained: Set<string> };

const RESOLVED: ReadonlySet<SaveQuestionResult["status"]> = new Set(["saved", "merged", "skipped"]);

function targetIds(held: HeldItem): string[] {
  return held.status === "exists" ? [held.existing.id] : held.candidates.map((c) => c.id);
}

// A reworded re-call matches by target; all owners drop, none misreported
function releaseTarget(state: State, target: string) {
  const owners = [...state.waiting].filter(([, { held }]) => targetIds(held).includes(target));
  for (const [key] of owners) state.waiting.delete(key);
}

function applyItem(state: State, item: SaveQuestionResult, inputs: SaveQuestionInput[]) {
  const key = normalizeQuestionText(item.question);
  const matches = (input: SaveQuestionInput) => normalizeQuestionText(sanitizeString(input.question)) === key;
  if (item.status === "exists" || item.status === "similar") {
    state.waiting.set(key, { held: item, inputs: inputs.filter(matches) });
    state.explained.delete(key);
    return;
  }
  if (!RESOLVED.has(item.status)) return;
  const input = inputs.find(matches);
  const target = input?.mergeInto?.questionId;
  if (item.status === "merged" && target) state.changed.add(target);
  if (state.waiting.delete(key)) return;
  for (const id of target ? [target] : input?.notSameAs ?? []) releaseTarget(state, id);
}

function addQuestionResults(part: Part): { items: SaveQuestionResult[]; inputs: SaveQuestionInput[] } | undefined {
  if (part.type !== "tool-add_question" || part.state !== "output-available") return;
  const output = part.output as AgentAddQuestionResult | undefined;
  if (!output?.items) return;
  const inputs = (part.input as { questions?: SaveQuestionInput[] } | undefined)?.questions ?? [];
  // prepareQuestions rejects invalid copies before folding repeats.
  const invalid = new Set(output.items.filter(item => item.status === "invalid").map(item => item.index));
  return { items: output.items, inputs: inputs.filter((_, index) => !invalid.has(index + 1)) };
}

function applyPart(state: State, part: Part) {
  if (part.type === "text" && part.text.trim().length > 0) {
    for (const key of state.waiting.keys()) state.explained.add(key);
    return;
  }
  const results = addQuestionResults(part);
  if (!results) return;
  for (const item of results.items) applyItem(state, item, results.inputs);
}

function scanHeld(message: UIMessage): State {
  const state: State = { waiting: new Map(), changed: new Set(), explained: new Set() };
  for (const part of message.parts) applyPart(state, part);
  return state;
}

export function unresolvedHeld(message: UIMessage): { waiting: HeldSource[]; changed: ReadonlySet<string> } | undefined {
  const { waiting, changed } = scanHeld(message);
  if (waiting.size) return { waiting: [...waiting.values()], changed };
}

// Held questions in one assistant turn that no visible text followed
export function heldAfterSilence(message: UIMessage): HeldOutcome | undefined {
  const state = scanHeld(message);
  const silent = [...state.waiting].filter(([key]) => !state.explained.has(key)).map(([, { held }]) => held);
  if (silent.length === 0) return;
  return { waiting: silent, changed: state.changed };
}

// Older transcripts lack these facts; their choices are not guessed
export function hasCapabilities(held: HeldItem): boolean {
  if (held.status === "exists") return typeof held.existing.canReplace === "boolean";
  return typeof held.hasIncomingAnswer === "boolean" &&
    held.candidates.every((c) => typeof c.canReplace === "boolean");
}

export function targetChoices(
  target: { id: string; hasAnswer: boolean; canReplace?: boolean },
  changed: ReadonlySet<string>,
): string[] {
  if (changed.has(target.id)) return ["add your answer to the saved question"];
  return mergeChoices(target);
}
