/**
 * Scoring guidance shared by the automation and API match prompts.
 */

export const MATCH_SCORING_GUIDELINES = `## ANALYSIS APPROACH
- Match SPECIFIC requirements from the JD against the resume
- Weight must-have skills higher than nice-to-haves
- Only score against what's explicitly required
- Credit transferable skills from different technologies or industries
- Don't penalize for skills the job didn't ask for

## SCORING GUIDELINES
- 80-100: Strong match - high interview likelihood
- 65-79: Good match - apply with confidence
- 50-64: Partial match - tailor resume carefully
- 35-49: Weak match - significant gaps exist
- <35: Poor match - consider other roles

Most candidates score 40-65 against any given job. Be realistic.`;
