import type { LabelRule } from "@/models/agentSections.model";

// Names compare lowercased, without ** and a trailing colon
export const REVIEW_ACHIEVEMENT_LABELS: readonly LabelRule[] = [
  { names: ["quantified well", "quantified", "well quantified"], tone: "good" },
  {
    names: [
      "needs metrics",
      "need metrics",
      "vague",
      "unquantified",
      "vague statements needing metrics",
    ],
    tone: "partial",
  },
];

export const REVIEW_KEYWORD_LABELS: readonly LabelRule[] = [
  {
    names: [
      "present",
      "found",
      "matched",
      "keywords present",
      "present keywords",
    ],
    tone: "good",
  },
  {
    names: ["overused", "buzzwords", "overused buzzwords"],
    tone: "partial",
  },
  {
    names: ["missing", "absent", "keywords missing", "missing keywords"],
    tone: "missing",
  },
];

export const REVIEW_VERB_LABELS: readonly LabelRule[] = [
  { names: ["strong", "strong verbs", "strong verbs used"], tone: "good" },
  { names: ["weak", "weak phrasing", "weak verbs"], tone: "partial" },
];

export const MATCH_REQUIREMENT_LABELS: readonly LabelRule[] = [
  { names: ["met"], tone: "good" },
  { names: ["partial", "partially met", "partly met"], tone: "partial" },
  { names: ["missing"], tone: "missing" },
];

export const MATCH_SKILL_LABELS: readonly LabelRule[] = [
  { names: ["matched"], tone: "good" },
  { names: ["missing"], tone: "missing" },
  { names: ["transferable"], tone: "info" },
  { names: ["bonus"], tone: "neutral" },
];

export const MATCH_KEYWORD_LABELS: readonly LabelRule[] = [
  { names: ["found", "present", "matched"], tone: "good" },
  { names: ["missing"], tone: "missing" },
  {
    names: ["phrases to add", "add verbatim", "exact phrases", "exact phrases to add"],
    tone: "info",
  },
];

function normalise(candidate: string): string {
  return candidate
    .replace(/\*/g, "")
    .trim()
    .replace(/:+$/, "")
    .trim()
    .toLowerCase();
}

// "ATS view found" ends in the known label "found"
function findBySuffix(key: string, rules: readonly LabelRule[]) {
  const words = key.split(/\s+/);
  if (words.length > 4 || words.some((w) => /^(no|not|none|partially|partly|mostly|somewhat|barely)$/.test(w))) return null;
  const last = words[words.length - 1];
  return rules.find((r) => r.names.includes(last)) ?? null;
}

export function findLabel(
  candidate: string,
  rules: readonly LabelRule[],
): LabelRule | null {
  const key = normalise(candidate);
  const exact = rules.find((r) => r.names.includes(key));
  return exact ?? findBySuffix(key, rules);
}

export function labelText(candidate: string): string {
  return candidate.replace(/\*/g, "").trim().replace(/:+$/, "").trim();
}
