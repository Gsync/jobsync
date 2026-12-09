import { AsyncLocalStorage } from "node:async_hooks";
import { APP_CONSTANTS } from "@/lib/constants";
import { log } from "@/lib/telemetry";

// Fork: one process-wide gate in front of every hosted model request, for
// providers with a requests-per-minute cap (free tiers such as "10 requests a
// minute"). Off unless AI_RPM_LIMIT is set to a positive number.
//
// It sits in the provider's fetch, so every call path is covered: automation
// matching, job analysis, chat (each agent step is its own request) and resume
// import. A 429 is retried once the provider says the limit resets, and the
// whole gate pauses until then, so queued calls do not hit the same wall.
// Automation calls run in the background lane: chat and analysis go first,
// and one slot of the minute is kept for them when the limit allows.
//
// In memory, which is right for one app container. Several replicas would
// each get the full limit and would need a shared store instead.

type Lane = "interactive" | "background";

type Waiter = {
  lane: Lane;
  resolve: () => void;
  reject: (reason: unknown) => void;
  signal?: AbortSignal | null;
  onAbort?: () => void;
};

type GateState = {
  stamps: number[];
  queue: Waiter[];
  blockedUntil: number;
  timer: ReturnType<typeof setTimeout> | null;
  lane: AsyncLocalStorage<Lane>;
};

// globalThis stash so Next's several server bundles share one gate.
const globalForGate = globalThis as typeof globalThis & {
  aiRateGate?: GateState;
};

const state: GateState = globalForGate.aiRateGate ?? {
  stamps: [],
  queue: [],
  blockedUntil: 0,
  timer: null,
  lane: new AsyncLocalStorage<Lane>(),
};
globalForGate.aiRateGate = state;

export function rpmLimit(): number {
  const n = Number(process.env.AI_RPM_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function rateGateEnabled(): boolean {
  return rpmLimit() > 0;
}

/** Run fn with its model calls queued behind interactive ones. */
export function runInBackgroundLane<T>(fn: () => Promise<T>): Promise<T> {
  return state.lane.run("background", fn);
}

function currentLane(): Lane {
  return state.lane.getStore() ?? "interactive";
}

function prune(now: number) {
  const cutoff = now - APP_CONSTANTS.AI_RATE_LIMIT_WINDOW_MS;
  while (state.stamps.length && state.stamps[0] <= cutoff) state.stamps.shift();
}

function schedule(at: number) {
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = null;
    pump();
  }, Math.max(0, at - Date.now()) + 5);
}

function pump() {
  const limit = rpmLimit();
  while (state.queue.length) {
    const now = Date.now();
    prune(now);
    if (limit === 0) {
      state.queue.shift()!.resolve();
      continue;
    }
    if (now < state.blockedUntil) return schedule(state.blockedUntil);

    const nextFree = () =>
      state.stamps[0] + APP_CONSTANTS.AI_RATE_LIMIT_WINDOW_MS;
    if (state.stamps.length >= limit) return schedule(nextFree());

    const idx = state.queue.findIndex((w) => w.lane === "interactive");
    let pick = idx;
    if (pick === -1) {
      // Only background waiters: leave one slot of the minute for a person.
      const reserve = limit > 2 ? 1 : 0;
      if (state.stamps.length >= limit - reserve) return schedule(nextFree());
      pick = 0;
    }
    const [w] = state.queue.splice(pick, 1);
    if (w.onAbort) w.signal?.removeEventListener("abort", w.onAbort);
    state.stamps.push(now);
    w.resolve();
  }
}

/** Wait for a slot in the current minute. Rejects if the signal aborts. */
export function acquireSlot(signal?: AbortSignal | null): Promise<void> {
  if (!rateGateEnabled()) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const waiter: Waiter = { lane: currentLane(), resolve, reject, signal };
    if (signal) {
      waiter.onAbort = () => {
        const i = state.queue.indexOf(waiter);
        if (i !== -1) state.queue.splice(i, 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", waiter.onAbort, { once: true });
    }
    state.queue.push(waiter);
    pump();
  });
}

/** Pause the whole gate until the provider's limit resets. */
export function pauseUntil(at: number) {
  if (at > state.blockedUntil) state.blockedUntil = at;
  pump();
}

