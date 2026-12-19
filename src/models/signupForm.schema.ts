import { z } from "zod";
import { newPasswordSchema } from "@/models/password.schema";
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
  password: newPasswordSchema,
});
