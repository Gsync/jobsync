import { z } from "zod";
import { LOGIN_THROTTLE } from "@/lib/constants";

export const SignupFormSchema = z.object({
  name: z.string().min(2, {
    error: "Name must be at least 2 characters.",
  }),
  email: z
    .email({
      error: (issue) =>
        issue.code === "invalid_type" ? "Email is required." : "Please enter a valid email.",
    })
    .max(LOGIN_THROTTLE.MAX_EMAIL_LENGTH, {
      error: "Please enter a valid email.",
    }),
  password: z
    .string({
      error: "Please enter your password.",
    })
    .min(6, {
      error: "Password must be at least 6 characters.",
    }),
});
