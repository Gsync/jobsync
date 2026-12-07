"use client";

import { AgentReviewScoreCard } from "@/components/agent/AgentReviewScoreCard";
import { AgentSections } from "@/components/agent/sections/AgentSections";
import { REVIEW_SECTIONS } from "@/components/agent/sections/reviewSections";
import type { ResumeScores } from "@/models/ai.schemas";

// One renderer for both phases of a review: the transient token stream while
// review_resume runs, and the structured tool output once it returns. Using
// two would let the handoff visibly change the layout mid-turn.
export function AgentReviewContent({
  scores,
  body,
  live,
}: {
  scores?: ResumeScores;
  body: string;
  live?: boolean;
}) {
  return (
    <>
      {scores && <AgentReviewScoreCard scores={scores} />}
      <AgentSections body={body} map={REVIEW_SECTIONS} live={live} />
    </>
  );
}
