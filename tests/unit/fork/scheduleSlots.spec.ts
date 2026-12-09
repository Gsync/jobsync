// Fork addition: 20-minute run-time slots and clone helpers.
import { calculateNextRunAt, formatRunTime } from "@/lib/scraper/schedule";
import { RUN_SLOTS, nextFreeSlot, slotKey } from "@/components/automations/automation-wizard/wizardConfig";
import { cloneName } from "@/components/automations/automation-wizard/useWizardForm";
import { CreateAutomationSchema } from "@/models/automation.schema";
import { SCHEDULER_CONSTANTS } from "@/lib/constants";

describe("20-minute run-time slots", () => {
  afterEach(() => vi.useRealTimers());

  it("schedules today at hh:mm when still ahead, else tomorrow", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 8, 10, 0));
    const later = calculateNextRunAt(8, 20);
    expect([later.getDate(), later.getHours(), later.getMinutes()]).toEqual([9, 8, 20]);
    const passed = calculateNextRunAt(8, 0);
    expect([passed.getDate(), passed.getHours(), passed.getMinutes()]).toEqual([10, 8, 0]);
    expect(calculateNextRunAt(9).getMinutes()).toBe(0);
  });

  it("lists 72 slots, three an hour, labelled hh:mm", () => {
    expect(RUN_SLOTS).toHaveLength(72);
    expect(RUN_SLOTS.slice(0, 4).map((s) => s.label)).toEqual(["00:00", "00:20", "00:40", "01:00"]);
    expect(RUN_SLOTS[71]).toMatchObject({ hour: 23, minute: 40, value: "23:40" });
    expect(formatRunTime(7, 40)).toBe("07:40");
  });

  it("the scheduler ticks every 20 minutes", () => {
    expect(SCHEDULER_CONSTANTS.CRON_EXPRESSION).toBe("0,20,40 * * * *");
  });

  it("accepts only :00, :20 and :40 and treats a missing minute as on the hour", () => {
    const base = { name: "A", jobBoard: "lever", resumeId: "00000000-0000-4000-8000-000000000001", matchThreshold: 80, scheduleHour: 8,
      sourceConfig: { lever: { companies: [{ name: "Acme", token: "acme" }] } } };
    expect(CreateAutomationSchema.safeParse({ ...base, scheduleMinute: 20 }).success).toBe(true);
    expect(CreateAutomationSchema.safeParse(base).success).toBe(true);
    expect(CreateAutomationSchema.safeParse({ ...base, scheduleMinute: 15 }).success).toBe(false);
  });

  it("finds the next free slot, wrapping past midnight", () => {
    expect(nextFreeSlot(8, 0, new Set([slotKey(8, 0)]))).toEqual({ hour: 8, minute: 20 });
    expect(nextFreeSlot(8, 0, new Set([slotKey(8, 0), slotKey(8, 20), slotKey(8, 40)]))).toEqual({ hour: 9, minute: 0 });
    expect(nextFreeSlot(23, 40, new Set([slotKey(23, 40)]))).toEqual({ hour: 0, minute: 0 });
  });

  it("names a clone '<name> (copy)' within 100 characters", () => {
    expect(cloneName("India TPM")).toBe("India TPM (copy)");
    expect(cloneName("x".repeat(100))).toHaveLength(100);
  });
});
