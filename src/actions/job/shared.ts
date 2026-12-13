// Not a "use server" module: job/queries.ts and company/queries.ts both map
// job rows through this, and exporting it from either would make it an action.

import {
  isAnalyzedMatch,
  UNANALYZED_MATCH_FILTER,
} from "@/lib/ai/jobMatch/matchResult";
import type { SortFieldSpec } from "@/lib/listSort";
import type { JobSortField } from "@/models/job.model";

// An automation job saved without LLM analysis carries only its keyword
// pre-rank in matchScore, which the list must not show as an AI match. The
// matchData body is dropped so the list payload stays small.
export function hideUnanalyzedScore<
  T extends { matchScore: number | null; matchData: string | null },
>({ matchData, ...job }: T) {
  return isAnalyzedMatch(matchData) ? job : { ...job, matchScore: null };
}

// A hidden pre-rank is not a score, so those jobs count as unmatched.
// The matchData: null branch keeps a scored row with no matchData visible.
export const HAS_ANALYZED_SCORE = {
  matchScore: { not: null },
  OR: [{ matchData: null }, { NOT: UNANALYZED_MATCH_FILTER }],
};

export const NO_ANALYZED_SCORE = {
  OR: [{ matchScore: null }, UNANALYZED_MATCH_FILTER],
};

// Text sorts use the canonical lowercase `value`, so order ignores case.
export const JOB_SORT_SPECS: Record<JobSortField, SortFieldSpec> = {
  appliedDate: {
    orderBy: (dir) => ({ appliedDate: dir }),
    blanks: {
      hasValue: { appliedDate: { not: null } },
      noValue: { appliedDate: null },
    },
  },
  title: { orderBy: (dir) => ({ JobTitle: { value: dir } }) },
  company: { orderBy: (dir) => ({ Company: { value: dir } }) },
  location: {
    orderBy: (dir) => ({ Location: { value: dir } }),
    blanks: {
      hasValue: { locationId: { not: null } },
      noValue: { locationId: null },
    },
  },
  source: {
    orderBy: (dir) => ({ JobSource: { value: dir } }),
    blanks: {
      hasValue: { jobSourceId: { not: null } },
      noValue: { jobSourceId: null },
    },
  },
  matchScore: {
    orderBy: (dir) => ({ matchScore: dir }),
    blanks: { hasValue: HAS_ANALYZED_SCORE, noValue: NO_ANALYZED_SCORE },
  },
};
