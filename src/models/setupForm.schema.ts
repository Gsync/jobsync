import { z } from "zod";
import { SignupFormSchema } from "@/models/signupForm.schema";
import {
  confirmPasswordRefine,
  newPasswordSchema,
} from "@/models/password.schema";

export function setupFormSchema(requireSecret: boolean) {
  return z
    .object({
      secret: z.string().trim().optional().refine(
        (value) => !requireSecret || !!value,
        { error: "Enter the setup secret." },
      ),
      name: SignupFormSchema.shape.name,
      email: SignupFormSchema.shape.email,
      newPassword: newPasswordSchema,
      confirmPassword: z.string(),
    })
    .refine(...confirmPasswordRefine);
}

export type SetupValues = z.infer<ReturnType<typeof setupFormSchema>>;
