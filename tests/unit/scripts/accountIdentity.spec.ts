import { z } from "zod";
import { LOGIN_THROTTLE } from "@/lib/constants";
import { EMAIL_MAX_LENGTH, nameProblem, newEmailProblem } from "../../../scripts/accounts/identity";

it.each(["a@b.co", "first.last+tag@sub.example.org", "bob@example", "bob", "a..b@example.com",
  ".a@example.com", "a@-example.com", "x".repeat(249) + "@a.co", "x".repeat(250) + "@a.co"])(
  "validates %s like the sign-in schema", email => {
    const accepted = z.email().max(LOGIN_THROTTLE.MAX_EMAIL_LENGTH).safeParse(email).success;
    expect(newEmailProblem(email)).toBe(accepted ? null : "Please enter a valid email.");
  },
);

it("shares the sign-in length cap and checks the minimum name length", () => {
  expect(EMAIL_MAX_LENGTH).toBe(LOGIN_THROTTLE.MAX_EMAIL_LENGTH);
  expect(nameProblem("A")).toBe("Name must be at least 2 characters.");
  expect(nameProblem("Al")).toBeNull();
});
