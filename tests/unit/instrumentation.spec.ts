import { clearInterruptedRuns, syncSchedulerState } from "@/lib/scheduler";
import { startMetrics, countErrorEvent } from "@/lib/telemetry";
import { onRequestError, register } from "@/instrumentation";

vi.mock("@/lib/telemetry", () => ({ startMetrics: vi.fn(), countErrorEvent: vi.fn() }));

vi.mock("@/lib/scheduler", () => ({
  clearInterruptedRuns: vi.fn().mockResolvedValue(0),
  syncSchedulerState: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => vi.unstubAllEnvs());

describe("register", () => {
  it("clears interrupted runs, then starts the scheduler", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const order: string[] = [];
    vi.mocked(startMetrics).mockImplementationOnce(() => { order.push("metrics"); });
    vi.mocked(clearInterruptedRuns).mockImplementationOnce(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      order.push("clear");
      return 0;
    });
    vi.mocked(syncSchedulerState).mockImplementationOnce(async () => {
      order.push("sync");
    });

    await register();

    expect(order).toEqual(["metrics", "clear", "sync"]);
  });

  it("does neither outside the Node runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");

    await register();

    await onRequestError();
    expect(countErrorEvent).not.toHaveBeenCalled();
    expect(startMetrics).not.toHaveBeenCalled();
    expect(clearInterruptedRuns).not.toHaveBeenCalled();
    expect(syncSchedulerState).not.toHaveBeenCalled();
  });
});

it("counts a crashed Node request once", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  await onRequestError();
  expect(countErrorEvent).toHaveBeenCalledExactlyOnceWith("crash");
});
