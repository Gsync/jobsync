"use client";

import { ActivityWeekSummary, typeColor } from "./ActivityWeekSummary";
import { RecentCardShell } from "./RecentCardShell";
import { Button } from "@/components/ui/button";
import { useActivity } from "@/context/ActivityContext";
import { useActivitySwitchConfirm } from "@/hooks/useActivitySwitchConfirm";
import {
  activityDetail,
  formatMinutes,
  groupByDay,
} from "@/lib/dashboard/recent";
import { cn } from "@/lib/utils";
import { RecentActivity, WeekSummary } from "@/models/dashboard.model";
import { format, parseISO } from "date-fns";
import { CirclePlay } from "lucide-react";

function ActivityRow({
  activity,
  summary,
  onResume,
}: {
  activity: RecentActivity;
  summary: WeekSummary;
  onResume: () => void;
}) {
  const type = activity.activityType?.label || "Unknown";
  const color = typeColor(summary.byType, type);

  return (
    <div
      data-testid="recent-activity-row"
      className="group grid grid-cols-[72px_20px_minmax(0,1fr)]"
    >
      <p className="pt-2.5 text-xs tabular-nums text-muted-foreground">
        {format(activity.startTime, "h:mm a")}
      </p>
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "mt-[13px] size-2.5 rounded-full ring-[3px] ring-card",
            color.dot,
          )}
        />
        <span className="w-0.5 flex-1 bg-slate-200 dark:bg-[#1e293b]" />
      </div>
      <div className="flex min-w-0 items-center gap-3 pb-3 pl-2 pr-1 pt-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-medium">
              {activity.activityName}
            </p>
            <p className="shrink-0 text-[13px] font-semibold tabular-nums">
              {formatMinutes(activity.duration ?? 0)}
            </p>
          </div>
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-px font-medium",
                color.pill,
              )}
            >
              <span className={cn("size-1.5 rounded-full", color.dot)} />
              {type}
            </span>
            <span className="min-w-0 truncate">
              {activityDetail(activity, summary.longestActivityId)}
            </span>
          </div>
        </div>
        <Button
          aria-label={`Resume ${activity.activityName}`}
          data-testid="recent-activity-start-btn"
          size="icon"
          variant="ghost"
          onClick={onResume}
          className="size-9 shrink-0 text-green-600 opacity-55 [&_svg]:size-6 focus-visible:opacity-100 group-hover:opacity-100 dark:text-[#4ade80]"
        >
          <CirclePlay aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function RecentActivitiesCard({
  activities,
  summary,
  today,
}: {
  activities: RecentActivity[];
  summary: WeekSummary;
  // yyyy-MM-dd
  today: string;
}) {
  const { startActivity } = useActivity();
  const { requestStart, confirmDialog } = useActivitySwitchConfirm();
  const days = groupByDay(activities, (a) => a.startTime, parseISO(today));

  return (
    <>
      <RecentCardShell
        title="Recent Activities"
        viewAllHref="/dashboard/activities"
        footerText="Click the play icon to resume same activity"
        addHref="/dashboard/activities?add-activity=true"
        addLabel="Log an activity"
        className="h-[900px]"
      >
        <ActivityWeekSummary summary={summary} />
        <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {days.length === 0 && (
            <p className="text-sm text-muted-foreground">No recent activities</p>
          )}
          {days.map(({ label, items }) => (
            <div key={label} className="flex flex-col gap-2">
              <div className="flex items-baseline gap-2">
                <p className="text-[13px] font-semibold">{label}</p>
                <p className="text-xs text-muted-foreground">
                  {`${items.length} ${items.length === 1 ? "session" : "sessions"} · ${formatMinutes(items.reduce((sum, a) => sum + (a.duration ?? 0), 0))}`}
                </p>
              </div>
              <div className="flex flex-col">
                {items.map((activity) => (
                  <ActivityRow
                    key={activity.id}
                    activity={activity}
                    summary={summary}
                    onResume={() =>
                      requestStart(() => startActivity(activity.id))
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </RecentCardShell>
      {confirmDialog}
    </>
  );
}
