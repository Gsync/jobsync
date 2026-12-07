import type {
  LabelRule,
  MdToken,
  SectionBlock,
  SectionBody,
  SectionTone,
} from "@/models/agentSections.model";
import {
  itemsOf,
  itemsOfList,
  readLabel,
  readParagraph,
  type LabelLine,
} from "./groupLines";
import {
  isList,
  isParagraph,
  listEntries,
  listItems,
  mergeProse,
  sliceBlock,
  topBlocks,
} from "./inline";

export { CHIP_MAX_CHARS, CHIP_MAX_WORDS, chipsFit } from "./chips";

type Options = { unlabelledTone?: SectionTone; plainPairs?: boolean };
type Group = Extract<SectionBlock, { type: "group" }>;

// A label line after a list item's first line was folded in by markdown
function hasGluedLabel(
  blocks: MdToken[][],
  rules: readonly LabelRule[],
  options: Options,
) {
  return blocks
    .filter(isList)
    .filter((b) => !listGroups(b, rules, options))
    .some((b) =>
    b
      .filter((t) => t.type === "inline")
      .some((t) =>
        t.content
          .split("\n")
          .slice(1)
          .some((l) => readLabel(l, rules)),
      ),
  );
}

// Every item of a list is a label line, e.g. "- **Present**: A, B"
function listGroups(
  block: MdToken[],
  rules: readonly LabelRule[],
  options: Options,
): Group[] | null {
  const entries = listEntries(block);
  if (!entries) return null;
  const groups: Group[] = [];
  for (const { inline, nested } of entries) {
    const para = readParagraph(inline.content, rules);
    if (para.kind !== "labels") return null;
    const sub = nested ? listItems(nested) : [];
    if (!sub) return null;
    const subItems = itemsOfList(sub, options.plainPairs);
    for (const [n, line] of para.lines.entries()) {
      const last = n === para.lines.length - 1;
      const blank = line.rest.trim() === "";
      if (blank && !(last && subItems.length)) return null;
      const own = blank ? [] : itemsOf(line.rest, options.plainPairs, true);
      groups.push(groupOf(line, last ? [...own, ...subItems] : own));
    }
  }
  return groups;
}

function groupOf(line: LabelLine, items: Group["items"]): Group {
  return { type: "group", label: line.label, tone: line.rule.tone, items };
}

// Labels with an empty remainder take the list that follows
function paragraphGroups(
  lines: LabelLine[],
  next: MdToken[] | undefined,
  options: Options,
): { groups: Group[]; usedList: boolean } | null {
  const groups: Group[] = [];
  let usedList = false;
  for (const [n, line] of lines.entries()) {
    if (line.rest.trim() !== "") {
      groups.push(groupOf(line, itemsOf(line.rest, options.plainPairs)));
      continue;
    }
    const items = n === lines.length - 1 && next && isList(next) && listItems(next);
    if (!items) return null;
    usedList = true;
    groups.push(groupOf(line, itemsOfList(items, options.plainPairs)));
  }
  return { groups, usedList };
}

function unlabelled(
  body: SectionBody,
  blocks: MdToken[][],
  options: Options,
): SectionBlock[] | null {
  const tone = options.unlabelledTone;
  if (!tone || blocks.length !== 1) return null;
  const block = blocks[0];
  const items = isList(block)
    ? (() => {
        const l = listItems(block);
        return l ? itemsOfList(l, options.plainPairs) : null;
      })()
    : isParagraph(block)
      ? itemsOf(block[1].content.replace(/\n/g, " "), options.plainPairs)
      : null;
  if (!items || items.length === 0) return null;
  return [{ type: "group", label: "", tone, items }];
}

export function parseGroups(
  body: SectionBody,
  rules: readonly LabelRule[],
  options: Options = {},
): SectionBlock[] | null {
  const blocks = topBlocks(body.tokens);
  if (hasGluedLabel(blocks, rules, options)) return null;
  const out: SectionBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const fromList = isList(block) ? listGroups(block, rules, options) : null;
    if (fromList) {
      out.push(...fromList);
      continue;
    }
    const para = isParagraph(block) ? readParagraph(block[1].content, rules) : null;
    if (para?.kind === "invalid") return null;
    if (para?.kind !== "labels") {
      out.push({ type: "prose", markdown: sliceBlock(body, block) });
      continue;
    }
    const built = paragraphGroups(para.lines, blocks[i + 1], options);
    if (!built) return null;
    out.push(...built.groups);
    if (built.usedList) i++;
  }
  if (out.some((b) => b.type === "group")) return mergeProse(out);
  return unlabelled(body, blocks, options);
}
