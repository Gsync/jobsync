import { TopActivityType } from "@/actions/dashboard.actions";

// Donut hues, validated for colorblind separation against each theme's
// card surface. The app's own --chart-* tokens fail that check here:
// light --chart-3 (#274754) reads as near-black grey in a donut.
export const SERIES_COLORS = {
  light: ["#2a9d90", "#c97e22", "#6d4fc7"],
  dark: ["#16a89a", "#c08438", "#8b72e8"],
} as const;

export const OTHER_COLOR = { light: "#94a3b8", dark: "#64748b" } as const;

// Display label only; the server's bucket key is OTHER_SLICE_ID below.
export const OTHER_ACTIVITY_LABEL = "Other";

export const OTHER_SLICE_ID = "__other__";

// A real activity type can itself be named "Other". When it is, the
// synthetic bucket needs a distinct display label so the two don't render
// as two identically-labeled slices/bars.
export function otherBucketLabel(topLabels: string[]): string {
  return topLabels.includes(OTHER_ACTIVITY_LABEL)
    ? "Other activity types"
    : OTHER_ACTIVITY_LABEL;
}

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
  breakdown?: TopActivityType[];
}

// Hues are assigned by rank and never cycled, so a slice keeps its color
// for as long as the activity keeps its position.
export function buildDonutSlices(
  topActivities: TopActivityType[],
  otherHours: number,
  theme: "light" | "dark",
  otherActivities: TopActivityType[] = [],
): DonutSlice[] {
  const slices: DonutSlice[] = topActivities
    .filter((activity) => activity.hours > 0)
    .map((activity, index) => ({
      id: activity.label,
      label: activity.label,
      value: activity.hours,
      color: SERIES_COLORS[theme][index],
    }));

  if (otherHours > 0) {
    slices.push({
      id: OTHER_SLICE_ID,
      label: otherBucketLabel(topActivities.map((activity) => activity.label)),
      value: otherHours,
      color: OTHER_COLOR[theme],
      breakdown: otherActivities.filter((activity) => activity.hours > 0),
    });
  }

  return slices;
}

// Arc link label text, kept neutral rather than tinted from the slice so
// the grey "Other" hue never has to double as readable body text.
export const ARC_LABEL_TEXT_COLOR = {
  light: "#334155",
  dark: "#e2e8f0",
} as const;

// Arc link label geometry. The gutters are the least room a label gets;
// anything that runs past the SVG's edge is clipped.
const ARC_LABEL_CHAR_WIDTH = 6.5;
const ARC_LABEL_DIAGONAL_LENGTH = 10;
export const ARC_LABEL_STRAIGHT_LENGTH = 12;
export const ARC_LABEL_TEXT_OFFSET = 4;
// Two 11px lines and a little air.
const ARC_LABEL_HEIGHT = 26;
const MAX_ARC_LABEL_GUTTER = 100;
const MIN_ARC_LABEL_GUTTER = 76;

// The chart box is 200px tall with 26px above and below the donut.
export const CHART_HEIGHT = 200;
const CHART_VERTICAL_MARGIN = 26;
const MAX_DONUT_DIAMETER = CHART_HEIGHT - CHART_VERTICAL_MARGIN * 2;
const INNER_RADIUS_RATIO = 0.72;

// Width the card assumes before it has measured itself.
const FULL_CHART_WIDTH = MAX_ARC_LABEL_GUTTER * 2 + MAX_DONUT_DIAMETER;

export interface DonutLayout {
  gutter: number;
  holeDiameter: number;
}

// nivo sizes the donut from min(width - gutters, height), so fixed gutters
// make a narrow card shrink the donut into its own centre text. Letting the
// gutters give way first spends label characters instead, and the caller
// gets back the hole it has left to fit that centre text into.
export function donutLayout(width: number): DonutLayout {
  const available = width > 0 ? width : FULL_CHART_WIDTH;
  const gutter = Math.max(
    MIN_ARC_LABEL_GUTTER,
    Math.min(MAX_ARC_LABEL_GUTTER, (available - MAX_DONUT_DIAMETER) / 2),
  );
  const diameter = Math.max(
    0,
    Math.min(MAX_DONUT_DIAMETER, available - gutter * 2),
  );

  return {
    gutter,
    holeDiameter: diameter * INNER_RADIUS_RATIO,
  };
}

