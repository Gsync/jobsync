import type {
  Pair,
  PairLine,
  SectionBlock,
  SectionBody,
} from "@/models/agentSections.model";
import {
  isList,
  isParagraph,
  listItems,
  mergeProse,
  sliceBlock,
  topBlocks,
} from "./inline";

type Options = { plain?: boolean };

const QUOTED = /[“"]([^”"]+)[”"]\s*(?:→|->)\s*[“"]([^”"]+)[”"]/g;
const STRIKE = /~~(.+?)~~\s*(?:→|->)?\s*([^.;,~\n]+)/g;
const ARROW = /→|->/g;
const PLAIN_MAX_WORDS = 6;

function words(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

function collect(text: string, re: RegExp): { pairs: Pair[]; rest: string } {
  const pairs: Pair[] = [];
  const rest = text.replace(re, (_m, before: string, after: string) => {
    const b = before.trim();
    const a = after.trim();
    if (!b || !a) return _m;
    pairs.push({ before: b, after: a });
    return " ";
  });
  return { pairs, rest };
}

function tidy(rest: string): string {
  return rest.replace(/\s+/g, " ").replace(/^[\s.,;]+|[\s.,;]+$/g, "");
}

function plainPair(text: string): PairLine | null {
  const arrows = text.match(ARROW) ?? [];
  if (arrows.length !== 1) return null;
  const [before, after] = text.split(ARROW).map((s) => s.trim().replace(/[.]$/, ""));
  if (!before || !after) return null;
  if (words(before) > PLAIN_MAX_WORDS || words(after) > PLAIN_MAX_WORDS) {
    return null;
  }
  return { pairs: [{ before, after }], rest: "" };
}

export function findPairs(text: string, options?: Options): PairLine | null {
  const quoted = collect(text, QUOTED);
  const strike = collect(quoted.rest, STRIKE);
  const pairs = [...quoted.pairs, ...strike.pairs];
  if (pairs.length > 0) return { pairs, rest: tidy(strike.rest) };
  return options?.plain ? plainPair(text.trim()) : null;
}

function lineBlock(
  markdown: string,
  options?: Options,
  bullet = false,
): SectionBlock {
  const line = findPairs(markdown, options);
  if (line) return { type: "pairs", line };
  return { type: "prose", markdown: bullet ? `- ${markdown}` : markdown };
}

export function parsePairs(
  body: SectionBody,
  options?: Options,
): SectionBlock[] | null {
  const out: SectionBlock[] = [];
  for (const block of topBlocks(body.tokens)) {
    const items = isList(block) ? listItems(block) : null;
    if (items) {
      items.forEach((i) => out.push(lineBlock(i.content, options, true)));
    } else if (isParagraph(block)) {
      block[1].content
        .split("\n")
        .forEach((l) => out.push(lineBlock(l, options)));
    } else {
      out.push({ type: "prose", markdown: sliceBlock(body, block) });
    }
  }
  if (!out.some((b) => b.type === "pairs")) return null;
  return mergeProse(out);
}

export type PairPart = { text: string; strike: boolean };

export function stripMarks(text: string): string {
  return text.replace(/\*+/g, "");
}

const RESPELL_PREFIX = 4;

function bare(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, "");
}

function respells(word: string, targets: string[]): boolean {
  const w = bare(word);
  if (w.length < RESPELL_PREFIX) return false;
  return targets.some(
    (t) => t !== w && t.slice(0, RESPELL_PREFIX) === w.slice(0, RESPELL_PREFIX),
  );
}

function joinParts(parts: PairPart[]): PairPart[] {
  return parts.reduce<PairPart[]>((out, p) => {
    const last = out[out.length - 1];
    if (last?.strike === p.strike) return [...out.slice(0, -1), { ...last, text: last.text + p.text }];
    return [...out, p];
  }, []);
}

// Without bold, a short replacement strikes only the words it respells
function respeltParts(before: string, after: string): PairPart[] {
  const whole = [{ text: before, strike: true }];
  const targets = after.split(/\s+/).filter(Boolean).map(bare);
  const tokens = before.split(/(\s+)/);
  const words = tokens.filter((t) => t.trim());
  if (targets.length >= words.length) return whole;
  const parts = tokens.map((text) => ({ text, strike: !!text.trim() && respells(text, targets) }));
  return parts.some((p) => p.strike) ? joinParts(parts) : whole;
}

// A bolded span marks the wrong words; else respelt words or the whole text
export function pairParts(before: string, after: string): PairPart[] {
  const parts = before.split(/\*\*(.+?)\*\*/);
  if (parts.length === 1) return respeltParts(stripMarks(before), stripMarks(after));
  return parts
    .map((text, i) => ({ text: stripMarks(text), strike: i % 2 === 1 }))
    .filter((p) => p.text);
}
