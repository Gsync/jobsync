import { ChevronRight, Info, Loader2, TriangleAlert, type LucideIcon } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { BADGE_COLORS } from "@/lib/badge-colors";
import { cn } from "@/lib/utils";
import type { SectionBody, SectionTone } from "@/models/agentSections.model";

export const SECTION_TONE_CLASSES: Record<SectionTone, string> = {
  good: BADGE_COLORS.emerald,
  partial: BADGE_COLORS.amber,
  missing: BADGE_COLORS.red,
  info: BADGE_COLORS.blue,
  neutral: BADGE_COLORS.slate,
};

export function sectionMarkdown({ markdown }: SectionBody) {
  return { markdown };
}

export function SectionHeading({
  heading,
  icon: Icon,
}: {
  heading: string;
  icon?: LucideIcon;
}) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold">
      {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
      {heading}
    </h3>
  );
}

export function PlainSection({
  heading,
  value,
  icon,
}: {
  heading: string | null;
  value: { markdown: string };
  icon?: LucideIcon;
}) {
  return (
    <>
      {heading && <SectionHeading heading={heading} icon={icon} />}
      <AgentMarkdown text={value.markdown} />
    </>
  );
}

export function FoldedSection({
  heading,
  markdown,
  writing,
}: {
  heading: string;
  markdown: string;
  writing?: boolean;
}) {
  return (
    <Collapsible className="rounded-md border">
      <h3>
        <CollapsibleTrigger className="group flex min-h-9 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-3 py-2 text-left text-sm font-semibold hover:bg-muted/50">
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90"
          />
          {heading}
          {writing && (
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-3 animate-spin" />
              Writing…
            </span>
          )}
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="px-3 pb-3">
        <AgentMarkdown text={markdown} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SectionCallout({
  heading,
  markdown,
  tone,
}: {
  heading: string;
  markdown: string;
  tone: "info" | "missing";
}) {
  return (
    <div data-tone={tone} className={cn("rounded-md border px-3 py-2", SECTION_TONE_CLASSES[tone])}>
      <SectionHeading heading={heading} icon={tone === "info" ? Info : TriangleAlert} />
      <AgentMarkdown text={markdown} />
    </div>
  );
}

export function SummarySection({ heading, value }: { heading: string; value: { markdown: string } }) {
  return <SectionCallout heading={heading} markdown={value.markdown} tone="info" />;
}
