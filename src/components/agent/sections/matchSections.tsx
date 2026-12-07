import { BriefcaseBusiness } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { parseCards } from "@/lib/agent/sections/cards";
import { parseDealBreakers } from "@/lib/agent/sections/dealBreakers";
import { parseGroups } from "@/lib/agent/sections/groups";
import {
  MATCH_KEYWORD_LABELS,
  MATCH_REQUIREMENT_LABELS,
  MATCH_SKILL_LABELS,
} from "@/lib/agent/sections/labels";
import type { DealBreakers } from "@/models/agentSections.model";
import { BlocksView, ChipBlocksView } from "./BlocksView";
import {
  PlainSection,
  SectionCallout,
  sectionMarkdown,
  SectionHeading,
  SummarySection,
} from "./SectionParts";
import { defineSection, type SectionEntry } from "./sectionEntry";

function DealBreakersSection({ heading, value }: { heading: string; value: DealBreakers }) {
  if (!value.none) {
    return <SectionCallout heading={heading} markdown={value.markdown} tone="missing" />;
  }
  return (
    <>
      <SectionHeading heading={heading} />
      <div className="text-muted-foreground">
        <AgentMarkdown text={value.markdown} />
      </div>
    </>
  );
}

export const MATCH_SECTIONS: readonly SectionEntry[] = [
  defineSection({ id: "summary", headings: ["Summary"], parse: sectionMarkdown, Render: SummarySection }),
  defineSection({
    id: "requirements",
    headings: ["Requirements"],
    parse: (body) => parseGroups(body, MATCH_REQUIREMENT_LABELS),
    Render: BlocksView,
  }),
  defineSection({
    id: "skills",
    headings: ["Skills"],
    parse: (body) => parseGroups(body, MATCH_SKILL_LABELS),
    Render: ChipBlocksView,
  }),
  defineSection({
    id: "experience",
    headings: ["Experience"],
    parse: sectionMarkdown,
    Render: (props) => <PlainSection {...props} icon={BriefcaseBusiness} />,
  }),
  defineSection({
    id: "keywords",
    headings: ["Keywords"],
    parse: (body) => parseGroups(body, MATCH_KEYWORD_LABELS, { unlabelledTone: "neutral" }),
    Render: ChipBlocksView,
  }),
  defineSection({
    id: "deal-breakers", headings: ["Deal Breakers"], parse: parseDealBreakers, Render: DealBreakersSection,
  }),
  defineSection({ id: "tailoring", headings: ["Tailoring Tips"], parse: parseCards, Render: BlocksView }),
];
