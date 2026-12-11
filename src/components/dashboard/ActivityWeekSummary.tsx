import { formatMinutes } from "@/lib/dashboard/recent";
import { cn } from "@/lib/utils";
import { TypeMinutes, WeekSummary } from "@/models/dashboard.model";

// Rank in the week decides the color; rank 5 and below share slate
const RANK_COLORS = [
  {
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
    dot: "bg-amber-500 dark:bg-amber-400",
  },
  {
    pill: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
    dot: "bg-blue-500 dark:bg-blue-400",
  },
  {
    pill: "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-300",
    dot: "bg-violet-500 dark:bg-violet-400",
  },
  {
    pill: "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-300",
    dot: "bg-teal-500 dark:bg-teal-400",
  },
];

const OTHER_COLOR = {
  pill: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300",
  dot: "bg-slate-500 dark:bg-slate-400",
};

export function typeColor(byType: TypeMinutes[], label: string) {
  const rank = byType.findIndex((type) => type.label === label);
  return RANK_COLORS[rank] ?? OTHER_COLOR;
}

const percentOf = (minutes: number, total: number) =>
  Math.round((minutes / total) * 100);

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs dark:border-[#1e293b] dark:bg-[#111c33]">
      <p className="text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function Tiles({ summary }: { summary: WeekSummary }) {
  const { totalMinutes, priorMinutes, sessions, breakMinutes, byType } = summary;
  const trend = totalMinutes - priorMinutes;
  const sign = trend > 0 ? "+" : trend < 0 ? "-" : "";
  const average = sessions ? Math.round(totalMinutes / sessions) : 0;
  const top = totalMinutes > 0 ? byType[0] : undefined;

  return (
    <div className="grid grid-cols-1 gap-3 @md/recent:grid-cols-3">
      <Tile label="Last 7 days">
        <p className="text-[22px] font-semibold tabular-nums">
          {formatMinutes(totalMinutes)}
        </p>
        <p
          className={cn(
            trend > 0
              ? "font-medium text-green-700 dark:text-[#4ade80]"
              : "text-muted-foreground",
          )}
        >
          {`${sign}${formatMinutes(Math.abs(trend))} vs last week`}
        </p>
      </Tile>
      <Tile label="Sessions">
        <p className="text-[22px] font-semibold tabular-nums">{sessions}</p>
        <p className="text-muted-foreground">
          {`Avg ${formatMinutes(average)}`}
          {breakMinutes ? ` · ${formatMinutes(breakMinutes)} on breaks` : ""}
        </p>
      </Tile>
      <Tile label="Most time on">
        <p className="truncate text-xl font-semibold leading-[27px]">
          {top?.label ?? "–"}
        </p>
        {top && (
          <p className="text-muted-foreground">
            {`${formatMinutes(top.minutes)} · ${percentOf(top.minutes, totalMinutes)}% of the week`}
          </p>
        )}
      </Tile>
    </div>
  );
}

function WeekSplit({ summary }: { summary: WeekSummary }) {
  const { totalMinutes, byType } = summary;
  const otherMinutes = byType
    .slice(RANK_COLORS.length)
    .reduce((sum, type) => sum + type.minutes, 0);
  const segments = [
    ...byType.slice(0, RANK_COLORS.length),
    { label: "Other", minutes: otherMinutes },
  ].filter((segment) => segment.minutes > 0);
  // The appended "Other" has no rank, even if a real type shares its name
  const dotOf = (index: number, label: string) =>
    index < Math.min(byType.length, RANK_COLORS.length)
      ? typeColor(byType, label).dot
      : OTHER_COLOR.dot;
  const description = segments
    .map((s) => `${s.label} ${percentOf(s.minutes, totalMinutes)}%`)
    .join(", ");

  return (
    <div className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={`Week split: ${description}`}
        className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
      >
        {segments.map((segment, index) => (
          <div
            key={index}
            className={cn("basis-0", dotOf(index, segment.label))}
            style={{ flexGrow: segment.minutes }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-[#cbd5e1]">
        {segments.map((segment, index) => (
          <span key={index} className="inline-flex items-center gap-1.5">
            <span
              className={cn("size-2 rounded-[2px]", dotOf(index, segment.label))}
            />
            {`${segment.label} ${formatMinutes(segment.minutes)}`}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ActivityWeekSummary({ summary }: { summary: WeekSummary }) {
  return (
    <div className="flex shrink-0 flex-col gap-5">
      <Tiles summary={summary} />
      {summary.totalMinutes > 0 && <WeekSplit summary={summary} />}
    </div>
  );
}
