import { LOGIN_THROTTLE } from "@/lib/constants";

// Counted per email only: the client IP comes from headers a client can set.
// So anyone who knows an email can keep it locked; a restart clears all locks.
// A flood of junk emails can also push entries out of the capped store; only
// a rate limit in front of the app stops that.

interface Entry {
  failures: number;
  lockedUntil: number;
  /** Id of the latest attempt counted here; only it can be refunded */
  attempt: number;
}

// Next.js loads this module once per bundle; both sign-in paths share one
const shared = globalThis as typeof globalThis & {
  loginThrottle?: { store: Map<string, Entry>; attempts: number };
};
const state = (shared.loginThrottle ??= { store: new Map(), attempts: 0 });
const { store } = state;
const {
  FREE_FAILURES,
  BASE_LOCK_MS,
  MAX_LOCK_MS,
  RESET_AFTER_MS,
  MAX_ENTRIES,
} = LOGIN_THROTTLE;

export const LOGIN_RATE_LIMITED_CODE = "rate_limited";

// Exact email getUser looks up; Postgres compares emails case-sensitively
const keyFor = (email: string) => email.trim();

const isExpired = (entry: Entry, now: number) =>
  now >= entry.lockedUntil + RESET_AFTER_MS;

function lockMs(failures: number): number {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(BASE_LOCK_MS * 2 ** (failures - FREE_FAILURES), MAX_LOCK_MS);
}

// Evicts an unlocked entry first, so a flood cannot lift a real lock
function makeRoom(now: number) {
  for (const [key, entry] of store) {
    if (now >= entry.lockedUntil) {
      store.delete(key);
      return;
    }
  }
  // Every entry is locked: staying within memory wins over the oldest lock
  store.delete(store.keys().next().value!);
}

/**
 * Counts an attempt as failed before the password is checked, so attempts
 * still in flight count too. Returns the attempt id, or null while the
 * email is locked.
 */
export function takeLoginAttempt(
  email: string,
  now = Date.now(),
): number | null {
  const key = keyFor(email);
  const current = store.get(key);
  const live = current && !isExpired(current, now) ? current : undefined;
  if (live && now < live.lockedUntil) return null;

  const failures = (live?.failures ?? 0) + 1;
  if (!current && store.size >= MAX_ENTRIES) makeRoom(now);
  const attempt = ++state.attempts;
  store.set(key, { failures, lockedUntil: now + lockMs(failures), attempt });
  return attempt;
}

/**
 * Takes back an attempt that ended in a server error, not a wrong password,
 * including a lock that attempt set. Does nothing once a later attempt has
 * changed the entry, so it never lifts a lock another attempt set.
 */
export function refundLoginAttempt(
  email: string,
  attempt: number,
  now = Date.now(),
): void {
  const key = keyFor(email);
  const entry = store.get(key);
  if (entry?.attempt !== attempt) return;
  if (entry.failures <= 1) {
    store.delete(key);
    return;
  }
  store.set(key, {
    failures: entry.failures - 1,
    lockedUntil: Math.min(entry.lockedUntil, now),
    attempt: 0,
  });
}

export function clearLoginFailures(email: string): void {
  store.delete(keyFor(email));
}
