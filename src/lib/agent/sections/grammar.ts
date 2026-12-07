import type { SectionBlock, SectionBody } from "@/models/agentSections.model";
import { cardOf } from "./cards";
import { findPairs } from "./pairs";
import {
  isList,
  isParagraph,
  listItems,
  mergeProse,
  sliceBlock,
  topBlocks,
} from "./inline";

const LABEL = /^[*_]*([a-z]+)[*_]*\s*:\s*[*_]*\s*/i;
const BEFORE = new Set(["current", "original", "before"]);
const AFTER = new Set(["suggested", "corrected", "correction", "after"]);

function labelled(content: string): { label: string; text: string } | null {
  const m = LABEL.exec(content);
  if (!m) return null;
  const text = content.slice(m[0].length).trim().replace(/^[“"]|[”"]$/g, "");
  return { label: m[1].toLowerCase(), text };
}

// A titled bullet is a card; an untitled one a pair row or a plain bullet
function itemBlock(content: string): SectionBlock {
  const card = cardOf(content);
  const pairs = card.pairs ?? findPairs(card.markdown, { plain: true });
  if (card.title) return { type: "cards", cards: [{ ...card, pairs }] };
  if (pairs) return { type: "pairs", line: pairs };
  return { type: "prose", markdown: `- ${content}` };
}

function lineBlock(line: string): SectionBlock {
  const pairs = findPairs(line, { plain: true });
  return pairs ? { type: "pairs", line: pairs } : { type: "prose", markdown: line };
}

// Current/Suggested on consecutive bullets is one pair
function listBlocks(contents: string[]): SectionBlock[] {
  const out: SectionBlock[] = [];
  for (let i = 0; i < contents.length; i++) {
    const before = labelled(contents[i]);
    const after = i + 1 < contents.length ? labelled(contents[i + 1]) : null;
    if (before && after && BEFORE.has(before.label) && AFTER.has(after.label)) {
      const pair = { before: before.text, after: after.text };
      out.push({ type: "pairs", line: { pairs: [pair], rest: "" } });
      i++;
      continue;
    }
    const block = itemBlock(contents[i]);
    const prev = out[out.length - 1];
    if (prev?.type === "cards" && block.type === "cards") prev.cards.push(...block.cards);
    else out.push(block);
  }
  return out;
}

export function parseGrammar(body: SectionBody): SectionBlock[] | null {
  const out: SectionBlock[] = [];
  for (const block of topBlocks(body.tokens)) {
    const items = isList(block) ? listItems(block) : null;
    if (items) out.push(...listBlocks(items.map((i) => i.content)));
    else if (isParagraph(block)) out.push(...block[1].content.split("\n").map(lineBlock));
    else out.push({ type: "prose", markdown: sliceBlock(body, block) });
  }
  if (out.every((b) => b.type === "prose")) return null;
  return mergeProse(out);
}
