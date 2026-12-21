import { addDays, differenceInCalendarDays, parseISO } from "date-fns";

export type DemoMeta = { anchorDay: string; timeZone: string };

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const JSON_KEYS = new Set(["matchData", "reviewData"]);
// Goal targets are keyed by month and must stay put
const UNSHIFTED_KEYS = new Set(["settings"]);

// The process time zone must be meta.timeZone, or days are counted wrongly
export function daysToShift(meta: DemoMeta, now: Date): number {
  return differenceInCalendarDays(now, parseISO(meta.anchorDay)) - 1;
}

export function shiftBackupData<T>(data: T, days: number): T {
  return shiftValue(data, days) as T;
}

function shiftValue(value: unknown, days: number): unknown {
  if (typeof value === "string") {
    // addDays keeps the local clock time across a clock change
    return ISO_DATE_TIME.test(value)
      ? addDays(new Date(value), days).toISOString()
      : value;
  }
  if (Array.isArray(value)) return value.map((item) => shiftValue(item, days));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, shiftField(key, item, days)]),
  );
}

function shiftField(key: string, value: unknown, days: number): unknown {
  if (UNSHIFTED_KEYS.has(key)) return value;
  if (JSON_KEYS.has(key) && typeof value === "string") {
    return JSON.stringify(shiftValue(JSON.parse(value), days));
  }
  return shiftValue(value, days);
}
