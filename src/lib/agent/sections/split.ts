import { parseAgentMarkdown } from "@/lib/agent/markdown";
import { stripThinking } from "@/lib/ai/stripThinking";
import type {
  MdToken,
  ParsedSection,
  SectionMatcher,
} from "@/models/agentSections.model";
import { normalizeHeading } from "./heading";

// ATX only: a streamed "- " under a line reads as a setext underline
function isSplit(t: MdToken): boolean {
  return (
    t.type === "heading_open" &&
    t.tag === "h2" &&
    t.level === 0 &&
    t.markup === "##"
  );
}

function headingText(inline: MdToken | undefined): string {
  const kids = inline?.children ?? [];
  return kids
    .filter((c) => c.type === "text" || c.type === "code_inline")
    .map((c) => c.content)
    .join("")
    .trim();
}

function linesOf(lines: string[], from: number, to: number): string {
  return lines.slice(from, to).join("\n").trim();
}

function findEntry<E extends SectionMatcher>(
  heading: string,
  map: readonly E[],
): E | null {
  const key = normalizeHeading(heading);
  return (
    map.find((e) => e.headings.some((h) => normalizeHeading(h) === key)) ??
    null
  );
}

function buildSection<E extends SectionMatcher>(
  heading: string | null,
  tokens: MdToken[],
  markdown: string,
  map: readonly E[],
): ParsedSection<E> {
  const entry = heading === null ? null : findEntry(heading, map);
  if (!entry) return { heading, markdown, entry: null, value: undefined };
  const value = entry.parse({ tokens, markdown });
  if (value === null) return { heading, markdown, entry: null, value: undefined };
  return { heading, markdown, entry, value };
}

export function parseSections<E extends SectionMatcher>(
  body: string,
  map: readonly E[],
): ParsedSection<E>[] {
  const clean = stripThinking(body);
  const lines = clean.split(/\r\n?|\n/);
  const tokens = parseAgentMarkdown(clean.replace(/\r\n?/g, "\n"));
  const splits = tokens
    .map((t, i) => (isSplit(t) ? i : -1))
    .filter((i) => i >= 0);
  if (splits.length === 0) {
    return [buildSection(null, tokens, clean.trim(), map)];
  }
  const out: ParsedSection<E>[] = [];
  const first = tokens[splits[0]].map?.[0] ?? 0;
  const preamble = linesOf(lines, 0, first);
  if (preamble) {
    out.push(buildSection(null, tokens.slice(0, splits[0]), preamble, map));
  }
  splits.forEach((idx, n) => {
    const nextIdx = splits[n + 1] ?? tokens.length;
    const open = tokens[idx];
    const from = open.map?.[1] ?? 0;
    const to = tokens[nextIdx]?.map?.[0] ?? lines.length;
    out.push(
      buildSection(
        headingText(tokens[idx + 1]),
        tokens.slice(idx + 3, nextIdx),
        linesOf(lines, from, to),
        map,
      ),
    );
  });
  return out;
}
