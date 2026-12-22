"use client";

import { createContext, useContext } from "react";
import { Pie, PieCustomLayerProps } from "@nivo/pie";
import { useTheme } from "next-themes";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  JobsActivitySummary,
  TopActivityType,
} from "@/actions/dashboard.actions";
import { useElementWidth } from "@/hooks/useElementWidth";
import { usePersistedTabIndex } from "@/hooks/usePersistedTabIndex";
import { APP_CONSTANTS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import {
  ARC_LABEL_STRAIGHT_LENGTH,
  ARC_LABEL_TEXT_COLOR,
  ARC_LABEL_TEXT_OFFSET,
  arcLabelLines,
  arcLabelMaxChars,
  arcLabelPositions,
  buildDonutSlices,
  CHART_HEIGHT,
  donutLayout,
  DonutSlice,
  donutStartAngle,
} from "./jobsActivityChart";

interface JobsActivityCardProps {
  data: {
    label: string;
    summary: JobsActivitySummary;
  }[];
}

// Hole the total needs before the hours, jobs and trend lines all clear the
// ring; under it the trend goes and the other two step down a size.
const FULL_TOTAL_HOLE = 96;

// A custom layer rather than nivo's arcLinkLabelComponent: that one sees a
// single label at a time, and keeping labels apart needs all of them.
// These arrive by context because a new layer type would remount the whole
// label subtree on every frame the card resizes.
const ArcLabelContext = createContext({ chartWidth: 0, textColor: "" });

function ArcLabelsLayer({
  dataWithArc,
  centerX,
  centerY,
  radius,
}: PieCustomLayerProps<DonutSlice>) {
  const { chartWidth, textColor } = useContext(ArcLabelContext);
  const positions = arcLabelPositions(
    dataWithArc.map((datum) => datum.arc),
    radius,
  );

  return (
    <g transform={`translate(${centerX},${centerY})`}>
      {dataWithArc.map((datum, index) => {
        const { side, start, elbow } = positions[index];
        const linkEnd = elbow.x + side * ARC_LABEL_STRAIGHT_LENGTH;
        const textX = linkEnd + side * ARC_LABEL_TEXT_OFFSET;
        const [name, hours] = arcLabelLines(
          datum.data,
          arcLabelMaxChars(chartWidth, textX),
        );

        return (
          <g key={datum.id}>
            <path
              fill="none"
              stroke={datum.data.color}
              strokeWidth={2}
              d={`M${start.x},${start.y}L${elbow.x},${elbow.y}H${linkEnd}`}
            />
            <text
              transform={`translate(${textX},${elbow.y})`}
              textAnchor={side === 1 ? "start" : "end"}
              dominantBaseline="central"
              fill={textColor}
              fontSize={11}
            >
              <tspan x={0} dy="-0.5em">
                {name}
              </tspan>
              <tspan x={0} dy="1.15em" fontWeight={600}>
                {hours}
              </tspan>
            </text>
          </g>
        );
      })}
    </g>
  );
}

export default function JobsActivityCard({ data }: JobsActivityCardProps) {
  const [activeIndex, selectTab] = usePersistedTabIndex(
    APP_CONSTANTS.DASHBOARD_JOBS_ACTIVITY_STORAGE_KEY,
    data.map((item) => item.label),
  );
  const [chartRef, chartWidth] = useElementWidth<HTMLDivElement>();
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "light" ? "light" : "dark";
  const current = data[activeIndex];
  const {
    jobsApplied,
    jobsTrend,
    topActivities,
    otherActivities,
    otherHours,
    totalHours,
  } = current.summary;
  const slices = buildDonutSlices(
    topActivities,
    otherHours,
    theme,
    otherActivities,
  );
  const layout = donutLayout(chartWidth);
  const startAngle = donutStartAngle(slices);
  const roomyTotal = layout.holeDiameter >= FULL_TOTAL_HOLE;

  return (
    <Card className="@lg:col-span-2">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-lg text-green-700 dark:text-green-600 min-w-0 truncate">
            Jobs &amp; Activity
          </CardTitle>
          <div
            className="flex shrink-0 rounded-md border text-xs"
            data-testid="jobs-activity-toggle-group"
          >
            {data.map((item, index) => (
              <button
                key={item.label}
                onClick={() => selectTab(index)}
                className={cn(
                  "px-2 py-1 transition-colors",
                  index === 0 && "rounded-l-md",
                  index === data.length - 1 && "rounded-r-md",
                  activeIndex === index
                    ? "bg-primary text-primary-foreground"
                    : "hover:bg-muted",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div ref={chartRef} className="relative h-[200px] w-full">
          {slices.length === 0 ? (
            <div className="flex h-full w-full items-center justify-center">
              <div className="h-[132px] w-[132px] rounded-full border-[18px] border-muted" />
              <p className="absolute inset-x-0 bottom-0 text-center text-sm text-muted-foreground">
                No activities recorded
              </p>
            </div>
          ) : (
            chartWidth > 0 && (
              <ArcLabelContext.Provider
                value={{
                  chartWidth,
                  textColor: ARC_LABEL_TEXT_COLOR[theme],
                }}
              >
                <Pie
                  data={slices}
                  // Sized from the card's own measurement rather than a second
                  // one of nivo's: two observers on this box update a frame
                  // apart, and the frame where the new gutters met the old
                  // width collapsed the donut to half its radius.
                  width={chartWidth}
                  height={CHART_HEIGHT}
                  // Width changes land on every frame of the panel's 200ms
                  // transition, so the donut tracks them instead of springing
                  // toward each one in turn.
                  animate={false}
                  margin={{
                    top: 26,
                    right: layout.gutter,
                    bottom: 26,
                    left: layout.gutter,
                  }}
                  startAngle={startAngle}
                  endAngle={startAngle + 360}
                  innerRadius={0.72}
                  padAngle={2}
                  cornerRadius={2}
                  activeOuterRadiusOffset={4}
                  colors={{ datum: "data.color" }}
                  borderWidth={0}
                  enableArcLabels={false}
                  layers={["arcs", ArcLabelsLayer]}
                  theme={{
                    text: { fontSize: 11 },
                    tooltip: {
                      container: { background: "#1e293b", color: "#fff" },
                    },
                  }}
                  tooltip={({ datum }) => (
                    <div
                      style={{
                        background: "#1e293b",
                        color: "#fff",
                        padding: "6px 12px",
                        borderRadius: "4px",
                        fontSize: "12px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <strong>{datum.data.label}</strong> — {datum.value}h
                      {datum.data.breakdown?.map((activity: TopActivityType) => (
                        <div key={activity.label}>
                          {activity.label} — {activity.hours}h
                        </div>
                      ))}
                    </div>
                  )}
                />
              </ArcLabelContext.Provider>
            )
          )}
          <div
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-px text-center"
            data-testid="jobs-activity-total"
          >
            <span
              className={cn(
                "font-bold leading-tight tabular-nums",
                roomyTotal ? "text-xl" : "text-base",
              )}
            >
              {totalHours}h
            </span>
            <span
              className={cn(
                "text-muted-foreground tabular-nums",
                roomyTotal ? "text-sm" : "text-xs",
              )}
            >
              {jobsApplied} {jobsApplied === 1 ? "job" : "jobs"}
            </span>
            {jobsTrend !== 0 && roomyTotal && (
              <span
                className={cn(
                  "flex items-center gap-0.5 text-[10px] tabular-nums",
                  jobsTrend > 0 ? "text-emerald-600" : "text-rose-600",
                )}
              >
                {jobsTrend > 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {Math.abs(jobsTrend)}%
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
