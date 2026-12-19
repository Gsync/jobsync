import {
  clearLoginFailures,
  refundLoginAttempt,
  takeLoginAttempt,
} from "@/lib/auth/loginThrottle";
import { LOGIN_THROTTLE } from "@/lib/constants";

const MINUTE = 60 * 1000;
let counter = 0;
// The store is module state, so every test signs in as a fresh email.
const freshEmail = () => `user${++counter}@example.com`;

function fail(email: string, times: number, now: number) {
  for (let i = 0; i < times; i++) {
    expect(takeLoginAttempt(email, now)).not.toBeNull();
  }
}

describe("takeLoginAttempt", () => {
  it("allows five failed attempts, then refuses for one minute", () => {
    const email = freshEmail();
    fail(email, 5, 0);

    expect(takeLoginAttempt(email, 0)).toBeNull();
    expect(takeLoginAttempt(email, MINUTE - 1)).toBeNull();
    expect(takeLoginAttempt(email, MINUTE)).not.toBeNull();
  });

  it("counts attempts still in flight, so a parallel burst gets five", () => {
    const email = freshEmail();
    const results = Array.from({ length: 20 }, () => takeLoginAttempt(email, 0));

    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it("doubles the lock after each further failure, up to 15 minutes", () => {
    const email = freshEmail();
    fail(email, 5, 0);
    let now = MINUTE;

    for (const lock of [2, 4, 8, 15, 15]) {
      expect(takeLoginAttempt(email, now)).not.toBeNull();
      expect(takeLoginAttempt(email, now + lock * MINUTE - 1)).toBeNull();
      now += lock * MINUTE;
    }
  });

  it("clears the count after a successful sign-in", () => {
    const email = freshEmail();
    fail(email, 4, 0);
    clearLoginFailures(email);

    fail(email, 5, 0);
    expect(takeLoginAttempt(email, 0)).toBeNull();
  });

  it("keeps the count for 15 minutes after the last lock ends", () => {
    const email = freshEmail();
    fail(email, 4, 0);

    fail(email, 1, 15 * MINUTE - 1);
    expect(takeLoginAttempt(email, 15 * MINUTE - 1)).toBeNull();
  });

  it("forgets the count once those 15 minutes pass", () => {
    const email = freshEmail();
    fail(email, 4, 0);

    fail(email, 5, 15 * MINUTE);
    expect(takeLoginAttempt(email, 15 * MINUTE)).toBeNull();
  });

  it("keeps separate counts for emails that differ only in case", () => {
    // Postgres stores both as separate accounts, so they must not share one
    const email = freshEmail();
    fail(email, 4, 0);
    fail(email.toUpperCase(), 5, 0);

    expect(takeLoginAttempt(email, 0)).not.toBeNull();
  });

  it("shares counts between separate loads of the module", async () => {
    // Next.js loads it once for the route handler, once for server actions
    const email = freshEmail();
    fail(email, 5, 0);
    vi.resetModules();
    const fresh = await import("@/lib/auth/loginThrottle");

    expect(fresh.takeLoginAttempt(email, 0)).toBeNull();
  });

  it("keeps separate counts for separate emails", () => {
    const locked = freshEmail();
    fail(locked, 5, 0);

    expect(takeLoginAttempt(locked, 0)).toBeNull();
    expect(takeLoginAttempt(freshEmail(), 0)).not.toBeNull();
  });

  it("never lifts a lock when an earlier attempt is refunded", () => {
    const email = freshEmail();
    fail(email, 3, 0);
    const earlier = takeLoginAttempt(email, 0)!;
    expect(takeLoginAttempt(email, 0)).not.toBeNull();

    refundLoginAttempt(email, earlier, 0);

    expect(takeLoginAttempt(email, 0)).toBeNull();
  });

  it("refunds the attempt that set the lock", () => {
    const email = freshEmail();
    fail(email, 4, 0);
    const locking = takeLoginAttempt(email, 0)!;
    expect(takeLoginAttempt(email, 0)).toBeNull();

    refundLoginAttempt(email, locking, 0);

    expect(takeLoginAttempt(email, 0)).not.toBeNull();
  });

  it("refunds an attempt only once", () => {
    const email = freshEmail();
    fail(email, 3, 0);
    const last = takeLoginAttempt(email, 0)!;

    refundLoginAttempt(email, last, 0);
    refundLoginAttempt(email, last, 0);

    fail(email, 2, 0);
    expect(takeLoginAttempt(email, 0)).toBeNull();
  });

  it("caps the store, keeping a real lock through a flood of junk", () => {
    const { store } = (
      globalThis as unknown as { loginThrottle: { store: Map<string, unknown> } }
    ).loginThrottle;
    const locked = freshEmail();
    fail(locked, 5, 0);

    for (let i = 0; i <= LOGIN_THROTTLE.MAX_ENTRIES; i++) {
      takeLoginAttempt(freshEmail(), 0);
    }

    expect(store.size).toBeLessThanOrEqual(LOGIN_THROTTLE.MAX_ENTRIES);
    expect(takeLoginAttempt(locked, 0)).toBeNull();
  });
});