// "6s", "1m30s", "500ms", "0.5s": OpenAI-style x-ratelimit-reset-* values.
function parseDuration(text: string): number | null {
  const re = /(\d+(?:\.\d+)?)(ms|s|m|h)/g;
  let total = 0;
  let matched = false;
  for (const m of text.matchAll(re)) {
    matched = true;
    const n = Number(m[1]);
    total += m[2] === "ms" ? n : m[2] === "s" ? n * 1e3 : m[2] === "m" ? n * 6e4 : n * 36e5;
  }
  return matched ? total : null;
}

/**
 * How long to wait after a 429, in ms, from the headers or the error text.
 * Falls back to a full window. Clamped to [1s, AI_RATE_LIMIT_MAX_WAIT_MS].
 */
export function retryDelayMs(headers: Headers, body: string, now = Date.now()): number {
  const clamp = (ms: number) =>
    Math.min(Math.max(ms, 1000), APP_CONSTANTS.AI_RATE_LIMIT_MAX_WAIT_MS);

  const ms = headers.get("retry-after-ms");
  if (ms && Number.isFinite(Number(ms))) return clamp(Number(ms));

  const after = headers.get("retry-after");
  if (after) {
    if (/^\d+(\.\d+)?$/.test(after.trim())) return clamp(Number(after) * 1000);
    const at = Date.parse(after);
    if (!Number.isNaN(at)) return clamp(at - now);
  }

  const reset = headers.get("x-ratelimit-reset-requests");
  if (reset) {
    const d = parseDuration(reset);
    if (d !== null) return clamp(d);
  }

  // "It resets at 2026-12-09T10:31:05Z" / "...resets at 10:31:05 UTC."
  const resetsAt = body.match(/resets? at ([^"\\\n]+?)(?:\.\s|\.?"|\.?$|\n)/i);
  if (resetsAt) {
    const raw = resetsAt[1].trim();
    let at = Date.parse(raw);
    if (Number.isNaN(at)) {
      // Bare time of day: take today's date in UTC, roll to tomorrow if past.
      const t = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:UTC|GMT|Z)?$/i);
      if (t) {
        const d = new Date(now);
        d.setUTCHours(Number(t[1]), Number(t[2]), Number(t[3] ?? 0), 0);
        at = d.getTime() < now - 60_000 ? d.getTime() + 864e5 : d.getTime();
      }
    }
    if (!Number.isNaN(at)) return clamp(at - now + 500);
  }

  const tryAgain = body.match(/(?:try again|retry) (?:in|after) (\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:ond)?s?|m|min(?:ute)?s?)\b/i);
  if (tryAgain) {
    const n = Number(tryAgain[1]);
    const unit = tryAgain[2].toLowerCase();
    const factor = unit.startsWith("ms") || unit.startsWith("milli") ? 1 : unit.startsWith("m") ? 6e4 : 1e3;
    return clamp(n * factor);
  }

  return clamp(APP_CONSTANTS.AI_RATE_LIMIT_WINDOW_MS);
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * fetch for hosted provider factories. With the gate off it is plain fetch.
 * Only POSTs (generation calls) are counted; model listing passes straight
 * through.
 */
export function rateLimitedFetch(base: typeof fetch = fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!rateGateEnabled() || method !== "POST") return base(input, init);

    const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
    const retries = APP_CONSTANTS.AI_RATE_LIMIT_MAX_RETRIES;
    for (let attempt = 0; ; attempt++) {
      await acquireSlot(signal);
      const res = await base(input, init);
      if (res.status !== 429 || attempt >= retries) return res;

      const body = await res.clone().text().catch(() => "");
      const wait = retryDelayMs(res.headers, body);
      log.warn("[AI] Provider rate limit hit; waiting for reset", {
        attempt: attempt + 1,
        waitMs: wait,
        lane: currentLane(),
      });
      pauseUntil(Date.now() + wait);
      await res.body?.cancel().catch(() => {});
      await sleep(wait, signal);
    }
  }) as typeof fetch;
}

/** Test hook. */
export function __resetRateGate() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  state.stamps = [];
  state.queue = [];
  state.blockedUntil = 0;
}
