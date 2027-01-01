/**
 * Technical Quiz User Prompts
 */

/**
 * jobText comes wrapped in its JOB_POSTING markers. The count goes last so the
 * extra call repeats the first call's prefix, which a local model has cached.
 */
export function buildTechnicalQuizPrompt({
  jobText,
  count,
  asked,
}: {
  jobText: string;
  count: number;
  asked: readonly string[];
}): string {
  const askedBlock = asked.length
    ? `\n\nALREADY ASKED (do not repeat these or test the same point in other words):\n${asked.map((question) => `- ${question}`).join("\n")}`
    : "";

  return `Write technical interview questions for this job.

JOB DESCRIPTION:
${jobText}${askedBlock}

Write exactly ${count} question ${count === 1 ? "block" : "blocks"} in the required format, starting with "### Question".`;
}
