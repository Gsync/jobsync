import { parseCards } from "@/lib/agent/sections/cards";
import { parseGrammar } from "@/lib/agent/sections/grammar";
import { parseGroups } from "@/lib/agent/sections/groups";
import {
  REVIEW_ACHIEVEMENT_LABELS,
  REVIEW_KEYWORD_LABELS,
  REVIEW_VERB_LABELS,
} from "@/lib/agent/sections/labels";
import { parsePairs } from "@/lib/agent/sections/pairs";
import { BlocksView, ChipBlocksView } from "./BlocksView";
import { PlainSection, sectionMarkdown, SummarySection } from "./SectionParts";
import { defineSection, type SectionEntry } from "./sectionEntry";

export const REVIEW_SECTIONS: readonly SectionEntry[] = [
  defineSection({ id: "summary", headings: ["Summary"], parse: sectionMarkdown, Render: SummarySection }),
  defineSection({ id: "improvements", headings: ["Top Improvements"], parse: parseCards, Render: BlocksView }),
  defineSection({
    id: "achievements",
    headings: ["Achievements"],
    parse: (body) => parseGroups(body, REVIEW_ACHIEVEMENT_LABELS),
    Render: ChipBlocksView,
  }),
  defineSection({
    id: "keywords",
    headings: ["Keywords"],
    parse: (body) => parseGroups(body, REVIEW_KEYWORD_LABELS),
    Render: ChipBlocksView,
  }),
  defineSection({
    id: "verbs",
    headings: ["Action Verbs"],
    parse: (body) => parseGroups(body, REVIEW_VERB_LABELS, { plainPairs: true }) ?? parsePairs(body, { plain: true }),
    Render: ChipBlocksView,
  }),
  defineSection({
    id: "section-feedback", headings: ["Section Feedback"], parse: sectionMarkdown, Render: PlainSection, fold: true,
  }),
  defineSection({
    id: "ats", headings: ["ATS Compatibility"], parse: sectionMarkdown, Render: PlainSection, fold: true,
  }),
  defineSection({
    id: "grammar",
    headings: ["Grammar & Spelling"],
    parse: parseGrammar,
    Render: BlocksView,
  }),
];
