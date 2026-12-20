import { z } from "zod";
import { newPasswordProblem } from "../../scripts/accounts/password";

export const newPasswordSchema = z
  .string({ error: "Please enter your password." })
  .superRefine((value, ctx) => {
    const problem = newPasswordProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

// Shared refine for { newPassword, confirmPassword } objects
export const confirmPasswordRefine: [
  (v: { newPassword: string; confirmPassword: string }) => boolean,
  { message: string; path: string[] },
] = [
  (v) => v.newPassword === v.confirmPassword,
  { message: "Passwords do not match.", path: ["confirmPassword"] },
];
