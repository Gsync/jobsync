import type {
  GroupItem,
  LabelRule,
  MdToken,
} from "@/models/agentSections.model";
import { findPairs } from "./pairs";
import { chipsFit } from "./chips";
import { findLabel, labelText } from "./labels";
import { inlineText, plainOf } from "./inline";

export type LabelLine = { rule: LabelRule; label: string; rest: string };

const LEAD = /^(?:\*\*([^*\n]+?)\*\*:?|([^:*\n]{1,40}):)\s*/;
const BOUNDARY = /[.;]\s+/g;
const QUOTED = /[“"][^”"]*[”"]/g;
const NONE_ITEM = /^(none|n\/a|-)\.?$/i;

export function readLabel(
  line: string,
  rules: readonly LabelRule[],
): LabelLine | null {
  const m = LEAD.exec(line);
  if (!m) return null;
  const candidate = m[1] ?? m[2];
  const rule = findLabel(candidate, rules);
  if (!rule) return null;
  return { rule, label: labelText(candidate), rest: line.slice(m[0].length) };
}

// A line may carry several labels: "A: x. B: y"
export function splitLabels(
  line: string,
  rules: readonly LabelRule[],
): LabelLine[] | null {
  const first = readLabel(line, rules);
  if (!first) return null;
  BOUNDARY.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BOUNDARY.exec(first.rest))) {
    const tail = first.rest.slice(m.index + m[0].length);
    const more = splitLabels(tail, rules);
    if (!more) continue;
    return [{ ...first, rest: first.rest.slice(0, m.index) }, ...more];
  }
  return [first];
}

// Commas inside parentheses stay: "AWS (EKS, RDS)"
function splitList(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function makeItem(markdown: string, plain?: boolean): GroupItem {
  return {
    text: plainOf(markdown),
    markdown,
    pairs: findPairs(markdown, { plain }),
  };
}

function remainderItems(rest: string): string[] {
  const text = rest.trim();
  if (!text) return [];
  const quoted = text.match(QUOTED) ?? [];
  if (quoted.length === 0) return splitList(text.replace(/\.$/, ""));
  const left = text
    .replace(QUOTED, "")
    .replace(/\band\b|[,;\s]/g, "")
    .replace(/\.$/, "");
  return left === "" ? quoted : [text];
}

// A sentence is not a phrase list: keep it whole instead of cutting at commas
function keepSentence(rest: string, parts: string[]): string[] {
  const phrases = parts.map((p) => ({ text: p }));
  const sentence = parts.length > 1 && !chipsFit(phrases);
  return sentence && !rest.match(QUOTED) ? [rest.trim()] : parts;
}

export function itemsOf(
  rest: string,
  plain?: boolean,
  sentences?: boolean,
): GroupItem[] {
  const parts = remainderItems(rest);
  const kept = sentences ? keepSentence(rest, parts) : parts;
  const items = kept.map((m) => makeItem(m, plain));
  const none = items.length === 1 && NONE_ITEM.test(items[0].text);
  return none ? [] : items;
}

export function itemsOfList(
  inlines: MdToken[],
  plain?: boolean,
): GroupItem[] {
  const items = inlines.map((i) => ({
    text: inlineText(i).trim(),
    markdown: i.content,
    pairs: findPairs(i.content, { plain }),
  }));
  const none = items.length === 1 && NONE_ITEM.test(items[0].text);
  return none ? [] : items;
}

export type Paragraph =
  | { kind: "prose" }
  | { kind: "invalid" }
  | { kind: "labels"; lines: LabelLine[] };

// First line decides; later non-label lines are soft wraps
export function readParagraph(
  content: string,
  rules: readonly LabelRule[],
): Paragraph {
  const lines = content.split("\n");
  const first = splitLabels(lines[0], rules);
  if (!first) {
    const later = lines.slice(1).some((l) => readLabel(l, rules));
    return later ? { kind: "invalid" } : { kind: "prose" };
  }
  const out = [...first];
  for (const line of lines.slice(1)) {
    const more = splitLabels(line, rules);
    if (more) {
      out.push(...more);
      continue;
    }
    const last = out[out.length - 1];
    out[out.length - 1] = { ...last, rest: `${last.rest} ${line.trim()}` };
  }
  return { kind: "labels", lines: out };
}
