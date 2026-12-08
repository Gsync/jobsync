"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/StatusBadge";
import { getJobStatusBadgeColor } from "@/lib/badge-colors";
import { useActivity } from "@/context/ActivityContext";
import { useActivitySwitchConfirm } from "@/hooks/useActivitySwitchConfirm";
import { JobResponse } from "@/models/job.model";
import { CirclePlay } from "lucide-react";
import { format } from "date-fns";
import Link from "next/link";

type RecentActivity = {
  id: string;
  activityName: string;
  duration: number | null;
  endTime: Date | null;
  activityType: { label: string } | null;
};

function formatDuration(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return totalMinutes === 0 ? "0min" : `${hours}h ${minutes}min`;
}

function RecentCard<T>({
  title,
  items,
  dateOf,
  missingDate,
  renderRow,
}: {
  title: string;
  items: T[];
  dateOf: (item: T) => Date | null | undefined;
  missingDate: string;
  renderRow: (item: T) => React.ReactNode;
}) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const date = dateOf(item);
    const label = date ? format(date, "EEE MMMM d, yyyy") : missingDate;
    const group = groups.get(label);
    if (group) group.push(item);
    else groups.set(label, [item]);
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="text-lg text-green-700 dark:text-green-600">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 px-4">
        {Array.from(groups, ([label, rows]) => (
          <div key={label} className="grid min-w-0 gap-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {label}
            </p>
            {rows.map(renderRow)}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function RecentJobsCard({ jobs }: { jobs: JobResponse[] }) {
  return (
    <RecentCard
      title="Recent Jobs"
      items={jobs}
      dateOf={(job) => job.appliedDate}
      missingDate="No date"
      renderRow={(job) => (
        <div key={job.id} className="flex items-center gap-4">
          <Avatar className="hidden h-8 w-8 sm:flex">
            <AvatarImage
              src={job.Company?.logoUrl || "/images/jobsync-logo.svg"}
              alt="Avatar"
            />
            <AvatarFallback>JS</AvatarFallback>
          </Avatar>
          <Link href={`/dashboard/myjobs/${job.id}`} className="min-w-0">
            <div className="grid gap-1">
              <p className="text-sm font-medium leading-none truncate">
                {job.JobTitle?.label}
              </p>
              <p className="text-sm text-muted-foreground truncate">
                {job.Company?.label}
                {job.Location?.label ? ` · ${job.Location.label}` : ""}
              </p>
            </div>
          </Link>
          {job.Status?.label ? (
            <StatusBadge
              label={job.Status.label}
              color={getJobStatusBadgeColor(job.Status.value)}
              className="ml-auto shrink-0 justify-center text-xs px-1.5 py-0 h-5"
            />
          ) : null}
        </div>
      )}
    />
  );
}

export function RecentActivitiesCard({ activities }: { activities: RecentActivity[] }) {
  const { startActivity } = useActivity();
  const { requestStart, confirmDialog } = useActivitySwitchConfirm();

  return (
    <>
      <RecentCard
        title="Recent Activities"
        items={activities}
        dateOf={(activity) => activity.endTime}
        missingDate="In progress"
        renderRow={(activity) => (
          <div
            key={activity.id}
            data-testid="recent-activity-row"
            className="relative flex items-center gap-2"
          >
            <Button
              title="Start Activity"
              data-testid="recent-activity-start-btn"
              size="icon"
              variant="ghost"
              onClick={() => requestStart(() => startActivity(activity.id))}
              className="h-9 w-9 shrink-0"
            >
              <span>
                <CirclePlay className="text-green-600 h-6 w-6" />
              </span>
            </Button>
            <div className="grid gap-1 min-w-0 flex-1">
              <p className="text-sm font-medium leading-none truncate">
                {activity.activityName}
              </p>
              <p className="text-sm text-muted-foreground">
                {activity.activityType?.label || "Unknown"}
              </p>
            </div>
            <div className="ml-auto text-right shrink-0">
              <p className="text-sm font-medium">
                {formatDuration(activity.duration ?? 0)}
              </p>
            </div>
          </div>
        )}
      />
      {confirmDialog}
    </>
  );
}
