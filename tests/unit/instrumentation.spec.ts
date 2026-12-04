import { clearInterruptedRuns, syncSchedulerState } from "@/lib/scheduler";
import { register } from "@/instrumentation";

vi.mock("@/lib/scheduler", () => ({
  clearInterruptedRuns: vi.fn().mockResolvedValue(0),
  syncSchedulerState: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => vi.unstubAllEnvs());

describe("register", () => {
  it("clears interrupted runs, then starts the scheduler", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const order: string[] = [];
    vi.mocked(clearInterruptedRuns).mockImplementationOnce(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      order.push("clear");
      return 0;
    });
    vi.mocked(syncSchedulerState).mockImplementationOnce(async () => {
      order.push("sync");
    });

    await register();

    expect(order).toEqual(["clear", "sync"]);
  });

  it("does neither outside the Node runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");

    await register();

    expect(clearInterruptedRuns).not.toHaveBeenCalled();
    expect(syncSchedulerState).not.toHaveBeenCalled();
  });
});
