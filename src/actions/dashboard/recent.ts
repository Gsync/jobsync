import { APP_CONSTANTS } from "@/lib/constants";
import { summarizeWeek } from "@/lib/dashboard/recent";
import prisma from "@/lib/db";
import {
  RecentActivity,
  RecentJob,
  WeekSummary,
} from "@/models/dashboard.model";
import { hideUnanalyzedScore } from "../job/shared";
import { requireUser } from "../shared";
import { getLocalDayRange } from "./shared";

export const getRecentJobs = async (): Promise<RecentJob[]> => {
  try {
    const user = await requireUser();
    const list = await prisma.job.findMany({
      where: {
        userId: user.id,
        applied: true,
      },
      select: {
        id: true,
        appliedDate: true,
        salaryRange: true,
        matchScore: true,
        // read only to hide unanalyzed scores, then dropped
        matchData: true,
        JobTitle: { select: { label: true } },
        Company: { select: { id: true, label: true, logoUrl: true } },
        Status: { select: { label: true, value: true } },
      },
      orderBy: [
        { appliedDate: { sort: "desc", nulls: "last" } },
        { id: "desc" },
      ],
      take: APP_CONSTANTS.RECENT_NUM_JOBS_ACTIVITIES,
    });
    return list.map(hideUnanalyzedScore);
  } catch (error) {
    const msg = "Failed to fetch jobs list. ";
    console.error(msg, error);
    throw new Error(msg);
  }
};

export const getRecentActivities = async (): Promise<RecentActivity[]> => {
  try {
    const user = await requireUser();
    const list = await prisma.activity.findMany({
      where: {
        userId: user.id,
        endTime: { not: null },
      },
      include: {
        activityType: true,
        task: { select: { title: true } },
      },
      orderBy: [{ startTime: "desc" }, { id: "desc" }],
      take: APP_CONSTANTS.RECENT_NUM_JOBS_ACTIVITIES,
    });
    return list;
  } catch (error) {
    const msg = "Failed to fetch recent activities.";
    console.error(msg, error);
    throw new Error(msg);
  }
};

// Same 7 calendar days as getJobsActivitySummary(7), plus the 7 before
export const getActivityWeekSummary = async (): Promise<WeekSummary> => {
  const user = await requireUser();

  try {
    const { start, end } = getLocalDayRange(6);
    const { start: priorStart } = getLocalDayRange(13);

    const [current, prior] = await prisma.$transaction([
      prisma.activity.findMany({
        where: {
          userId: user.id,
          endTime: { not: null },
          startTime: { gte: start, lte: end },
        },
        select: {
          id: true,
          duration: true,
          breakMinutes: true,
          activityType: { select: { label: true } },
        },
        orderBy: [{ startTime: "desc" }, { id: "desc" }],
      }),
      prisma.activity.findMany({
        where: {
          userId: user.id,
          endTime: { not: null },
          startTime: { gte: priorStart, lt: start },
        },
        select: { duration: true },
      }),
    ]);

    return summarizeWeek(current, prior);
  } catch (error) {
    const msg = "Failed to fetch the activity week summary.";
    console.error(msg, error);
    throw new Error(msg);
  }
};
