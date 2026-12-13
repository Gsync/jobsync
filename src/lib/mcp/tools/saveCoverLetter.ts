import { APP_CONSTANTS } from "@/lib/constants";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import {
  CoverLetterSaveError,
  saveCoverLetterForJob,
  type SavedCoverLetter,
} from "@/lib/coverLetters/saveCoverLetterForJob";
import type {
  McpSaveCoverLetterInput,
  McpToolResult,
} from "@/models/mcp.schema";

const text = (value: string): McpToolResult => ({
  content: [{ type: "text", text: value }],
});

function describeSaveError(err: CoverLetterSaveError, jobId: string): string {
  if (err.code === "job_not_found") return `No saved job with id ${jobId}.`;
  if (err.code === "too_short") {
    return `Cover letter is too short to save: send at least ${APP_CONSTANTS.MIN_COVER_LETTER_CHARS} characters of text.`;
  }
  return err.message;
}

function savedProse(saved: SavedCoverLetter, jobId: string): string {
  const base = `Saved "${saved.title}" to Documents and linked it to job ${jobId}.`;
  const previous = saved.previousCoverLetter;
  if (!previous) return base;
  return `${base} It replaced "${previous.title}" (id ${previous.id}), which is still in Documents; re-link it from the job's edit form if this was the wrong job.`;
}

export async function handleSaveCoverLetter(
  input: McpSaveCoverLetterInput,
  userId: string,
): Promise<McpToolResult> {
  const rateCheck = checkMcpRateLimit(userId);
  if (!rateCheck.allowed) {
    const resetSec = Math.ceil(rateCheck.resetIn / 1000);
    return text(`Rate limit exceeded. Try again in ${resetSec}s.`);
  }

  const { jobId } = input;
  try {
    const saved = await saveCoverLetterForJob({
      userId,
      jobId,
      markdown: input.coverLetterText,
    });
    return {
      ...text(savedProse(saved, jobId)),
      structuredContent: {
        jobId,
        coverLetterId: saved.id,
        title: saved.title,
        ...(saved.previousCoverLetter && {
          previousCoverLetterId: saved.previousCoverLetter.id,
        }),
      },
    };
  } catch (err: any) {
    if (err instanceof CoverLetterSaveError) {
      return text(describeSaveError(err, jobId));
    }
    return text(`Error: ${err?.message ?? "Unknown error"}`);
  }
}
