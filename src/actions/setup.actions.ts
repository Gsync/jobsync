"use server";
import bcrypt from "bcryptjs";
import pLimit from "p-limit";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { setupFormSchema, type SetupValues } from "@/models/setupForm.schema";
import { hashKey, normalizeKey } from "../../scripts/accounts/keys";
import { BCRYPT_ROUNDS } from "../../scripts/accounts/password";
import { isSetupSecretRequired } from "../../scripts/accounts/setup";

const REJECTED = "The setup secret is invalid or has expired.";
const EMAIL_TAKEN = "An account with this email already exists.";
const limitHash = pLimit(1);

class SetupRejectedError extends Error {}

type SetupResult = { success: true } | { success: false; message: string };

function pendingSetup(secretHash: string | null, now: Date) {
  return {
    id: 1,
    setupCompletedAt: null,
    ...(secretHash && {
      setupSecretHash: secretHash,
      setupSecretExpiresAt: { gt: now },
    }),
  };
}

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
    const secretHash = normalized ? hashKey(normalized) : null;
    const pending = await prisma.instanceSettings.findUnique({
      where: pendingSetup(secretHash, new Date()),
      select: { id: true },
    });
    if (!pending) throw new SetupRejectedError();
    // Don't queue password hashes for competing claims.
    if (limitHash.activeCount > 0) {
      return { success: false, message: "Setup is in progress. Try again shortly." };
    }
    const passwordHash = await limitHash(() => bcrypt.hash(newPassword, BCRYPT_ROUNDS));
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Claim the pending row first so only one administrator can be created.
      const { count } = await tx.instanceSettings.updateMany({
        where: pendingSetup(secretHash, now),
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
