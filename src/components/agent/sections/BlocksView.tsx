import { ArrowRight } from "lucide-react";
import { AgentMarkdown } from "@/components/agent/AgentMarkdown";
import { chipsFit } from "@/lib/agent/sections/groups";
import { pairParts, stripMarks } from "@/lib/agent/sections/pairs";
import { BADGE_COLORS } from "@/lib/badge-colors";
import { cn } from "@/lib/utils";
import type { PairLine, SectionBlock } from "@/models/agentSections.model";
import { SECTION_TONE_CLASSES, SectionHeading } from "./SectionParts";

function Before({ text, after }: { text: string; after: string }) {
  const parts = pairParts(text, after);
  if (parts.length === 1) {
    return (
      <span className={cn("rounded px-1.5 py-0.5 line-through", BADGE_COLORS.red)}>
        {parts[0].text}
      </span>
    );
  }
  return (
    <span className="rounded border px-1.5 py-0.5">
      {parts.map(({ text, strike }, index) =>
        strike ? (
          <span key={index} className={cn("rounded px-0.5 line-through", BADGE_COLORS.red)}>
            {text}
          </span>
        ) : (
          text
        ),
      )}
    </span>
  );
}

function PairRows({ line }: { line: PairLine }) {
  return (
    <div className="space-y-1 text-sm">
      {line.pairs.map(({ before, after }, index) => (
        <div key={index} className="flex flex-wrap items-center gap-1.5">
          <Before text={before} after={after} />
          <ArrowRight role="img" aria-label="Replace with" className="size-3.5 text-muted-foreground" />
          <span className={cn("rounded px-1.5 py-0.5", BADGE_COLORS.emerald)}>
            {stripMarks(after)}
          </span>
        </div>
      ))}
      {line.rest && <p className="text-muted-foreground">{line.rest}</p>}
    </div>
  );
}

function GroupView({
  block: { label, tone, items },
  chips,
}: {
  block: Extract<SectionBlock, { type: "group" }>;
  chips: boolean;
}) {
  const lines = items.flatMap((item) => item.pairs ?? []);
  const toneClass = SECTION_TONE_CLASSES[tone];

  return (
    <div className="space-y-1.5 text-sm">
      {label && <p className="font-medium">{label}</p>}
      {items.length === 0 ? (
        <p className="text-muted-foreground">None</p>
      ) : lines.length === items.length ? (
        lines.map((line, index) => <PairRows key={index} line={line} />)
      ) : chips && chipsFit(items) ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map(({ text }, index) => (
            <li key={index} className={cn("rounded-full border px-2 py-0.5 text-xs", toneClass)}>
              {text}
            </li>
          ))}
        </ul>
      ) : (
        <div className={cn("rounded-md border px-3 pb-2", toneClass)}>
          <AgentMarkdown text={items.map((item) => "- " + item.markdown).join("\n")} />
        </div>
      )}
    </div>
  );
}

function BlockView({ block, chips }: { block: SectionBlock; chips: boolean }) {
  switch (block.type) {
    case "prose":
      return <AgentMarkdown text={block.markdown} />;
    case "group":
      return <GroupView block={block} chips={chips} />;
    case "pairs":
      return <PairRows line={block.line} />;
    case "cards":
      return (
        <ol className="space-y-2">
          {block.cards.map(({ title, pairs, markdown }, index) => (
            <li key={index} className="flex items-start gap-2 rounded-md border bg-card p-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                {index + 1}
              </span>
              <div className="min-w-0 space-y-1">
                {title && <p className="text-sm font-semibold">{title}</p>}
                {pairs ? <PairRows line={pairs} /> : <AgentMarkdown text={markdown} />}
              </div>
            </li>
          ))}
        </ol>
      );
  }
}

export function BlocksView({
  heading,
  value,
  chips = false,
}: {
  heading: string;
  value: SectionBlock[];
  chips?: boolean;
}) {
  return (
    <div className="space-y-2">
      <SectionHeading heading={heading} />
      {value.map((block, index) => <BlockView key={index} block={block} chips={chips} />)}
    </div>
  );
}

export function ChipBlocksView(props: { heading: string; value: SectionBlock[] }) {
  return <BlocksView {...props} chips />;
}
