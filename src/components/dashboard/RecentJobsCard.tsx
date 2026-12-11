"use client";

import { RecentCardShell } from "./RecentCardShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getJobStatusBadgeColor } from "@/lib/badge-colors";
import { countPipeline, groupByDay } from "@/lib/dashboard/recent";
import { cn } from "@/lib/utils";
import { RecentJob } from "@/models/dashboard.model";
import { parseISO } from "date-fns";
import Image from "next/image";
import Link from "next/link";

const DEFAULT_LOGO = "/images/jobsync-logo.svg";

const PIPELINE = [
  { key: "applied", label: "Applied", color: "text-blue-600 dark:text-blue-400" },
  { key: "interview", label: "Interview", color: "text-violet-600 dark:text-violet-400" },
  { key: "offer", label: "Offer", color: "text-emerald-600 dark:text-emerald-400" },
  { key: "rejected", label: "Rejected", color: "text-red-600 dark:text-red-400" },
] as const;

function PipelineStrip({ jobs }: { jobs: RecentJob[] }) {
  const counts = countPipeline(jobs.map((job) => job.Status.value));

  return (
    <div
      data-testid="recent-jobs-pipeline"
      className="grid shrink-0 grid-cols-4 divide-x divide-slate-200 rounded-[10px] border border-slate-200 bg-slate-50 dark:divide-[#1e293b] dark:border-[#1e293b] dark:bg-[#111c33]"
    >
      {PIPELINE.map(({ key, label, color }) => (
        <div key={key} className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
          <span className={cn("text-lg font-semibold", color)}>
            {counts[key]}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

function JobMark({ job }: { job: RecentJob }) {
  if (job.matchScore === null) {
    return (
      <Avatar className="size-11 shrink-0">
        <AvatarImage src={job.Company.logoUrl || DEFAULT_LOGO} alt="" />
        <AvatarFallback>
          <Image src={DEFAULT_LOGO} alt="" width={44} height={44} />
        </AvatarFallback>
      </Avatar>
    );
  }

  return (
    <span
      role="img"
      aria-label={`${job.matchScore}% match`}
      className="flex size-11 shrink-0 items-center justify-center rounded-full [--ring-track:#e2e8f0] dark:[--ring-track:#334155]"
      style={{
        background: `conic-gradient(#22c55e ${job.matchScore}%, var(--ring-track) 0)`,
      }}
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-card text-xs font-semibold tabular-nums">
        {job.matchScore}%
      </span>
    </span>
  );
}

// The title link stretches over the row; the company link sits above it
function JobRow({ job }: { job: RecentJob }) {
  return (
    <div className="relative flex items-center gap-3 rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-[#1e293b]">
      <JobMark job={job} />
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <Link
          href={`/dashboard/myjobs/${job.id}`}
          className="truncate text-sm font-medium after:absolute after:inset-0"
        >
          {job.JobTitle.label}
        </Link>
        <p className="truncate text-xs text-muted-foreground">
          <Link
            href={`/dashboard/admin/companies/${job.Company.id}`}
            className="relative z-10 hover:underline"
          >
            {job.Company.label}
          </Link>
          {job.salaryRange ? ` · ${job.salaryRange}` : ""}
        </p>
      </div>
      <StatusBadge
        label={job.Status.label}
        color={getJobStatusBadgeColor(job.Status.value)}
        className="shrink-0 rounded-md px-2 py-px text-[11px] font-medium"
      />
    </div>
  );
}

export function RecentJobsCard({
  jobs,
  today,
}: {
  jobs: RecentJob[];
  // yyyy-MM-dd
  today: string;
}) {
  const days = groupByDay(jobs, (job) => job.appliedDate, parseISO(today));

  return (
    <RecentCardShell
      title="Recent Jobs"
      viewAllHref="/dashboard/myjobs"
      footerText="Click a job or company to view details"
      addHref="/dashboard/myjobs?add-job=true"
      addLabel="Add an application"
      className="h-full gap-[18px] @3xl/main:absolute @3xl/main:inset-0"
    >
      <PipelineStrip jobs={jobs} />
      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {days.length === 0 && (
          <p className="px-2 text-sm text-muted-foreground">No recent jobs</p>
        )}
        {days.map(({ label, items }) => (
          <div key={label} className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2 px-2">
              <p className="text-[13px] font-semibold">{label}</p>
              <p className="text-xs text-muted-foreground">
                {`${items.length} ${items.length === 1 ? "application" : "applications"}`}
              </p>
            </div>
            <div className="flex flex-col">
              {items.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </RecentCardShell>
  );
}
