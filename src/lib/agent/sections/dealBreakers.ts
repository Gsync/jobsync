import type { DealBreakers, SectionBody } from "@/models/agentSections.model";
import { inlineText } from "./inline";

const NONE = /^(none|no deal[- ]?breakers?( identified)?)[.!]?$/i;

export function parseDealBreakers(body: SectionBody): DealBreakers {
  const { tokens } = body;
  const single =
    tokens.length === 3 &&
    tokens[0].type === "paragraph_open" &&
    tokens[1].type === "inline";
  const none = single && NONE.test(inlineText(tokens[1]).trim());
  return { none, markdown: body.markdown };
}
