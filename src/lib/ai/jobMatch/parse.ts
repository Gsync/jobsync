import type {
  JobMatchRecommendation,
  JobMatchResult,
  JobMatchScores,
} from "@/models/ai.schemas";
import { stripThinking } from "@/lib/ai/stripThinking";

// Isomorphic parser shared by the client stream util and the server-side
// automation runner. No `server-only`, no `fetch` — pure text -> result.

// Match greedily on digits (not {1,3}) so an out-of-range value like 1000 still
// parses — clamp() below brings it back into 0-100 rather than failing the
// whole line and dropping the score.
const SCORES_RE =
  /SCORES:\s*match=(\d+)\s+recommendation=(strong|good|partial|weak)/i;

// The API's "Score: 72" line; tolerates markdown and a copied <placeholder>
const API_SCORE_RE = /\bScore:[\s*_`]*<?(\d+)/i;

const RECOMMENDATION_LABELS: Record<string, JobMatchRecommendation> = {
  strong: "strong match",
  good: "good match",
  partial: "partial match",
  weak: "weak match",
};

export function parseJobMatch(raw: string): JobMatchResult {
  const text = stripThinking(raw);
  const match = text.match(SCORES_RE);

  let scores: JobMatchScores | undefined;
  if (match) {
    const matchScore = Math.max(0, Math.min(100, Number(match[1])));
    scores = {
      matchScore,
      recommendation: RECOMMENDATION_LABELS[match[2].toLowerCase()],
    };
  }

  // Remove the scores line from the body. Before it has fully streamed, also
  // hide a leading partial "SCORES:" line so it doesn't flash in the markdown.
  let body = match
    ? text.replace(match[0], "")
    : text.replace(/^\s*SCORES:[^\n]*(\n|$)/i, "");
  body = body.replace(/^\s+/, "");

  return { scores, body };
}

export function parseMatchScore(raw: string): number | undefined {
  const match = stripThinking(raw).match(API_SCORE_RE);
  return match ? Math.max(0, Math.min(100, Number(match[1]))) : undefined;
}

// The score-only prompt answers "Score: none" for a page that is not a
// posting; a small model may add prose after it, so only the first line counts.
export function isNotAJobPosting(raw: string): boolean {
  const text = stripThinking(raw);
  if (API_SCORE_RE.test(text)) return false;
  const firstLine = text.split("\n").find((line) => line.trim() !== "") ?? "";
  // API_SCORE_RE matches inside markdown emphasis, so the none line does too
  return /^[*_`]*Score:[\s*_`]*none(?![a-z0-9])/i.test(firstLine.trim());
}
