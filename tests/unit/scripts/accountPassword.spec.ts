import { newPasswordProblem } from "../../../scripts/accounts/password";

describe("newPasswordProblem", () => {
  it("rejects a password under 15 characters", () => {
    expect(newPasswordProblem("a".repeat(14))).toBe(
      "Password must be at least 15 characters."
    );
  });

  it("accepts a passphrase", () => {
    expect(newPasswordProblem("correct horse battery")).toBeNull();
  });

  it("rejects multibyte text over 72 bytes instead of truncating", () => {
    expect(newPasswordProblem("😀".repeat(20))).toBe(
      "Password must be at most 72 bytes."
    );
  });

  it("allows exactly 72 bytes and rejects 73", () => {
    expect(newPasswordProblem("a".repeat(72))).toBeNull();
    expect(newPasswordProblem("a".repeat(73))).toBe(
      "Password must be at most 72 bytes."
    );
  });
});
