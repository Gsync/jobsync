const shared = globalThis as { automationLoggerGlobal?: unknown };

beforeEach(() => {
  delete shared.automationLoggerGlobal;
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete shared.automationLoggerGlobal;
});

// Production bundles this module more than once; resetModules stands in for that
it("shares one instance between copies of the module in production", async () => {
  const scheduler = (await import("@/lib/automation-logger")).automationLogger;
  vi.resetModules();
  const route = (await import("@/lib/automation-logger")).automationLogger;

  scheduler.startRun("automation-1", "run-1");

  expect(route.isRunning("automation-1")).toBe(true);
  expect(route.getStore("automation-1")?.logs.length).toBeGreaterThan(0);
});

describe("log retention", () => {
  const HOUR = 60 * 60 * 1000;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("drops a finished run's logs after an hour", async () => {
    const { automationLogger } = await import("@/lib/automation-logger");
    automationLogger.startRun("a1", "run-1");
    automationLogger.endRun("a1");

    vi.advanceTimersByTime(HOUR);

    expect(automationLogger.getStore("a1")).toBeUndefined();
  });

  it("keeps a later run's logs when the earlier run's hour is up", async () => {
    const { automationLogger } = await import("@/lib/automation-logger");
    automationLogger.startRun("a1", "run-1");
    automationLogger.endRun("a1");
    vi.advanceTimersByTime(HOUR - 1000);
    automationLogger.startRun("a1", "run-2");

    vi.advanceTimersByTime(1000);
    expect(automationLogger.getLogs("a1").length).toBeGreaterThan(0);

    automationLogger.endRun("a1");
    vi.advanceTimersByTime(HOUR - 1000);
    expect(automationLogger.getStore("a1")).toBeDefined();
  });
});
