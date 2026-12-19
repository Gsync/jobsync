"use server";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { log } from "@/lib/telemetry";
import { requireUser } from "@/actions/shared";
import {
  CredentialConflictError,
  confirmCurrentPassword,
  guardCredentialChange,
} from "@/lib/auth/credentials";
import { refreshSession } from "@/lib/auth/refreshSession";
import { issueRecoveryKey } from "@/lib/auth/recoveryKey";
import {
  ChangePasswordSchema,
  CurrentPasswordSchema,
} from "@/models/security.schema";
import { BCRYPT_ROUNDS } from "../../scripts/accounts/password";

type Failure = { success: false; message: string };
type Result<T> = { success: true; data: T } | Failure;

export type SecurityStatus = {
  recoveryKeySet: boolean;
  recoveryKeyCreatedAt: Date | null;
};

function failure(error: unknown, msg: string): Failure {
  if (error instanceof CredentialConflictError) {
    return { success: false, message: error.message };
  }
  return handleError(error, msg) as Failure;
}

// The change already committed, so a refresh error must not hide a new key
async function tryRefresh(userId: string, version: number): Promise<boolean> {
  try {
    return await refreshSession(userId, version);
  } catch (error) {
    log.warn("[Security] Session refresh failed after a committed change", {
      error: String(error),
    });
    return false;
  }
}

export async function getSecurityStatus(): Promise<Result<SecurityStatus>> {
  try {
    const user = await requireUser();
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { recoveryKeyHash: true, recoveryKeyCreatedAt: true },
    });
    if (!row) throw new Error("User not found");
    return {
      success: true,
      data: {
        recoveryKeySet: row.recoveryKeyHash !== null,
        recoveryKeyCreatedAt: row.recoveryKeyCreatedAt,
      },
    };
  } catch (error) {
    return failure(error, "Failed to load security settings.");
  }
}

export async function changePassword(
  input: z.infer<typeof ChangePasswordSchema>,
): Promise<Result<{ recoveryKey: string | null; sessionRefreshed: boolean }>> {
  try {
    const user = await requireUser();
    const parsed = ChangePasswordSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, message: parsed.error.issues[0].message };
    }
    const { currentPassword, newPassword, replaceRecoveryKey } = parsed.data;
    const confirmed = await confirmCurrentPassword(user, currentPassword);
    if (!confirmed.ok) return { success: false, message: confirmed.message };

    const password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const key = replaceRecoveryKey ? issueRecoveryKey() : null;
    const version = await prisma.$transaction(async (tx) => {
      const next = await guardCredentialChange(tx, {
        userId: user.id,
        readVersion: confirmed.sessionVersion,
        revokeSessions: true,
      });
      await tx.user.update({
        where: { id: user.id },
        data: {
          password,
          ...(key && {
            recoveryKeyHash: key.hash,
            recoveryKeyCreatedAt: new Date(),
          }),
        },
      });
      return next;
    });
    const sessionRefreshed = await tryRefresh(user.id, version);
    return {
      success: true,
      data: { recoveryKey: key?.plaintext ?? null, sessionRefreshed },
    };
  } catch (error) {
    return failure(error, "Failed to change password.");
  }
}

export async function regenerateRecoveryKey(
  input: z.infer<typeof CurrentPasswordSchema>,
): Promise<Result<{ recoveryKey: string }>> {
  try {
    const user = await requireUser();
    const parsed = CurrentPasswordSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, message: parsed.error.issues[0].message };
    }
    const confirmed = await confirmCurrentPassword(
      user,
      parsed.data.currentPassword,
    );
    if (!confirmed.ok) return { success: false, message: confirmed.message };

    const key = issueRecoveryKey();
    // Keeping the version locks the row without signing anyone out
    await prisma.$transaction(async (tx) => {
      await guardCredentialChange(tx, {
        userId: user.id,
        readVersion: confirmed.sessionVersion,
        revokeSessions: false,
      });
      await tx.user.update({
        where: { id: user.id },
        data: { recoveryKeyHash: key.hash, recoveryKeyCreatedAt: new Date() },
      });
    });
    return { success: true, data: { recoveryKey: key.plaintext } };
  } catch (error) {
    return failure(error, "Failed to create a recovery key.");
  }
}

export async function signOutOtherSessions(
  input: z.infer<typeof CurrentPasswordSchema>,
): Promise<Result<{ sessionRefreshed: boolean }>> {
  try {
    const user = await requireUser();
    const parsed = CurrentPasswordSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, message: parsed.error.issues[0].message };
    }
    const confirmed = await confirmCurrentPassword(
      user,
      parsed.data.currentPassword,
    );
    if (!confirmed.ok) return { success: false, message: confirmed.message };

    const version = await prisma.$transaction((tx) =>
      guardCredentialChange(tx, {
        userId: user.id,
        readVersion: confirmed.sessionVersion,
        revokeSessions: true,
      }),
    );
    const sessionRefreshed = await tryRefresh(user.id, version);
    return { success: true, data: { sessionRefreshed } };
  } catch (error) {
    return failure(error, "Failed to sign out other sessions.");
  }
}
