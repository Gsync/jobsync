"use client";

import { format } from "date-fns";
import { useHydrated } from "@/hooks/useHydrated";

export function formatJobDate(value: Date | string, includeYear = true): string {
  return new Date(value).toLocaleDateString(globalThis.navigator?.language, {
    day: "numeric",
    month: "short",
    year: includeYear ? "numeric" : undefined,
  });
}

type JobDateProps = {
  value: Date | string;
  showTime?: boolean;
};

// The server doesn't know the browser's locale or time zone.
export function JobDate({ value, showTime }: JobDateProps) {
  if (!useHydrated()) return null;
  const date = formatJobDate(value);
  return showTime ? `${date}, ${format(value, "h:mm a")}` : date;
}
