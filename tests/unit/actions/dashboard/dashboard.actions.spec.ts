import {
  getJobsActivitySummary,
  getRecentJobs,
  getActivityDataForPeriod,
  getJobsActivityForPeriod,
  getActivityCalendarData,
  getRecentActivities,
  getActivityWeekSummary,
} from "@/actions/dashboard.actions";
import { UNANALYZED_MATCH_MARKER } from "@/lib/ai/jobMatch/matchResult";
import { format } from "date-fns";
import { APP_CONSTANTS } from "@/lib/constants";
import { getCurrentUser } from "@/utils/user.utils";
import { PrismaClient } from "@/generated/prisma/client";

const prisma = new PrismaClient({} as never);

// Mock the Prisma Client
vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = {
    job: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    activity: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  return { PrismaClient: vi.fn(function() { return mPrismaClient; }) };
});

vi.mock("@/utils/user.utils", () => ({
  getCurrentUser: vi.fn(),
}));

describe("Dashboard Actions", () => {
  const mockUser = { id: "user-id" };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getRecentJobs", () => {
    it("should return recent jobs for authenticated user", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockJobs = [
        {
          id: "job-1",
          title: "Software Engineer",
          Company: { label: "Company 1" },
          Status: { label: "Applied" },
        },
        {
          id: "job-2",
          title: "Frontend Developer",
          Company: { label: "Company 2" },
          Status: { label: "Interview" },
        },
      ];
      (prisma.job.findMany as any).mockResolvedValue(mockJobs);

      const result = await getRecentJobs();

      expect(result).toEqual(mockJobs);
      expect(prisma.job.findMany).toHaveBeenCalledWith({
        where: {
          userId: mockUser.id,
          applied: true,
        },
        select: {
          id: true,
          appliedDate: true,
          salaryRange: true,
          matchScore: true,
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
    });

    it("should throw error when user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getRecentJobs()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should handle database errors", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.findMany as any).mockRejectedValue(
        new Error("Database error"),
      );

      await expect(getRecentJobs()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should return empty array when no jobs found", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.findMany as any).mockResolvedValue([]);

      const result = await getRecentJobs();

      expect(result).toEqual([]);
    });
  });

  it("nulls the score of an unanalyzed recent job and keeps a real 0", async () => {
    (getCurrentUser as any).mockResolvedValue(mockUser);
    (prisma.job.findMany as any).mockResolvedValue([
      {
        id: "unanalyzed",
        matchScore: 40,
        matchData: `{${UNANALYZED_MATCH_MARKER}}`,
      },
      { id: "analyzed", matchScore: 0, matchData: "{}" },
    ]);

    expect(await getRecentJobs()).toEqual([
      { id: "unanalyzed", matchScore: null },
      { id: "analyzed", matchScore: 0 },
    ]);
  });

  it("reads the last ten finished activities by start time", async () => {
    (getCurrentUser as any).mockResolvedValue(mockUser);
    (prisma.activity.findMany as any).mockResolvedValue([]);

    await getRecentActivities();

    expect(prisma.activity.findMany).toHaveBeenCalledWith({
      where: { userId: mockUser.id, endTime: { not: null } },
      include: { activityType: true, task: { select: { title: true } } },
      orderBy: [{ startTime: "desc" }, { id: "desc" }],
      take: APP_CONSTANTS.RECENT_NUM_JOBS_ACTIVITIES,
    });
  });

  describe("getActivityWeekSummary", () => {
    afterEach(() => vi.useRealTimers());

    it("reads this week and the week before, owned and finished only", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-10T12:00"));
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([[], []]);

      await getActivityWeekSummary();

      const [current, prior] = (prisma.activity.findMany as any).mock.calls.map(
        ([args]: [any]) => args,
      );
      expect(current.where).toEqual({
        userId: mockUser.id,
        endTime: { not: null },
        startTime: {
          gte: new Date("2026-12-04T00:00"),
          lte: new Date("2026-12-10T23:59:59.999"),
        },
      });
      expect(current.orderBy).toEqual([{ startTime: "desc" }, { id: "desc" }]);
      expect(prior.where).toEqual({
        userId: mockUser.id,
        endTime: { not: null },
        startTime: {
          gte: new Date("2026-11-27T00:00"),
          lt: new Date("2026-12-04T00:00"),
        },
      });
    });

    it("rejects when unauthenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getActivityWeekSummary()).rejects.toThrow("Not authenticated");
    });
  });

  describe("getActivityDataForPeriod", () => {
    it("should return activity data grouped by day for authenticated user", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockActivities = [
        {
          startTime: new Date("2024-01-01T10:00:00Z"),
          duration: 60,
          activityType: { label: "Applying" },
        },
        {
          startTime: new Date("2024-01-01T14:00:00Z"),
          duration: 30,
          activityType: { label: "Interviewing" },
        },
      ];
      (prisma.activity.findMany as any).mockResolvedValue(mockActivities);

      const result = await getActivityDataForPeriod();

      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data.length).toBe(7);
      expect(result.data[0]).toHaveProperty("day");
      expect(result.keys).toEqual(["Applying", "Interviewing"]);
      expect(prisma.activity.findMany).toHaveBeenCalledTimes(1);
    });

    it("should throw error when user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getActivityDataForPeriod()).rejects.toThrow(
        "Failed to fetch activities data.",
      );
    });

    it("should handle database errors", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findMany as any).mockRejectedValue(
        new Error("Database error"),
      );

      await expect(getActivityDataForPeriod()).rejects.toThrow(
        "Failed to fetch activities data.",
      );
    });

    it("should return data for all 7 days even with no activities", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityDataForPeriod();

      expect(result.data.length).toBe(7);
      result.data.forEach((day: any) => {
        expect(day).toHaveProperty("day");
      });
    });

    it("covers the last 30 local days, ending today, when asked for 30", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityDataForPeriod(30);

      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - 29);
      expect(result.data.length).toBe(30);
      expect(result.data[0].day).toBe(format(start, "EEE, MMM d"));
      expect(result.data[29].day).toBe(format(new Date(), "EEE, MMM d"));
      expect(
        (prisma.activity.findMany as any).mock.calls[0][0].where.startTime.gte,
      ).toEqual(start);
    });

    it("caps to the top three types and attaches a breakdown to the Other bucket", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const today = new Date();
      const mockActivities = [
        {
          startTime: today,
          duration: 600,
          activityType: { label: "Jobsync" },
        },
        {
          startTime: today,
          duration: 300,
          activityType: { label: "Learning" },
        },
        {
          startTime: today,
          duration: 180,
          activityType: { label: "Side Project 1" },
        },
        {
          startTime: today,
          duration: 120,
          activityType: { label: "Job Search" },
        },
        {
          startTime: today,
          duration: 60,
          activityType: { label: "Networking" },
        },
      ];
      (prisma.activity.findMany as any).mockResolvedValue(mockActivities);

      const result = await getActivityDataForPeriod();

      expect(result.keys).toEqual([
        "Jobsync",
        "Learning",
        "Side Project 1",
        "__other__",
      ]);
      const todayEntry = result.data[result.data.length - 1];
      expect(todayEntry["__other__"]).toBe(3);
      expect(todayEntry.otherBreakdown).toEqual([
        { label: "Job Search", hours: 2 },
        { label: "Networking", hours: 1 },
      ]);
    });

    it("should handle activities with missing activityType", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockActivities = [
        {
          startTime: new Date("2024-01-01T10:00:00Z"),
          duration: 60,
          activityType: null,
        },
      ];
      (prisma.activity.findMany as any).mockResolvedValue(mockActivities);

      const result = await getActivityDataForPeriod();

      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data.length).toBe(7);
    });
  });

  describe("getJobsActivityForPeriod", () => {
    it("should return jobs activity data for authenticated user", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockJobData = [
        {
          appliedDate: new Date("2024-01-01"),
          _count: { _all: 3 },
        },
        {
          appliedDate: new Date("2024-01-02"),
          _count: { _all: 5 },
        },
      ];
      (prisma.job.groupBy as any).mockResolvedValue(mockJobData);

      const result = await getJobsActivityForPeriod();

      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(7);
      result.forEach((item: any) => {
        expect(item).toHaveProperty("day");
        expect(item).toHaveProperty("value");
        expect(typeof item.value).toBe("number");
      });
    });

    it("should throw error when user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getJobsActivityForPeriod()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should handle database errors", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.groupBy as any).mockRejectedValue(
        new Error("Database error"),
      );

      await expect(getJobsActivityForPeriod()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should return zero values for days with no jobs", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.groupBy as any).mockResolvedValue([]);

      const result = await getJobsActivityForPeriod();

      expect(result.length).toBe(7);
      result.forEach((item: any) => {
        expect(item.value).toBe(0);
      });
    });

    it("covers the last 30 local days, ending today, when asked for 30", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const today = new Date();
      (prisma.job.groupBy as any).mockResolvedValue([
        { appliedDate: today, _count: { _all: 2 } },
      ]);

      const result = await getJobsActivityForPeriod(30);

      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - 29);
      expect(result.length).toBe(30);
      expect(result[0].day).toBe(format(start, "EEE, MMM d"));
      expect(result[29]).toEqual({
        day: format(today, "EEE, MMM d"),
        value: 2,
      });
      expect(
        (prisma.job.groupBy as any).mock.calls[0][0].where.appliedDate.gte,
      ).toEqual(start);
    });
  });

  describe("getActivityCalendarData", () => {
    it("should return calendar data grouped by year for authenticated user", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockJobData = [
        {
          appliedDate: new Date("2024-01-15"),
          _count: { _all: 2 },
        },
        {
          appliedDate: new Date("2024-03-20"),
          _count: { _all: 3 },
        },
        {
          appliedDate: new Date("2023-12-10"),
          _count: { _all: 1 },
        },
      ];
      (prisma.job.groupBy as any).mockResolvedValue(mockJobData);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityCalendarData();

      expect(typeof result).toBe("object");
      expect(prisma.job.groupBy).toHaveBeenCalledTimes(1);
    });

    it("should throw error when user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getActivityCalendarData()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should handle database errors", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.groupBy as any).mockRejectedValue(
        new Error("Database error"),
      );

      await expect(getActivityCalendarData()).rejects.toThrow(
        "Failed to fetch jobs list. ",
      );
    });

    it("should return empty object when no job data", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.job.groupBy as any).mockResolvedValue([]);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityCalendarData();

      expect(result).toEqual({});
    });

    it("should correctly group jobs by year", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockJobData = [
        {
          appliedDate: new Date("2024-06-15"),
          _count: { _all: 2 },
        },
        {
          appliedDate: new Date("2024-06-16"),
          _count: { _all: 3 },
        },
      ];
      (prisma.job.groupBy as any).mockResolvedValue(mockJobData);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityCalendarData();

      expect(result).toHaveProperty("2024");
      expect(Array.isArray(result["2024"])).toBe(true);
      expect(result["2024"].length).toBe(2);
      result["2024"].forEach((item: any) => {
        expect(item).toHaveProperty("day");
        expect(item).toHaveProperty("value");
      });
    });

    it("should aggregate counts for same date", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      const mockJobData = [
        {
          appliedDate: new Date("2024-06-15T10:00:00Z"),
          _count: { _all: 2 },
        },
        {
          appliedDate: new Date("2024-06-15T14:00:00Z"),
          _count: { _all: 3 },
        },
      ];
      (prisma.job.groupBy as any).mockResolvedValue(mockJobData);
      (prisma.activity.findMany as any).mockResolvedValue([]);

      const result = await getActivityCalendarData();

      expect(result["2024"].length).toBe(1);
      expect(result["2024"][0].value).toBe(5);
    });
  });

  describe("getJobsActivitySummary", () => {
    const activityRows = (rows: [string, number][]) =>
      rows.map(([label, duration]) => ({
        duration,
        activityType: { label },
      }));

    it("returns the top three types and folds the rest into otherHours", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([
        12,
        8,
        activityRows([
          ["Jobsync", 600],
          ["Learning", 300],
          ["Side Project 1", 180],
          ["Job Search", 120],
          ["Networking", 60],
        ]),
      ]);

      const result = await getJobsActivitySummary(7);

      expect(result.jobsApplied).toBe(12);
      expect(result.topActivities).toEqual([
        { label: "Jobsync", hours: 10 },
        { label: "Learning", hours: 5 },
        { label: "Side Project 1", hours: 3 },
      ]);
      expect(result.otherActivities).toEqual([
        { label: "Job Search", hours: 2 },
        { label: "Networking", hours: 1 },
      ]);
      expect(result.otherHours).toBe(3);
      expect(result.totalHours).toBe(21);
    });

    it("reports the same totalHours as the weekly chart for the same activities", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      // 21 min = 0.35h, which rounds up to 0.4h per type: 0.8h, not 0.7h
      const rows = activityRows([
        ["A", 21],
        ["B", 21],
      ]);
      (prisma.$transaction as any).mockResolvedValue([0, 0, rows]);
      (prisma.activity.findMany as any).mockResolvedValue(
        rows.map((row) => ({ ...row, startTime: new Date() })),
      );

      const summary = await getJobsActivitySummary(7);
      const chart = await getActivityDataForPeriod(7);

      expect(summary.totalHours).toBe(0.8);
      expect(chart.totalHours).toBe(0.8);
    });

    it("makes totalHours equal the sum of the values it reports", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([
        0,
        0,
        activityRows([
          ["A", 50],
          ["B", 25],
          ["C", 25],
          ["D", 5],
        ]),
      ]);

      const result = await getJobsActivitySummary(30);
      const sum =
        result.topActivities.reduce((acc, a) => acc + a.hours, 0) +
        result.otherHours;

      expect(result.totalHours).toBeCloseTo(sum, 5);
    });

    it("reports zero otherHours when there are three or fewer types", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([
        3,
        3,
        activityRows([
          ["Jobsync", 120],
          ["Learning", 60],
        ]),
      ]);

      const result = await getJobsActivitySummary(7);

      expect(result.topActivities).toHaveLength(2);
      expect(result.otherHours).toBe(0);
      expect(result.totalHours).toBe(3);
    });

    it("returns empty results when nothing is logged", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([0, 0, []]);

      const result = await getJobsActivitySummary(7);

      expect(result).toEqual({
        jobsApplied: 0,
        jobsTrend: 0,
        topActivities: [],
        otherActivities: [],
        otherHours: 0,
        totalHours: 0,
      });
    });

    it("labels activities with no type as Unknown", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([
        0,
        0,
        [{ duration: 90, activityType: null }],
      ]);

      const result = await getJobsActivitySummary(7);

      expect(result.topActivities).toEqual([{ label: "Unknown", hours: 1.5 }]);
    });

    it("reports the percent change against the preceding window", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([15, 10, []]);

      const result = await getJobsActivitySummary(7);

      expect(result.jobsTrend).toBe(50);
    });

    it("reports a negative trend when the count fell", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([5, 10, []]);

      const result = await getJobsActivitySummary(7);

      expect(result.jobsTrend).toBe(-50);
    });

    it("reports a zero trend when the preceding window was also empty", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.$transaction as any).mockResolvedValue([0, 0, []]);

      const result = await getJobsActivitySummary(7);

      expect(result.jobsTrend).toBe(0);
    });

    it("throws when the user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      await expect(getJobsActivitySummary(7)).rejects.toThrow(
        "Not authenticated",
      );
    });
  });
});
