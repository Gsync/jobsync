import type MarkdownIt from "markdown-it";

export type MdToken = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

export type SectionBody = { tokens: MdToken[]; markdown: string };

// Anything a map entry carries beyond this is ignored by the parser.
export type SectionMatcher = {
  headings: readonly string[];
  parse: (body: SectionBody) => unknown | null;
};

// entry null = plain fallback: preamble, unknown heading, or parse → null.
export type ParsedSection<E extends SectionMatcher> = {
  heading: string | null;
  markdown: string;
  entry: E | null;
  value: unknown;
};

export type SectionTone = "good" | "partial" | "missing" | "info" | "neutral";
export type LabelRule = { names: readonly string[]; tone: SectionTone };
export type Pair = { before: string; after: string };
export type PairLine = { pairs: Pair[]; rest: string };
export type GroupItem = {
  text: string;
  markdown: string;
  pairs: PairLine | null;
};
export type Card = {
  title: string | null;
  markdown: string;
  pairs: PairLine | null;
};
export type SectionBlock =
  | { type: "prose"; markdown: string }
  | { type: "group"; label: string; tone: SectionTone; items: GroupItem[] }
  | { type: "pairs"; line: PairLine }
  | { type: "cards"; cards: Card[] };
export type DealBreakers = { none: boolean; markdown: string };
