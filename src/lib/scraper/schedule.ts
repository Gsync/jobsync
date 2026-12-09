// Run times are 20-minute slots (fork addition): hour 0-23, minute 0 / 20 / 40.
export const SCHEDULE_MINUTES = [0, 20, 40] as const;

export function calculateNextRunAt(scheduleHour: number, scheduleMinute = 0): Date {
  const now = new Date();
  const next = new Date();

  next.setHours(scheduleHour, scheduleMinute, 0, 0);

  if (next <= now) {
    next.setDate(next.getDate() + 1);
  }

  return next;
}

// "08:20" for hour 8, minute 20.
export function formatRunTime(scheduleHour: number, scheduleMinute = 0): string {
  return `${scheduleHour.toString().padStart(2, "0")}:${scheduleMinute.toString().padStart(2, "0")}`;
}

export function isAutomationDue(nextRunAt: Date | null): boolean {
  if (!nextRunAt) return false;
  return new Date() >= nextRunAt;
}
