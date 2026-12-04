import { APP_CONSTANTS } from "@/lib/constants";
import { METRICS_ENABLED, METRICS_URL } from "./config";
import { nanos, post, resource } from "./otlp";

export const ERROR_SOURCES = ["log", "action", "crash"] as const;
export const RUN_RESULTS = ["completed", "completed_with_errors", "failed", "blocked", "cancelled"] as const;

type LiveRun = { result?: string };

function createState() {
  return {
    startedAt: Date.now(),
    errors: new Map<string, number>(ERROR_SOURCES.map(source => [source, 0])),
    runs: new Map<string, number>(RUN_RESULTS.map(result => [result, 0])),
    live: new Map<string, LiveRun>(),
    timer: undefined as ReturnType<typeof setInterval> | undefined,
    inFlight: false,
  };
}

declare global {
  var jobsyncMetrics: ReturnType<typeof createState> | undefined;
  var jobsyncOnActionError: (() => void) | undefined;
}

function state() {
  return globalThis.jobsyncMetrics ??= createState();
}

export function countErrorEvent(source: (typeof ERROR_SOURCES)[number]) {
  if (!METRICS_ENABLED) return;
  const { errors } = state();
  errors.set(source, errors.get(source)! + 1);
}

export function countAutomationRun(result: string) {
  if (!METRICS_ENABLED) return;
  const { runs } = state();
  const count = runs.get(result);
  if (count !== undefined) runs.set(result, count + 1);
}

export function startLiveRun(runId: string) {
  if (METRICS_ENABLED) state().live.set(runId, {});
}

export function recordPersistedRunResult(runId: string, result: string) {
  if (!METRICS_ENABLED) return;
  const run = state().live.get(runId);
  if (run) run.result = result;
}

export function endLiveRun(runId: string) {
  if (!METRICS_ENABLED) return;
  const { live } = state();
  const result = live.get(runId)?.result;
  if (result !== undefined) countAutomationRun(result);
  live.delete(runId);
}

export function liveRunsAtCleanupStart() {
  if (METRICS_ENABLED) return new Map(state().live);
}

export function countInterruptedRun(runId: string, atStart?: ReadonlyMap<string, LiveRun>) {
  if (!METRICS_ENABLED) return;
  const run = state().live.get(runId);
  if (run) {
    run.result ??= "failed";
    return;
  }
  // A terminal write can finish before the cleanup's response arrives.
  if (!atStart?.get(runId)?.result) countAutomationRun("failed");
}

export function buildMetricsPayload(now: number) {
  const { startedAt, errors, runs } = state();
  const times = { startTimeUnixNano: nanos(startedAt), timeUnixNano: nanos(now) };
  const points = (key: string, counts: Map<string, number>) =>
    Array.from(counts, ([stringValue, count]) => ({
      ...times, asInt: String(count), attributes: [{ key, value: { stringValue } }],
    }));
  const metrics = [
    { name: "process.memory.usage", unit: "By", sum: {
      aggregationTemporality: 2, isMonotonic: false,
      dataPoints: [{ ...times, asInt: String(process.memoryUsage().rss) }],
    } },
    { name: "jobsync.error.events", unit: "{event}", sum: {
      aggregationTemporality: 2, isMonotonic: true, dataPoints: points("source", errors),
    } },
    { name: "jobsync.automation.runs", unit: "{run}", sum: {
      aggregationTemporality: 2, isMonotonic: true, dataPoints: points("result", runs),
    } },
  ];
  return { resourceMetrics: [{ resource: resource(), scopeMetrics: [{ scope: { name: "jobsync" }, metrics }] }] };
}

async function sendMetrics() {
  const current = state();
  if (current.inFlight) return;
  current.inFlight = true;
  try {
    await post(METRICS_URL, buildMetricsPayload(Date.now()));
  } finally {
    current.inFlight = false;
  }
}

export function startMetrics() {
  if (!METRICS_ENABLED || state().timer) return;
  globalThis.jobsyncOnActionError = () => countErrorEvent("action");
  const timer = setInterval(sendMetrics, APP_CONSTANTS.TELEMETRY_METRICS_INTERVAL_MS);
  timer.unref?.();
  state().timer = timer;
  void sendMetrics();
}

export function resetMetricsForTests() {
  clearInterval(globalThis.jobsyncMetrics?.timer);
  Reflect.deleteProperty(globalThis, "jobsyncMetrics");
  Reflect.deleteProperty(globalThis, "jobsyncOnActionError");
}
