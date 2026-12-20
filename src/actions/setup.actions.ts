"use server";
import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { setupFormSchema, type SetupValues } from "@/models/setupForm.schema";
import { hashKey, normalizeKey } from "../../scripts/accounts/keys";
import { BCRYPT_ROUNDS } from "../../scripts/accounts/password";
import { isSetupSecretRequired } from "../../scripts/accounts/setup";

const REJECTED = "The setup secret is invalid or has expired.";
const EMAIL_TAKEN = "An account with this email already exists.";

class SetupRejectedError extends Error {}

type SetupResult = { success: true } | { success: false; message: string };

export async function completeSetup(input: SetupValues): Promise<SetupResult> {
  const requireSecret = isSetupSecretRequired();
  const parsed = setupFormSchema(requireSecret).safeParse(input);
  if (!parsed.success) {
    return { success: false, message: parsed.error.issues[0].message };
  }
  const { secret, name, email, newPassword } = parsed.data;
  const normalized = requireSecret && secret ? normalizeKey(secret) : null;
  if (requireSecret && !normalized) return { success: false, message: REJECTED };

  try {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Claim the pending row first so only one administrator can be created.
      const { count } = await tx.instanceSettings.updateMany({
        where: {
          id: 1,
          setupCompletedAt: null,
          ...(normalized && {
            setupSecretHash: hashKey(normalized),
            setupSecretExpiresAt: { gt: now },
          }),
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
      const message = requireSecret ? REJECTED : "Setup is no longer available.";
      return { success: false, message };
    }
    // The rolled-back transaction leaves the secret usable for another email
    if ((error as { code?: string }).code === "P2002") {
      return { success: false, message: EMAIL_TAKEN };
    }
    return handleError(error, "Setup failed.") as SetupResult;
  }
}
