import type { DealBreakers, SectionBody } from "@/models/agentSections.model";

const NONE =
  /^(none|no( known)? deal[- ]?breakers?)( (found|identified|detected))?[.!]?$/i;

export function parseDealBreakers(body: SectionBody): DealBreakers {
  const text = body.markdown.replace(/^\s*[-*]\s+/, "").replace(/\*/g, "");
  const none = !text.includes("\n") && NONE.test(text.trim());
  return { none, markdown: body.markdown };
}
