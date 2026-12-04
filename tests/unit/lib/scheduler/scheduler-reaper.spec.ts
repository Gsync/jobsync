import { PrismaClient } from "@/generated/prisma/client";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const m = {
    automationRun: { updateMany: vi.fn() },
    automation: { count: vi.fn(), findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
  };
  return {
    PrismaClient: vi.fn(function () {
      return m;
    }),
  };
});

vi.mock("node-cron", () => ({
  default: { schedule: vi.fn(), validate: vi.fn(() => true) },
}));

vi.mock("@/lib/notifications/prune", () => ({ pruneNotifications: vi.fn() }));
vi.mock("@/lib/aiUsage/prune", () => ({ pruneAiCalls: vi.fn() }));

import cron from "node-cron";
import { pruneNotifications } from "@/lib/notifications/prune";
import { pruneAiCalls } from "@/lib/aiUsage/prune";
import { clearInterruptedRuns, reapStaleRuns, startScheduler, stopScheduler } from "@/lib/scheduler";

describe("reapStaleRuns", () => {
  beforeEach(() => vi.clearAllMocks());

  it("flips stale running rows to failed", async () => {
    (prisma.automationRun.updateMany as any).mockResolvedValue({ count: 2 });

    const count = await reapStaleRuns();
    expect(count).toBe(2);

    const arg = (prisma.automationRun.updateMany as any).mock.calls[0][0];
    expect(arg.where.status).toBe("running");
    expect(arg.where.startedAt.lt).toBeInstanceOf(Date);
    expect(arg.data.status).toBe("failed");
    expect(arg.data.errorMessage).toBe("interrupted");
  });

  it("returns 0 when nothing is stale", async () => {
    (prisma.automationRun.updateMany as any).mockResolvedValue({ count: 0 });
    expect(await reapStaleRuns()).toBe(0);
  });
});

describe("clearInterruptedRuns", () => {
  const NOW = new Date(2026, 11, 3, 10, 0, 0);
  const UNFINISHED = { in: ["running", "cancelling"] };
  const updateRuns = vi.mocked(prisma.automationRun.updateMany);
  const findAutomations = vi.mocked(prisma.automation.findMany);
  const updateAutomation = vi.mocked(prisma.automation.update);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW });
    findAutomations.mockResolvedValue([]);
    updateAutomation.mockResolvedValue({} as never);
    updateRuns.mockResolvedValue({ count: 0 });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clears running and cancelling runs of any age", async () => {
    updateRuns.mockResolvedValue({ count: 3 });

    expect(await clearInterruptedRuns()).toBe(3);

    expect(updateRuns).toHaveBeenCalledExactlyOnceWith({
      where: { status: UNFINISHED },
      data: { status: "failed", errorMessage: "interrupted", completedAt: NOW },
    });
  });

  it("moves a due automation to its next scheduled time, before its run is marked failed", async () => {
    findAutomations.mockResolvedValue([{ id: "auto-1", scheduleHour: 9 }] as never);

    await clearInterruptedRuns();

    expect(updateAutomation).toHaveBeenCalledExactlyOnceWith({
      where: { id: "auto-1" },
      data: { nextRunAt: new Date(2026, 11, 4, 9, 0, 0) },
    });
    expect(updateAutomation.mock.invocationCallOrder[0]).toBeLessThan(
      updateRuns.mock.invocationCallOrder[0]!,
    );
  });

  it("looks only at due automations that have an unfinished run", async () => {
    await clearInterruptedRuns();

    expect(findAutomations.mock.calls[0]![0]!.where).toEqual({
      nextRunAt: { lte: NOW },
      runs: { some: { status: UNFINISHED } },
    });
    expect(updateAutomation).not.toHaveBeenCalled();
  });

  it("returns 0 when the runs cannot be marked", async () => {
    updateRuns.mockRejectedValue(new Error("db down"));
    expect(await clearInterruptedRuns()).toBe(0);
  });

  it("marks no run failed when the next scheduled time cannot be moved", async () => {
    findAutomations.mockResolvedValue([{ id: "auto-1", scheduleHour: 9 }] as never);
    updateAutomation.mockRejectedValue(new Error("db down"));

    expect(await clearInterruptedRuns()).toBe(0);
    expect(updateRuns).not.toHaveBeenCalled();
  });
});

describe("scheduler pruning", () => {
  beforeEach(() => vi.clearAllMocks());

  it("24e7baff: prunes once a day at 03:00, not on every hourly automation tick", async () => {
    startScheduler();
    const jobs = vi.mocked(cron.schedule).mock.calls;
    const hourly = jobs.find(([expression]) => expression === "0 * * * *");
    const daily = jobs.find(([expression]) => expression === "0 3 * * *");
    expect(hourly).toBeDefined();
    expect(daily).toBeDefined();

    await (hourly![1] as () => Promise<void>)();
    expect(pruneNotifications).not.toHaveBeenCalled();
    expect(pruneAiCalls).not.toHaveBeenCalled();

    await (daily![1] as () => Promise<void>)();
    expect(pruneNotifications).toHaveBeenCalledTimes(1);
    expect(pruneAiCalls).toHaveBeenCalledTimes(1);
    stopScheduler();
  });
});
