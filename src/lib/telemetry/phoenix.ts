import { APP_CONSTANTS } from "@/lib/constants";
import { PHOENIX_ENABLED, PHOENIX_HEADERS, PHOENIX_URL } from "./config";
import { encodePhoenixSpan, type PhoenixSpan } from "./openInference";
import { backoffDelay, encodeEach, type QueuedSpan } from "./otlp";

type Answer = "accepted" | "unreachable" | "key-refused" | "data-refused";

type PhoenixState = {
  spans: QueuedSpan[];
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  failures: number;
  dropped: number;
  warned: Set<Answer>;
};

// On globalThis for the same reason as the queue in otlp.ts.
const globalForPhoenix = globalThis as typeof globalThis & {
  phoenixStateGlobal?: PhoenixState;
};

function state(): PhoenixState {
  globalForPhoenix.phoenixStateGlobal ??= {
    spans: [],
    timer: null,
    inFlight: false,
    failures: 0,
    dropped: 0,
    warned: new Set(),
  };
  return globalForPhoenix.phoenixStateGlobal;
}

function ensureTimer(): void {
  const current = state();
  if (current.timer) return;
  const timer = setTimeout(() => {
    state().timer = null;
    void flush();
  }, backoffDelay(current.failures));
  // Never hold the process open for a flush.
  timer.unref?.();
  current.timer = timer;
}

// Undefined when Phoenix gave no answer at all.
async function post(data: PhoenixSpan[]): Promise<number | undefined> {
  try {
    const response = await fetch(PHOENIX_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...PHOENIX_HEADERS },
      body: JSON.stringify({ data }),
      // A followed redirect can end on a login page that looks accepted.
      redirect: "manual",
      signal: AbortSignal.timeout(APP_CONSTANTS.TELEMETRY_EXPORT_TIMEOUT_MS),
    });
    return response.status;
  } catch {
    return undefined;
  }
}

function classify(status: number | undefined): Answer {
  if (status === undefined) return "unreachable";
  if (status >= 200 && status < 300) return "accepted";
  if (status === 401 || status === 403) return "key-refused";
  return status >= 400 && status < 500 ? "data-refused" : "unreachable";
}

function warningText(answer: Answer, status: number | undefined): string {
  if (answer === "key-refused") {
    return `[Phoenix] Phoenix refused the API key (status ${status}). Check PHOENIX_API_KEY.`;
  }
  if (answer === "data-refused") {
    return `[Phoenix] Phoenix refused a batch of traces (status ${status}). Later refusals are not reported until the app restarts.`;
  }
  const reason = status === undefined ? "no answer" : `status ${status}`;
  return `[Phoenix] Can't reach Phoenix (${reason}). Traces are dropped until it answers.`;
}

// Never the log module: these warnings must not go on to OpenObserve.
function warnOnce(answer: Answer, status: number | undefined): void {
  const { warned } = state();
  if (warned.has(answer)) return;
  warned.add(answer);
  console.warn(warningText(answer, status));
}

function settle(status: number | undefined): void {
  const current = state();
  const answer = classify(status);
  if (answer === "accepted") {
    current.failures = 0;
    current.warned.delete("unreachable");
    current.warned.delete("key-refused");
    return;
  }
  // Refused data still means Phoenix is up, so it does not slow the queue.
  if (answer !== "data-refused") current.failures += 1;
  warnOnce(answer, status);
}

async function flush(): Promise<void> {
  const current = state();
  // A hanging Phoenix must not stack up requests.
  if (current.inFlight) {
    if (current.spans.length) ensureTimer();
    return;
  }

  const batch = current.spans.splice(0, APP_CONSTANTS.TELEMETRY_BATCH_SIZE);
  if (!batch.length) return;

  current.inFlight = true;
  try {
    const data = encodeEach(batch, encodePhoenixSpan);
    if (data.length) settle(await post(data));
  } catch {
    // A broken console is not a reason to stop sending.
  } finally {
    current.inFlight = false;
    if (current.spans.length) ensureTimer();
  }
}

export function enqueuePhoenixSpan(span: QueuedSpan): void {
  if (!PHOENIX_ENABLED) return;
  try {
    const current = state();
    current.spans.push(span);
    while (current.spans.length > APP_CONSTANTS.TELEMETRY_MAX_QUEUE) {
      current.spans.shift();
      current.dropped += 1;
    }
    ensureTimer();
  } catch {
    // Enqueueing must never throw into a request.
  }
}

export function getPhoenixStats() {
  const { spans, dropped, failures } = state();
  return { queued: spans.length, dropped, failures };
}

// Test-only: the state lives on globalThis and survives vi.resetModules().
export function resetPhoenixStateForTests(): void {
  const current = state();
  if (current.timer) clearTimeout(current.timer);
  globalForPhoenix.phoenixStateGlobal = undefined;
}
