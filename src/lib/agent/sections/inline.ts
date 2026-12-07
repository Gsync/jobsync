import { parseAgentMarkdown } from "@/lib/agent/markdown";
import type { MdToken, SectionBody } from "@/models/agentSections.model";

export function inlineText(inline: MdToken): string {
  const kids = inline.children ?? [];
  return kids
    .map((c) => {
      if (c.type === "text" || c.type === "code_inline") return c.content;
      if (c.type === "softbreak" || c.type === "hardbreak") return " ";
      return "";
    })
    .join("");
}

// Plain text of a markdown fragment, markup dropped
export function plainOf(markdown: string): string {
  const inline = parseAgentMarkdown(markdown).find((t) => t.type === "inline");
  return inline ? inlineText(inline).trim() : markdown.trim();
}

// Top-level blocks: each open..close run, or a lone token
export function topBlocks(tokens: MdToken[]): MdToken[][] {
  const blocks: MdToken[][] = [];
  let current: MdToken[] | null = null;
  for (const t of tokens) {
    if (current) {
      current.push(t);
      if (t.level === 0 && t.nesting === -1) current = null;
      continue;
    }
    const block = [t];
    blocks.push(block);
    if (t.level === 0 && t.nesting === 1) current = block;
  }
  return blocks;
}

// Token maps are relative to the whole body; the section starts at line 0
export function sliceBlock(body: SectionBody, block: MdToken[]): string {
  const map = block[0].map;
  const first = body.tokens.find((t) => t.map)?.map?.[0] ?? 0;
  if (!map) return "";
  return body.markdown
    .split("\n")
    .slice(map[0] - first, map[1] - first)
    .join("\n")
    .trim();
}

export function isList(block: MdToken[]): boolean {
  return block[0].type === "bullet_list_open" || block[0].type === "ordered_list_open";
}

export function isParagraph(block: MdToken[]): boolean {
  return block[0].type === "paragraph_open";
}

// List items as inline tokens; null if any item is not one plain paragraph
export function listItems(block: MdToken[]): MdToken[] | null {
  const items: MdToken[] = [];
  let i = 1;
  while (i < block.length - 1) {
    if (block[i].type !== "list_item_open") return null;
    const shape = block.slice(i + 1, i + 5).map((t) => t.type);
    const plain =
      shape[0] === "paragraph_open" &&
      shape[1] === "inline" &&
      shape[2] === "paragraph_close" &&
      shape[3] === "list_item_close";
    if (!plain) return null;
    items.push(block[i + 2]);
    i += 5;
  }
  return items;
}

export type ListEntry = { inline: MdToken; nested: MdToken[] | null };

// Items shaped paragraph or paragraph + one sub-list; null for anything else
export function listEntries(block: MdToken[]): ListEntry[] | null {
  const level = block[0].level + 1;
  const entries: ListEntry[] = [];
  let i = 1;
  while (i < block.length - 1) {
    if (block[i].type !== "list_item_open") return null;
    const close = block.findIndex(
      (t, n) => n > i && t.type === "list_item_close" && t.level === level,
    );
    const inner = block.slice(i + 1, close);
    const head = inner.slice(0, 3).map((t) => t.type);
    if (head.join() !== "paragraph_open,inline,paragraph_close") return null;
    const rest = inner.slice(3);
    if (rest.length > 0 && !isList(rest)) return null;
    entries.push({ inline: inner[1], nested: rest.length ? rest : null });
    i = close + 1;
  }
  return entries;
}

export function mergeProse<T extends { type: string }>(blocks: T[]): T[] {
  const out: T[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1] as unknown as
      | { type: string; markdown: string }
      | undefined;
    const cur = b as unknown as { type: string; markdown: string };
    if (prev?.type === "prose" && cur.type === "prose") {
      prev.markdown = `${prev.markdown}\n${cur.markdown}`;
      continue;
    }
    out.push(b);
  }
  return out;
}
