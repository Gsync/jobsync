"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { parseSections } from "@/lib/agent/sections/split";
import type { ParsedSection } from "@/models/agentSections.model";
import { FoldedSection, PlainSection } from "./SectionParts";
import type { SectionEntry } from "./sectionEntry";

// A remounted section paints empty for a frame; the floor keeps the list from
// shrinking mid-stream so stick-to-bottom has nothing to clamp.
function useHeightFloor(floor: boolean, length: number) {
  const ref = useRef<HTMLDivElement>(null);
  const lengthRef = useRef(length);
  useLayoutEffect(() => {
    lengthRef.current = length;
  }, [length]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !floor) return;
    let max = 0;
    let seen = lengthRef.current;
    const observer = new ResizeObserver(() => {
      // A shorter body means a restarted stream: drop the old floor
      if (lengthRef.current < seen) max = 0;
      seen = lengthRef.current;
      max = Math.max(max, el.scrollHeight);
      el.style.minHeight = `${max}px`;
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.style.minHeight = "";
    };
  }, [floor]);
  return ref;
}

type Parsed = ParsedSection<SectionEntry>;

// Partial lines make a parser return null and then succeed again; while live,
// keep the last good match per heading so a section never remounts back.
function useStickyMatches(parsed: Parsed[], live?: boolean) {
  const [kept, setKept] = useState(new Map<number, Parsed>());
  if (!live) {
    if (kept.size) setKept(new Map());
    return parsed;
  }
  const fresh = parsed.flatMap((s, i) =>
    s.entry && kept.get(i) !== s ? [[i, s] as const] : [],
  );
  if (fresh.length) setKept(new Map([...kept, ...fresh]));
  return parsed.map((section, index) => {
    const prev = kept.get(index);
    if (section.entry || prev?.heading !== section.heading) return section;
    return { ...section, entry: prev.entry, value: prev.value };
  });
}

export function AgentSections({
  body,
  map,
  live,
}: {
  body: string;
  map: readonly SectionEntry[];
  live?: boolean;
}) {
  const parsed = useMemo(() => parseSections(body, map), [body, map]);
  const sections = useStickyMatches(parsed, live);
  const hasContent = sections.some(({ heading, markdown }) => heading || markdown);
  const ref = useHeightFloor(!!live && hasContent, body.length);
  if (!hasContent) return null;

  return (
    <div ref={ref} className="min-w-0 space-y-3 break-words">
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
