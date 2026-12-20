import { clearLoginFailures, takeLoginAttempt } from "@/lib/auth/loginThrottle";
import { clearRecoveryFailures, refundRecoveryAttempt, takeRecoveryAttempt } from "@/lib/auth/recoveryThrottle";

it("refunds only the latest recovery attempt and preserves the sign-in lock", () => {
  const email = "recovery-throttle@example.com";
  clearLoginFailures(email);
  clearRecoveryFailures(email);
  for (let i = 0; i < 5; i++) takeLoginAttempt(email);
  for (let i = 0; i < 3; i++) takeRecoveryAttempt(email);
  const previous = takeRecoveryAttempt(email);
  const latest = takeRecoveryAttempt(email);
  expect(latest).toEqual(expect.any(Number));
  refundRecoveryAttempt(email, previous!);
  expect(takeRecoveryAttempt(email)).toBeNull();
  refundRecoveryAttempt(email, latest!);
  expect(takeRecoveryAttempt(email)).not.toBeNull();
  clearRecoveryFailures(email);
  expect(takeRecoveryAttempt(email)).not.toBeNull();
  expect(takeLoginAttempt(email)).toBeNull();
});
