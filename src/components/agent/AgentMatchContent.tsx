"use client";

import { AgentMatchScoreCard } from "@/components/agent/AgentMatchScoreCard";
import { AgentSections } from "@/components/agent/sections/AgentSections";
import { MATCH_SECTIONS } from "@/components/agent/sections/matchSections";
import type { JobMatchScores } from "@/models/ai.schemas";

// One renderer for both phases of a match: the transient token stream while
// match_job runs, and the structured tool output once it returns. Using two
// would let the handoff visibly change the layout mid-turn.
export function AgentMatchContent({
  scores,
  body,
  live,
}: {
  scores?: JobMatchScores;
  body: string;
  live?: boolean;
}) {
  return (
    <>
      {scores && <AgentMatchScoreCard scores={scores} />}
      <AgentSections body={body} map={MATCH_SECTIONS} live={live} />
    </>
  );
}
