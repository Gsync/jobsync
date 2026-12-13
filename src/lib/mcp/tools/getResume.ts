import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import { getDefaultResumeForUser } from "@/lib/jobs/getDefaultResumeForUser";
import { preprocessResume } from "@/lib/ai/tools/preprocessing";
import type { McpToolResult } from "@/models/mcp.schema";

const text = (value: string): McpToolResult => ({
  content: [{ type: "text", text: value }],
});

export async function handleGetResume(userId: string): Promise<McpToolResult> {
  const rateCheck = checkMcpRateLimit(userId);
  if (!rateCheck.allowed) {
    const resetSec = Math.ceil(rateCheck.resetIn / 1000);
    return text(`Rate limit exceeded. Try again in ${resetSec}s.`);
  }

  const resume = await getDefaultResumeForUser(userId);
  if (!resume) {
    return text("No default resume set — set one in Profile → Resumes.");
  }

  const pre = await preprocessResume(resume);
  if (!pre.success) {
    return text(
      "Default resume couldn't be used (it may be too short or missing content) — check it in Profile → Resumes.",
    );
  }

  const resumeId = resume.id!;
  const resumeText = pre.data.normalizedText;
  return {
    content: [
      {
        type: "text",
        text:
          `Default resume "${resume.title}" (id ${resumeId}). ` +
          `Pass this id as resumeId to save_match_result.\n\n${resumeText}`,
      },
    ],
    structuredContent: { resumeId, title: resume.title, text: resumeText },
  };
}
