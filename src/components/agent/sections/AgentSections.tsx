"use client";

import { useMemo } from "react";
import { parseSections } from "@/lib/agent/sections/split";
import { FoldedSection, PlainSection } from "./SectionParts";
import type { SectionEntry } from "./sectionEntry";

export function AgentSections({
  body,
  map,
  live,
}: {
  body: string;
  map: readonly SectionEntry[];
  live?: boolean;
}) {
  const sections = useMemo(() => parseSections(body, map), [body, map]);
  if (!sections.some(({ heading, markdown }) => heading || markdown)) return null;

  return (
    <div className="min-w-0 space-y-3 break-words">
      {sections.map(({ entry, heading, markdown, value }, index) => (
        <section key={index} data-section={entry?.id ?? "plain"}>
          {!entry ? (
            <PlainSection heading={heading} value={{ markdown }} />
          ) : entry.fold ? (
            <FoldedSection
              heading={heading ?? ""}
              markdown={markdown}
              writing={live && index === sections.length - 1}
            />
          ) : (
            <entry.Render heading={heading ?? ""} value={value} />
          )}
        </section>
      ))}
    </div>
  );
}
