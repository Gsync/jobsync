import { format } from "date-fns";
import {
  getActivityCalendarData,
  getActivityDataForPeriod,
  getActivityWeekSummary,
  getJobsActivityForPeriod,
  getJobsActivitySummary,
  getRecentActivities,
  getRecentJobs,
} from "@/actions/dashboard.actions";
import {
  getDailyGoalValues,
  getGoalStreaks,
} from "@/actions/dailyGoals.actions";
import ActivityCalendar from "@/components/dashboard/ActivityCalendar";
import DailyGoalsCalendar from "@/components/dashboard/DailyGoalsCalendar";
import JobsActivityCard from "@/components/dashboard/JobsActivityCard";
import JobsApplied from "@/components/dashboard/JobsAppliedCard";
import { RecentActivitiesCard } from "@/components/dashboard/RecentActivitiesCard";
import { RecentJobsCard } from "@/components/dashboard/RecentJobsCard";
import WeeklyBarChartToggle from "@/components/dashboard/WeeklyBarChartToggle";

import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dashboard",
};

const weeklyCharts = (
  jobsData: any[],
  activities: { data: any[]; keys: string[]; totalHours: number },
) => [
  {
    label: "Jobs",
    data: jobsData,
    keys: ["value"],
    axisLeftLegend: "JOBS APPLIED",
  },
  {
    label: "Activities",
    data: activities.data,
    keys: activities.keys,
    groupMode: "stacked" as const,
    axisLeftLegend: "TIME SPENT (Hours)",
    totalHours: activities.totalHours,
  },
];

export default async function Dashboard() {
  // Server-computed so server and browser agree on "today"
  const today = format(new Date(), "yyyy-MM-dd");
  const [
    summary7Days,
    summary30Days,
    recentJobs,
    recentActivities,
    activityWeek,
    weeklyData,
    activitiesData,
    monthlyData,
    monthlyActivitiesData,
    activityCalendarData,
    dailyGoals,
    goalStreaks,
  ] = await Promise.all([
    getJobsActivitySummary(7),
    getJobsActivitySummary(30),
    getRecentJobs(),
    getRecentActivities(),
    getActivityWeekSummary(),
    getJobsActivityForPeriod(),
    getActivityDataForPeriod(),
    getJobsActivityForPeriod(30),
    getActivityDataForPeriod(30),
    getActivityCalendarData(),
    getDailyGoalValues(today.slice(0, 7)),
    getGoalStreaks(),
  ]);
  const activityCalendarDataKeys = Object.keys(activityCalendarData);
  return (
    <>
      <div className="grid gap-2 @3xl/main:col-span-2">
        <div className="@container grid grid-cols-1 auto-rows-max items-start gap-2 md:gap-2">
          <div className="grid gap-2 @lg:grid-cols-4">
            <JobsApplied />
            <JobsActivityCard
              data={[
                { label: "7d", summary: summary7Days },
                { label: "30d", summary: summary30Days },
              ]}
            />
          </div>
          <WeeklyBarChartToggle
            ranges={[
              {
                label: "7d",
                title: "Weekly",
                charts: weeklyCharts(weeklyData, activitiesData),
              },
              {
                label: "30d",
                title: "Monthly",
                charts: weeklyCharts(monthlyData, monthlyActivitiesData),
              },
            ]}
          />
        </div>
        <div className="w-full">
          <ActivityCalendar
            years={activityCalendarDataKeys}
            dataByYear={activityCalendarData}
          />
        </div>
        <RecentActivitiesCard
          activities={recentActivities}
          summary={activityWeek}
          today={today}
        />
      </div>
      <div className="mt-2 flex min-w-0 flex-col gap-2 @3xl/main:mt-0 @3xl/main:self-stretch">
        <DailyGoalsCalendar
          today={today}
          initialData={dailyGoals.success ? dailyGoals.data : null}
          initialStreaks={goalStreaks.success ? goalStreaks.data : null}
        />
        {/* The absolute card keeps the job list from setting the row height */}
        <div className="h-[900px] @3xl/main:relative @3xl/main:h-auto @3xl/main:min-h-64 @3xl/main:flex-1">
          <RecentJobsCard jobs={recentJobs} today={today} />
        </div>
      </div>
    </>
  );
}
