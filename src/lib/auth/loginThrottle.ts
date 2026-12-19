import { LOGIN_THROTTLE } from "@/lib/constants";

// Counted per email only: the client IP comes from headers a client can set.

interface Entry {
  failures: number;
  lockedUntil: number;
}

// Next.js loads this module once per bundle; both sign-in paths share one
const shared = globalThis as typeof globalThis & {
  loginThrottle?: { store: Map<string, Entry>; lastSweep: number };
};
const state = (shared.loginThrottle ??= { store: new Map(), lastSweep: 0 });
const { store } = state;
const {
  FREE_FAILURES,
  BASE_LOCK_MS,
  MAX_LOCK_MS,
  RESET_AFTER_MS,
  SWEEP_THRESHOLD,
  SWEEP_INTERVAL_MS,
} = LOGIN_THROTTLE;

export const LOGIN_RATE_LIMITED_CODE = "rate_limited";

const keyFor = (email: string) => email.trim().toLowerCase();

const isExpired = (entry: Entry, now: number) =>
  now >= entry.lockedUntil + RESET_AFTER_MS;

function lockMs(failures: number): number {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(BASE_LOCK_MS * 2 ** (failures - FREE_FAILURES), MAX_LOCK_MS);
}

function sweep(now: number) {
  if (
    store.size <= SWEEP_THRESHOLD ||
    now - state.lastSweep < SWEEP_INTERVAL_MS
  ) {
    return;
  }
  state.lastSweep = now;
  for (const [key, entry] of store) {
    if (isExpired(entry, now)) store.delete(key);
  }
}

/**
 * Counts an attempt as failed before the password is checked, so attempts
 * still in flight count too. Returns false while the email is locked.
 */
export function takeLoginAttempt(email: string, now = Date.now()): boolean {
  const key = keyFor(email);
  const current = store.get(key);
  const live = current && !isExpired(current, now) ? current : undefined;
  if (live && now < live.lockedUntil) return false;

  const failures = (live?.failures ?? 0) + 1;
  store.set(key, { failures, lockedUntil: now + lockMs(failures) });
  sweep(now);
  return true;
}

export function clearLoginFailures(email: string): void {
  store.delete(keyFor(email));
}
