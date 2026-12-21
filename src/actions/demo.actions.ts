"use server";
import prisma from "@/lib/db";
import { UNANALYZED_MATCH_FILTER } from "@/lib/ai/jobMatch/matchResult";
import { handleError } from "@/lib/utils";
import { requireUser } from "./shared";

type DemoAiTarget = { id: string; label: string } | null;
export type DemoAiTargets = { match: DemoAiTarget; coverLetter: DemoAiTarget; review: DemoAiTarget };

const JOB_TARGET_SELECT = {
  id: true,
  JobTitle: { select: { label: true } },
  Company: { select: { label: true } },
};

function jobTarget(
  job: { id: string; JobTitle: { label: string }; Company: { label: string } } | null,
): DemoAiTarget {
  return job && { id: job.id, label: `${job.JobTitle.label} at ${job.Company.label}` };
}

// The newest record with a saved result for each scripted AI answer
export const getDemoAiTargets = async (): Promise<
  { success: true; data: DemoAiTargets } | { success: false; message: string }
> => {
  try {
    const user = await requireUser();
    const [match, coverLetter, resume] = await Promise.all([
      prisma.job.findFirst({
        where: { userId: user.id, discoveryStatus: null, matchData: { not: null }, NOT: UNANALYZED_MATCH_FILTER },
        select: JOB_TARGET_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.job.findFirst({
        where: { userId: user.id, discoveryStatus: null, coverLetterId: { not: null } },
        select: JOB_TARGET_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      prisma.resume.findFirst({
        where: { profile: { userId: user.id }, reviewData: { not: null } },
        select: { id: true, title: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    ]);
    return {
      success: true,
      data: {
        match: jobTarget(match),
        coverLetter: jobTarget(coverLetter),
        review: resume && { id: resume.id, label: resume.title },
      },
    };
  } catch (error) {
    return handleError(error, "Failed to find a saved result.") as { success: false; message: string };
  }
};
