import { loadTelemetry, mockFetchOk } from "./helpers";

const endpoint = "http://collector/api/default";
const sources = ["log", "action", "crash"];
const results = ["completed", "completed_with_errors", "failed", "blocked", "cancelled"];
const attr = (key: string, stringValue: string) => ({ key, value: { stringValue } });

async function setup(env = { endpoint, metrics: true }) {
  const telemetry = await loadTelemetry(env);
  const metrics = await import("@/lib/telemetry/metrics");
  metrics.resetMetricsForTests();
  return { ...telemetry, metrics };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each([
  { endpoint: "", metrics: true },
  { endpoint: "", metrics: true, phoenix: "http://phoenix" },
  { endpoint, metrics: false },
])("does no metrics work with %o", async (env) => {
  const fetch = mockFetchOk();
  const { metrics } = await setup(env);
  metrics.startMetrics();
  metrics.startLiveRun("off");
  metrics.countAutomationRun("failed");
  metrics.countErrorEvent("log");
  expect(vi.getTimerCount()).toBe(0);
  expect(fetch).not.toHaveBeenCalled();
  expect(globalThis.jobsyncOnActionError).toBeUndefined();
  expect(globalThis).not.toHaveProperty("jobsyncMetrics");
});

it("sends startup RSS and zero counters, then cumulative totals every minute", async () => {
  const fetch = mockFetchOk();
  const { metrics } = await setup();
  vi.spyOn(process, "memoryUsage").mockReturnValue({ ...process.memoryUsage(), rss: 123 });
  metrics.startMetrics();
  metrics.startMetrics();
  expect(fetch).toHaveBeenCalledTimes(1);
  const payload = (index: number) => JSON.parse(String(fetch.mock.calls[index]![1]!.body)).resourceMetrics[0];
  const resource = payload(0);
  expect(fetch.mock.calls[0]![0]).toBe(endpoint + "/v1/metrics");
  expect(resource.resource.attributes).toEqual([attr("service.name", "jobsync-test")]);
  const times = { startTimeUnixNano: String(Date.now()) + "000000", timeUnixNano: String(Date.now()) + "000000" };
  const points = (key: string, names: string[]) => names.map(name => ({
    ...times, asInt: "0", attributes: [attr(key, name)],
  }));
  expect(resource.scopeMetrics[0].metrics).toEqual([
    { name: "process.memory.usage", unit: "By", sum: { aggregationTemporality: 2, isMonotonic: false, dataPoints: [{ ...times, asInt: "123" }] } },
    { name: "jobsync.error.events", unit: "{event}", sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: points("source", sources) } },
    { name: "jobsync.automation.runs", unit: "{run}", sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: points("result", results) } },
  ]);
  metrics.startLiveRun("slow");
  metrics.countInterruptedRun("slow");
  metrics.recordPersistedRunResult("slow", "completed");
  metrics.endLiveRun("slow");
  metrics.countAutomationRun("toString");
  metrics.countInterruptedRun("orphan");
  globalThis.jobsyncOnActionError!();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  for (const index of [1, 2]) {
    const [, errors, runs] = payload(index).scopeMetrics[0].metrics;
    expect(errors.sum.dataPoints.map((p: { asInt: string }) => p.asInt)).toEqual(["0", "1", "0"]);
    expect(runs.sum.dataPoints.map((p: { asInt: string }) => p.asInt)).toEqual(["1", "0", "1", "0", "0"]);
    expect(errors.sum.dataPoints[0].startTimeUnixNano).toBe(times.startTimeUnixNano);
  }
});

it("skips an in-flight send while logs continue independently", async () => {
  const fetch = mockFetchOk();
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  const { metrics, logger } = await setup();
  metrics.startMetrics();
  logger.log.info("still logging");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([endpoint + "/v1/metrics", endpoint + "/v1/logs"]);
});

it("drops a rejected send and exports the totals next minute", async () => {
  const fetch = mockFetchOk();
  fetch.mockRejectedValueOnce(new Error("offline"));
  const { metrics } = await setup();
  metrics.startMetrics();
  metrics.countErrorEvent("crash");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body)).resourceMetrics[0]
    .scopeMetrics[0].metrics[1].sum.dataPoints[2].asInt).toBe("1");
});
