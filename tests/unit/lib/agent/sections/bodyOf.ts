import { parseAgentMarkdown } from "@/lib/agent/markdown";
import type { SectionBody } from "@/models/agentSections.model";

export function bodyOf(markdown: string): SectionBody {
  return { tokens: parseAgentMarkdown(markdown), markdown };
}
