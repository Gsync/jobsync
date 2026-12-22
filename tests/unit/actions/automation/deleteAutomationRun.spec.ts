import { deleteAutomationRun } from "@/actions/automation/runs";
import { automationLogger } from "@/lib/automation-logger";
import prisma from "@/lib/db";

vi.mock("@/lib/db", () => ({
  default: { automationRun: { findFirst: vi.fn(), delete: vi.fn() } },
}));
vi.mock("@/actions/shared", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1" })),
}));

const db = vi.mocked(prisma, true);
const ownRun = (id: string) =>
  db.automationRun.findFirst.mockResolvedValue({
    id,
    automationId: "auto-1",
  } as Awaited<ReturnType<typeof prisma.automationRun.findFirst>>);

describe("deleteAutomationRun logs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
    automationLogger.startRun("auto-1", "run-new");
    automationLogger.endRun("auto-1");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the latest run's logs when an older run is deleted", async () => {
    ownRun("run-old");
    expect(await deleteAutomationRun("run-old")).toEqual({ success: true });
    expect(automationLogger.getLogs("auto-1").length).toBeGreaterThan(0);
  });

  it("clears the logs when their own run is deleted", async () => {
    ownRun("run-new");
    expect(await deleteAutomationRun("run-new")).toEqual({ success: true });
    expect(automationLogger.getStore("auto-1")).toBeUndefined();
  });
});
