"use server";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { JobStatus } from "@/models/job.model";
import { revalidatePath } from "next/cache";
import { requireUser } from "../shared";
import { changeJobStatus, JobNotFoundError } from "@/lib/jobs/timeline";

export const updateJobStatus = async (
  jobId: string,
  status: JobStatus,
): Promise<any | undefined> => {
  try {
    const user = await requireUser();

    const job = await changeJobStatus({
      jobId,
      userId: user.id,
      statusId: status.id,
    });

    revalidatePath("/dashboard");
    return { job, success: true };
  } catch (error) {
    const msg = "Failed to update job status.";
    return handleError(error, msg);
  }
};

export const bulkUpdateJobs = async (
  jobIds: string[],
  option: { kind: "jobStatus"; status: JobStatus } | { kind: "discoveryStatus"; value: "accepted" | "dismissed" },
): Promise<{ success: boolean; message?: string; updated?: number }> => {
  try {
    const user = await requireUser();
    if (option.kind === "jobStatus") {
      // One timeline stage per job, same path as a single status change
      let updated = 0;
      for (const jobId of jobIds) {
        try {
          await changeJobStatus({ jobId, userId: user.id, statusId: option.status.id });
          updated++;
        } catch (e) {
          if (!(e instanceof JobNotFoundError)) throw e;
        }
      }
      revalidatePath("/dashboard");
      return { success: true, updated };
    }
    const res = await prisma.job.updateMany({
      where: { id: { in: jobIds }, userId: user.id, automationId: { not: null } },
      data: { discoveryStatus: option.value },
    });
    revalidatePath("/dashboard");
    return { success: true, updated: res.count };
  } catch (error) {
    const msg = "Failed to bulk update jobs.";
    return handleError(error, msg);
  }
};

export const saveJobMatchResult = async (
  jobId: string,
  matchScore: number,
  matchData: string,
): Promise<any | undefined> => {
  try {
    const user = await requireUser();

    await prisma.job.update({
      where: { id: jobId, userId: user.id },
      data: { matchScore, matchData },
    });

    return { success: true };
  } catch (error) {
    const msg = "Failed to save match result.";
    return handleError(error, msg);
  }
};
