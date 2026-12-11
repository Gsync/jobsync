import { format, isSameDay, isSameYear, subDays } from "date-fns";
import { removeHtmlTags } from "@/lib/ai/tools/text-processing";
import {
  PipelineCounts,
  RecentActivity,
  WeekSummary,
} from "@/models/dashboard.model";

export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return `${hours}h ${String(rest).padStart(2, "0")}m`;
}

export function dayLabel(date: Date, today: Date): string {
  if (isSameDay(date, today)) return `Today, ${format(date, "EEE MMM d")}`;
  if (isSameDay(date, subDays(today, 1)))
    return `Yesterday, ${format(date, "EEE MMM d")}`;
  return format(date, isSameYear(date, today) ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

export function groupByDay<T>(
  items: T[],
  dateOf: (item: T) => Date | null | undefined,
  today: Date,
): { label: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const date = dateOf(item);
    const label = date ? dayLabel(date, today) : "No date";
    groups.set(label, [...(groups.get(label) ?? []), item]);
  }
  return Array.from(groups, ([label, rows]) => ({ label, items: rows }));
}

const sumMinutes = (rows: { duration: number | null }[]) =>
  rows.reduce((sum, row) => sum + (row.duration ?? 0), 0);

export function summarizeWeek(
  current: {
    id: string;
    duration: number | null;
    breakMinutes: number;
    activityType: { label: string } | null;
  }[],
  prior: { duration: number | null }[],
): WeekSummary {
  const byLabel = new Map<string, number>();
  for (const row of current) {
    const label = row.activityType?.label || "Unknown";
    byLabel.set(label, (byLabel.get(label) ?? 0) + (row.duration ?? 0));
  }
  // Rows arrive newest first, so a stable sort keeps the most recent tie
  const [longest] = [...current].sort(
    (a, b) => (b.duration ?? 0) - (a.duration ?? 0),
  );

  return {
    totalMinutes: sumMinutes(current),
    priorMinutes: sumMinutes(prior),
    sessions: current.length,
    breakMinutes: current.reduce((sum, row) => sum + row.breakMinutes, 0),
    byType: Array.from(byLabel, ([label, minutes]) => ({ label, minutes })).sort(
      (a, b) => b.minutes - a.minutes,
    ),
    longestActivityId: longest?.duration ? longest.id : null,
  };
}

function activitySubject(
  activity: RecentActivity,
  longestActivityId: string | null,
): string {
  if (activity.task) return `Task: ${activity.task.title}`;
  // Trimmed again: entities are decoded after removeHtmlTags trims
  const note = removeHtmlTags(activity.description ?? undefined).trim();
  if (note) return `Note: ${note}`;
  return activity.id === longestActivityId ? "Longest session this week" : "";
}

export function activityDetail(
  activity: RecentActivity,
  longestActivityId: string | null,
): string {
  const breakText = activity.breakMinutes
    ? `${formatMinutes(activity.breakMinutes)} break`
    : "";
  return [activitySubject(activity, longestActivityId), breakText]
    .filter(Boolean)
    .join(" · ");
}

export function countPipeline(statusValues: string[]): PipelineCounts {
  const count = (...values: string[]) =>
    statusValues.filter((value) => values.includes(value)).length;
  return {
    applied: count("applied"),
    interview: count("interview"),
    offer: count("offer", "offer-accepted", "offer-declined"),
    rejected: count("rejected"),
  };
}