// Characters that fit between a label's inner end, measured from the donut's
// center, and the chart's edge.
export function arcLabelMaxChars(chartWidth: number, textX: number): number {
  const room = chartWidth / 2 - Math.abs(textX);
  return Math.max(1, Math.floor(room / ARC_LABEL_CHAR_WIDTH));
}

// The label renders as two lines, so the name is trimmed rather than left
// to run off the card edge.
export function arcLabelLines(
  slice: DonutSlice,
  maxChars: number,
): [string, string] {
  const name =
    slice.label.length > maxChars
      ? `${slice.label.slice(0, maxChars - 1).trimEnd()}…`
      : slice.label;

  return [name, `${slice.value}h`];
}

// Degrees that center the largest slice on the right, so the small ones land
// on the left, where stacked labels have room and their links stay short.
export function donutStartAngle(slices: DonutSlice[]): number {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (total === 0) return 0;

  const largest = slices.reduce(
    (best, slice, index) => (slice.value > slices[best].value ? index : best),
    0,
  );
  const before = slices
    .slice(0, largest)
    .reduce((sum, slice) => sum + slice.value, 0);

  return 90 - ((before + slices[largest].value / 2) / total) * 360;
}

export interface ArcLabelPosition {
  side: 1 | -1;
  start: { x: number; y: number };
  elbow: { x: number; y: number };
}

// Averaging a pass that only pushes down with one that only pushes up keeps
// a crowded group centered on its slices. Takes and returns ascending values.
function spreadVertically(ys: number[], limit: number): number[] {
  const down = [...ys];
  const up = [...ys];
  for (let i = 1; i < ys.length; i++) {
    down[i] = Math.max(down[i], down[i - 1] + ARC_LABEL_HEIGHT);
  }
  for (let i = ys.length - 2; i >= 0; i--) {
    up[i] = Math.min(up[i], up[i + 1] - ARC_LABEL_HEIGHT);
  }

  return ys.map((_, i) => {
    const highest = -limit + i * ARC_LABEL_HEIGHT;
    const lowest = limit - (ys.length - 1 - i) * ARC_LABEL_HEIGHT;
    return Math.min(lowest, Math.max(highest, (down[i] + up[i]) / 2));
  });
}

// nivo puts each label at its own slice's angle and never checks for
// collisions, so neighbouring small slices print over each other. Positions
// are relative to the donut's center, in the order the arcs came in.
export function arcLabelPositions(
  arcs: { startAngle: number; endAngle: number }[],
  radius: number,
): ArcLabelPosition[] {
  const elbowRadius = radius + ARC_LABEL_DIAGONAL_LENGTH;
  const labels = arcs.map((arc, index) => {
    const angle = (arc.startAngle + arc.endAngle) / 2;
    const x = Math.sin(angle);
    const y = -Math.cos(angle);
    const side: 1 | -1 = x >= 0 ? 1 : -1;
    return { index, side, start: { x: x * radius, y: y * radius }, y };
  });

  return ([1, -1] as const)
    .flatMap((side) => {
      const group = labels
        .filter((label) => label.side === side)
        .sort((a, b) => a.y - b.y);
      const ys = spreadVertically(
        group.map((label) => label.y * elbowRadius),
        elbowRadius,
      );
      return group.map(({ index, start }, i) => ({
        index,
        side,
        start,
        elbow: {
          x: side * Math.sqrt(Math.max(0, elbowRadius ** 2 - ys[i] ** 2)),
          y: ys[i],
        },
      }));
    })
    .sort((a, b) => a.index - b.index)
    .map(({ side, start, elbow }) => ({ side, start, elbow }));
}
