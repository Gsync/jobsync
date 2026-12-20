import { z } from "zod";
import { confirmPasswordRefine, newPasswordSchema } from "@/models/password.schema";
import { SignupFormSchema } from "@/models/signupForm.schema";

export const RecoverFormSchema = z.object({
  email: SignupFormSchema.shape.email,
  recoveryKey: z.string().min(1, { error: "Enter your recovery key." }),
  newPassword: newPasswordSchema,
  confirmPassword: z.string(),
}).refine(...confirmPasswordRefine);
