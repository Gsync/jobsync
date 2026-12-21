import cron from "node-cron";
import db from "@/lib/db";
import { register } from "@/instrumentation";
import { clearInterruptedRuns, stopScheduler, syncSchedulerState } from "@/lib/scheduler";

vi.mock("@/lib/db", () => ({
  default: {
    automation: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(1),
      update: vi.fn(),
    },
    automationRun: { updateManyAndReturn: vi.fn().mockResolvedValue([]) },
  },
}));

vi.mock("node-cron", () => ({
  default: {
    validate: vi.fn(() => true),
    schedule: vi.fn(() => ({ stop: vi.fn() })),
  },
}));

vi.mock("@/lib/scraper", () => ({ runAutomation: vi.fn() }));
vi.mock("@/lib/telemetry", () => ({
  startMetrics: vi.fn(),
  liveRunsAtCleanupStart: vi.fn(),
  log: { info: vi.fn(), error: vi.fn() },
}));

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "1");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
});

afterEach(() => {
  stopScheduler();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["setup", "serve"])("skips all scheduler work in the %s phase", async (phase) => {
  vi.stubEnv("DEMO_PHASE", phase);

  expect(await clearInterruptedRuns()).toBe(0);
  await syncSchedulerState();

  expect(db.automation.findMany).not.toHaveBeenCalled();
  expect(db.automation.count).not.toHaveBeenCalled();
  expect(db.automation.update).not.toHaveBeenCalled();
  expect(db.automationRun.updateManyAndReturn).not.toHaveBeenCalled();
  expect(cron.schedule).not.toHaveBeenCalled();
});

it.each(["serve", undefined])("blocks outbound fetch after register with phase %s", async (phase) => {
  vi.stubEnv("DEMO_PHASE", phase);
  const originalFetch = globalThis.fetch;

  await register();

  await expect(fetch("https://example.com")).rejects.toThrow("Outbound requests are off in the demo.");
  expect(originalFetch).not.toHaveBeenCalled();
});

it("leaves fetch unchanged when demo mode is off", async () => {
  vi.stubEnv("DEMO_MODE", undefined);
  const originalFetch = globalThis.fetch;

  await register();

  expect(globalThis.fetch).toBe(originalFetch);
});
