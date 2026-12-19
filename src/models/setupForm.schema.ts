import { z } from "zod";
import { SignupFormSchema } from "@/models/signupForm.schema";
import {
  confirmPasswordRefine,
  newPasswordSchema,
} from "@/models/password.schema";

export const SetupFormSchema = z
  .object({
    secret: z.string().trim().min(1, { error: "Enter the setup secret." }),
    name: SignupFormSchema.shape.name,
    email: SignupFormSchema.shape.email,
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine(...confirmPasswordRefine);
