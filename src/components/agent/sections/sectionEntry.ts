import type { ComponentType } from "react";
import type { SectionBody, SectionMatcher } from "@/models/agentSections.model";

export type SectionEntry<V = unknown> = SectionMatcher & {
  id: string;
  parse: (body: SectionBody) => V | null;
  Render: ComponentType<{ heading: string; value: V }>;
  fold?: boolean;
};

export function defineSection<V>(entry: SectionEntry<V>): SectionEntry {
  // parseSections passes the value from this entry's parser to its renderer.
  return entry as SectionEntry;
}
