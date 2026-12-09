import { formatRunTime } from "@/lib/scraper/schedule";
import { APP_CONSTANTS } from "@/lib/constants";
import type { CreateAutomationInput } from "@/models/automation.schema";
import type { AtsConfigValue } from "../AtsSearchStep";

export type AtsKey = "greenhouse" | "lever" | "ashby";

export const EMPTY_ATS: AtsConfigValue = {
  companies: [],
  targetTitles: [],
  keywords: [],
  locations: [],
  strictLocation: false,
  topK: APP_CONSTANTS.MAX_JOBS_PER_RUN,
  saveUnanalyzed: true,
};

export const STEPS = [
  { id: "basics", title: "Basics", description: "Name your automation" },
  { id: "search", title: "Search", description: "Configure search criteria" },
  { id: "resume", title: "Resume", description: "Select resume for matching" },
  { id: "matching", title: "Matching", description: "Set match threshold" },
  { id: "schedule", title: "Schedule", description: "When to run" },
  { id: "review", title: "Review", description: "Confirm settings" },
];

// 20-minute run-time slots (fork addition): 00:00, 00:20, 00:40 … 23:40.
export const slotKey = (hour: number, minute = 0) => `${hour}:${minute}`;
export const RUN_SLOTS = Array.from({ length: 24 * 3 }, (_, i) => {
  const hour = Math.floor(i / 3);
  const minute = (i % 3) * 20;
  return { hour, minute, value: slotKey(hour, minute), label: formatRunTime(hour, minute) };
});

// The first free slot after (hour, minute), wrapping past midnight; the same slot if every one is taken.
export function nextFreeSlot(hour: number, minute: number, taken: Set<string>): { hour: number; minute: number } {
  const start = hour * 3 + Math.floor(minute / 20);
  for (let i = 1; i <= RUN_SLOTS.length; i++) {
    const s = RUN_SLOTS[(start + i) % RUN_SLOTS.length];
    if (!taken.has(s.value)) return { hour: s.hour, minute: s.minute };
  }
  return { hour, minute };
}

export function parseEditSourceConfig(
  sc?: string | null,
): CreateAutomationInput["sourceConfig"] | undefined {
  if (!sc) return undefined;
  try {
    const parsed = JSON.parse(sc);
    return parsed?.greenhouse || parsed?.lever || parsed?.ashby
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}

export interface WizardResume {
  id: string;
  title: string;
  sectionCount: number;
}
