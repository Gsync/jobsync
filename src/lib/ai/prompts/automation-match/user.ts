/**
 * Automation Job Match User Prompts
 * Functions to construct user prompts for lean automation job match analysis.
 */

import { buildDateNote } from "../dateNote";

function buildMatchBody(
  resumeText: string,
  jobDescription: string,
  closing: string,
): string {
  return `Compare this resume against the job description.

${buildDateNote()} Use it for any years-of-experience reasoning.

RESUME:
${resumeText}

JOB DESCRIPTION:
${jobDescription}

${closing}`;
}

/**
 * Build user prompt for lean automation job match analysis
 */
export function buildAutomationJobMatchPrompt(
  resumeText: string,
  jobDescription: string,
): string {
  return buildMatchBody(
    resumeText,
    jobDescription,
    "Output the scores line first, then a 2-3 sentence Summary. Be specific and reference actual content from both documents.",
  );
}

/**
 * Build user prompt for the score-only API match
 */
export function buildApiJobMatchPrompt(
  resumeText: string,
  jobDescription: string,
): string {
  return buildMatchBody(resumeText, jobDescription, "Output only the scores line.");
}
