"use server";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { SetupFormSchema } from "@/models/setupForm.schema";
import { hashKey, normalizeKey } from "../../scripts/accounts/keys";
import { BCRYPT_ROUNDS } from "../../scripts/accounts/password";

const REJECTED = "The setup secret is invalid or has expired.";
const EMAIL_TAKEN = "An account with this email already exists.";

class SetupRejectedError extends Error {}

type SetupResult = { success: true } | { success: false; message: string };

export async function completeSetup(
  input: z.infer<typeof SetupFormSchema>,
): Promise<SetupResult> {
  const parsed = SetupFormSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, message: parsed.error.issues[0].message };
  }
  const { secret, name, email, newPassword } = parsed.data;
  const normalized = normalizeKey(secret);
  if (!normalized) return { success: false, message: REJECTED };

  try {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Consuming the secret first makes a second concurrent setup fail
      const { count } = await tx.instanceSettings.updateMany({
        where: {
          id: 1,
          setupCompletedAt: null,
          setupSecretHash: hashKey(normalized),
          setupSecretExpiresAt: { gt: now },
        },
        data: {
          setupCompletedAt: now,
          setupSecretHash: null,
          setupSecretExpiresAt: null,
          registrationEnabled: false,
        },
      });
      if (count === 0) throw new SetupRejectedError();
      await createUserWithDefaults(tx, {
        name,
        email,
        passwordHash,
        isAdmin: true,
      });
    });
    return { success: true };
  } catch (error) {
    if (error instanceof SetupRejectedError) {
      return { success: false, message: REJECTED };
    }
    // The rolled-back transaction leaves the secret usable for another email
    if ((error as { code?: string }).code === "P2002") {
      return { success: false, message: EMAIL_TAKEN };
    }
    return handleError(error, "Setup failed.") as SetupResult;
  }
}
