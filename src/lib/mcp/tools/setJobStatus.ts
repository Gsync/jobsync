// Fork addition (anishTPM): change one job's status from outside JobSync,
// e.g. a kanban board in another app. Unlike update_job it works on any job
// the token's user owns, not only MCP-created ones, but it can change nothing
// except the status. It goes through changeJobStatus, so the job's timeline,
// applied flag and applied date stay consistent with a change made in the UI.
import { z } from "zod";
import prisma from "@/lib/db";
import { changeJobStatus, JobNotFoundError } from "@/lib/jobs/timeline";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import type { McpToolResult } from "@/models/mcp.schema";

export const SET_JOB_STATUS_DESCRIPTION =
  "Change one saved job's status (e.g. applied, interview, rejected, expired). Works on any job you own; changes nothing else. Moving a job to applied records today as its applied date if it has none.";

export const McpSetJobStatusInputShape = {
  jobId: z.string().min(1).describe("The job's id, as returned by list_jobs or find_job."),
  status: z
    .string()
    .min(1)
    .transform((v) => v.toLowerCase())
    .describe("The new status value, e.g. applied, interview, rejected, expired."),
};
export const McpSetJobStatusSchema = z.object(McpSetJobStatusInputShape);
export type McpSetJobStatusInput = z.infer<typeof McpSetJobStatusSchema>;

const text = (t: string): McpToolResult => ({ content: [{ type: "text", text: t }] });

export async function handleSetJobStatus(
  input: McpSetJobStatusInput,
  userId: string,
): Promise<McpToolResult> {
  const rateCheck = checkMcpRateLimit(userId);
  if (!rateCheck.allowed) {
    return text(`Rate limit exceeded. Try again in ${Math.ceil(rateCheck.resetIn / 1000)}s.`);
  }

  const status = await prisma.jobStatus.findUnique({ where: { value: input.status } });
  if (!status) {
    const all = await prisma.jobStatus.findMany({ select: { value: true } });
    return text(`Invalid status "${input.status}". Valid values: ${all.map((s) => s.value).join(", ")}`);
  }

  try {
    const job = await changeJobStatus({ jobId: input.jobId, userId, statusId: status.id });
    return {
      content: [{ type: "text", text: `Job ${input.jobId} is now ${status.value}.` }],
      structuredContent: {
        updated: true,
        jobId: input.jobId,
        status: status.value,
        appliedDate: job.appliedDate ? job.appliedDate.toISOString() : null,
      },
    };
  } catch (err: any) {
    if (err instanceof JobNotFoundError) {
      return {
        content: [{ type: "text", text: `Job ${input.jobId} not found or not owned by this token's user.` }],
        structuredContent: { updated: false, jobId: input.jobId },
      };
    }
    return text(`Error: ${err?.message ?? "Unknown error"}`);
  }
}
