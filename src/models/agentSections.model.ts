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
