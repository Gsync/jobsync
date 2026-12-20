import { z } from "zod";
import {
  confirmPasswordRefine,
  newPasswordSchema,
} from "@/models/password.schema";

const currentPassword = z
  .string()
  .min(1, { error: "Enter your current password." });

export const CurrentPasswordSchema = z.object({ currentPassword });

export const ChangePasswordSchema = z
  .object({
    currentPassword,
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
    replaceRecoveryKey: z.boolean(),
  })
  .refine(...confirmPasswordRefine);
