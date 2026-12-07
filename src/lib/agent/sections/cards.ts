import type {
  Card,
  SectionBlock,
  SectionBody,
} from "@/models/agentSections.model";
import { findPairs } from "./pairs";
import {
  isList,
  listItems,
  mergeProse,
  sliceBlock,
  topBlocks,
} from "./inline";

const TITLE = /^\*\*(.+?)\*\*\s*[:.—–-]?\s*/;

export function cardOf(content: string): Card {
  const m = TITLE.exec(content);
  const title = m ? m[1].replace(/:$/, "").trim() : null;
  const markdown = m ? content.slice(m[0].length).trim() : content.trim();
  return { title, markdown, pairs: findPairs(markdown) };
}

export function parseCards(body: SectionBody): SectionBlock[] | null {
  const blocks = topBlocks(body.tokens);
  if (blocks.filter(isList).length !== 1) return null;
  const out: SectionBlock[] = [];
  for (const block of blocks) {
    if (!isList(block)) {
      out.push({ type: "prose", markdown: sliceBlock(body, block) });
      continue;
    }
    const items = listItems(block);
    if (!items) return null;
    out.push({ type: "cards", cards: items.map((i) => cardOf(i.content)) });
  }
  return mergeProse(out);
}
