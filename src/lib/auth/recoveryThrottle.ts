import { clearLoginFailures, refundLoginAttempt, takeLoginAttempt } from "./loginThrottle";

export function takeRecoveryAttempt(email: string): number | null {
  return takeLoginAttempt(`recovery:${email}`);
}

export function refundRecoveryAttempt(email: string, attempt: number): void {
  refundLoginAttempt(`recovery:${email}`, attempt);
}

export function clearRecoveryFailures(email: string): void {
  clearLoginFailures(`recovery:${email}`);
}
