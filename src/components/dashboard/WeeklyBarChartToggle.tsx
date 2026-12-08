"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { ResponsiveBar } from "@nivo/bar";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { cn } from "@/lib/utils";
import { chartTheme } from "@/lib/chartTheme";
import { APP_CONSTANTS } from "@/lib/constants";
import { usePersistedTabIndex } from "@/hooks/usePersistedTabIndex";
import {
  SERIES_COLORS,
  OTHER_COLOR,
  OTHER_SLICE_ID,
  otherBucketLabel,
} from "./jobsActivityChart";

const SMALL_SCREEN_QUERY = "(max-width: 640px)";

function subscribeSmallScreen(onChange: () => void) {
  const mq = window.matchMedia(SMALL_SCREEN_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

type ChartConfig = {
  label: string;
  data: any[];
  keys: string[];
  groupMode?: "grouped" | "stacked";
  axisLeftLegend: string;
  tooltipLabel?: (key: string) => string;
  // Precomputed period total; without it the title sums the bars
  totalHours?: number;
};

type ChartRange = {
  label: string;
  title: string;
  charts: ChartConfig[];
};

type WeeklyBarChartToggleProps = {
  ranges: ChartRange[];
};

type ToggleGroupProps = {
  labels: string[];
  activeIndex: number;
  onSelect: (index: number) => void;
  className?: string;
  testId: string;
};

function ToggleGroup({
  labels,
  activeIndex,
  onSelect,
  className,
  testId,
}: ToggleGroupProps) {
  return (
    <div
      className={cn("flex shrink-0 rounded-md border text-xs", className)}
      data-testid={testId}
    >
      {labels.map((label, index) => (
        <button
          key={label}
          onClick={() => onSelect(index)}
          className={cn(
            "px-2 py-1 transition-colors",
            index === 0 && "rounded-l-md",
            index === labels.length - 1 && "rounded-r-md",
            activeIndex === index
              ? "bg-primary text-primary-foreground"
              : "hover:bg-muted",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function WeeklyBarChartToggle({
  ranges,
}: WeeklyBarChartToggleProps) {
  const isSmallScreen = useSyncExternalStore(
    subscribeSmallScreen,
    () => window.matchMedia(SMALL_SCREEN_QUERY).matches,
    () => false,
  );
  const [savedRangeIndex, selectRange] = usePersistedTabIndex(
    APP_CONSTANTS.DASHBOARD_WEEKLY_CHART_RANGE_STORAGE_KEY,
    ranges.map((range) => range.label),
  );
  // Small screens always show the first range; the saved pick is kept
  const range = ranges[isSmallScreen ? 0 : savedRangeIndex];
  const charts = range.charts;
  const [activeIndex, selectTab] = usePersistedTabIndex(
    APP_CONSTANTS.DASHBOARD_WEEKLY_CHART_STORAGE_KEY,
    charts.map((chart) => chart.label),
  );
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "light" ? "light" : "dark";
  const current = charts[activeIndex];
  const activityColors = useMemo(
    () =>
      new Map(
        current.keys.map((key, index) => [
          key,
          key === OTHER_SLICE_ID
            ? OTHER_COLOR[theme]
            : SERIES_COLORS[theme][index],
        ]),
      ),
    [current.keys, theme],
  );

  const roundedData = current.data.map((item) => {
    const newItem: any = { ...item };
    current.keys.forEach((key) => {
      if (typeof newItem[key] === "number") {
        newItem[key] = Math.round(newItem[key] * 100) / 100;
      }
    });
    return newItem;
  });

  const isJobsChart = current.label !== "Activities";
  const maxValue = isJobsChart
    ? Math.max(
        0,
        ...roundedData.flatMap((item) =>
          current.keys.map((key) =>
            typeof item[key] === "number" ? item[key] : 0,
          ),
        ),
      )
    : undefined;
  // At most five whole-number ticks, so the grid stays sparse.
  const tickStep = Math.max(1, Math.ceil((maxValue ?? 0) / 4));
  const intTickValues = isJobsChart
    ? Array.from(
        { length: Math.floor((maxValue as number) / tickStep) + 1 },
        (_, i) => i * tickStep,
      )
    : undefined;
  const isStacked = current.groupMode === "stacked";
  // Past a week, label every fifth day back from today so labels don't collide
  const sparseTicks = roundedData.length > 7;
  const bottomTickValues = sparseTicks
    ? roundedData
        .filter((_, i) => (roundedData.length - 1 - i) % 5 === 0)
        .map((item) => item.day)
    : undefined;
  const otherLabel = otherBucketLabel(
    current.keys.filter((key) => key !== OTHER_SLICE_ID),
  );
  const seriesLabel = (key: string) =>
    key === OTHER_SLICE_ID ? otherLabel : key;

  const total = roundedData.reduce(
    (sum, item) =>
      sum +
      current.keys.reduce(
        (keySum, key) =>
          keySum + (typeof item[key] === "number" ? item[key] : 0),
        0,
      ),
    0,
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <CardTitle className="text-lg text-green-700 dark:text-green-600 truncate">
              {range.title} {current.label}
            </CardTitle>
            <span className="text-sm text-muted-foreground whitespace-nowrap">
              {isJobsChart
                ? `${total} ${total === 1 ? "job" : "jobs"}`
                : `${(current.totalHours ?? total).toFixed(1)} hrs`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <ToggleGroup
              labels={charts.map((chart) => chart.label)}
              activeIndex={activeIndex}
              onSelect={selectTab}
              testId="weekly-chart-toggle-group"
            />
            {!isSmallScreen && (
              <ToggleGroup
                labels={ranges.map((item) => item.label)}
                activeIndex={savedRangeIndex}
                onSelect={selectRange}
                // Hides it before hydration too, when isSmallScreen is false
                className="max-sm:hidden"
                testId="weekly-chart-range-toggle-group"
              />
            )}
          </div>
        </div>
        <div className="flex min-h-4 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {isStacked &&
            current.keys.map((key) => (
              <span key={key} className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ background: activityColors.get(key) }}
                />
                {seriesLabel(key)}
              </span>
            ))}
        </div>
      </CardHeader>

      <CardContent className="p-3 pt-1">
        <div className="h-[200px]">
          <ResponsiveBar
            data={roundedData}
            keys={current.keys}
            indexBy="day"
            margin={{
              top: 20,
              right: 8,
              bottom: 28,
              left: 32,
            }}
            padding={0.6}
            groupMode={current.groupMode}
            colors={
              isStacked
                ? (bar) => activityColors.get(String(bar.id)) ?? "#94a3b8"
                : "#2a7ef0"
            }
            enableTotals={isStacked}
            // nivo draws a total over every day, so empty days get none
            valueFormat={(value) =>
              value === 0
                ? ""
                : current.label === "Activities"
                  ? value.toFixed(1)
                  : value.toFixed(0)
            }
            theme={chartTheme(theme)}
            axisTop={null}
            axisRight={null}
            enableGridX={false}
            enableGridY
            gridYValues={intTickValues ?? 4}
            enableLabel={false}
            axisBottom={{
              tickSize: 0,
              tickPadding: 8,
              tickRotation: 0,
              legendPosition: "middle",
              legendOffset: 32,
              truncateTickAt: 0,
              tickValues: bottomTickValues,
              format:
                isSmallScreen || sparseTicks
                  ? (value: string) => value.split(", ")[1] ?? value
                  : undefined,
            }}
            axisLeft={{
              tickSize: 0,
              tickPadding: 8,
              tickRotation: 0,
              truncateTickAt: 0,
              tickValues: intTickValues ?? 4,
            }}
            motionConfig="gentle"
            tooltip={({ id, value, indexValue, color, data }) => (
              <div
                style={{
                  background: "#1e293b",
                  color: "#fff",
                  padding: "6px 10px",
                  borderRadius: 4,
                  fontSize: 13,
                  whiteSpace: "nowrap",
                }}
              >
                <div style={{ marginBottom: 4 }}>{indexValue}</div>
                <span
                  style={{
                    display: "inline-block",
                    width: 10,
                    height: 10,
                    background: color,
                    borderRadius: 2,
                    marginRight: 6,
                  }}
                />
                {current.tooltipLabel
                  ? current.tooltipLabel(String(id))
                  : String(id) === "value"
                    ? current.axisLeftLegend
                        .toLowerCase()
                        .replace(/\(.*\)/, "")
                        .trim()
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                    : seriesLabel(String(id))}
                :{" "}
                <strong>
                  {current.label === "Activities"
                    ? Number(value).toFixed(1)
                    : value}
                </strong>
                {String(id) === OTHER_SLICE_ID &&
                  (data as any).otherBreakdown?.length > 0 &&
                  (data as any).otherBreakdown.map(
                    (activity: { label: string; hours: number }) => (
                      <div key={activity.label}>
                        {activity.label} – {activity.hours}h
                      </div>
                    ),
                  )}
              </div>
            )}
          />
        </div>
      </CardContent>
    </Card>
  );
}
