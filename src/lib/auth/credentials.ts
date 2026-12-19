import bcrypt from "bcryptjs";
import type { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/db";
import {
  clearLoginFailures,
  refundLoginAttempt,
  takeLoginAttempt,
} from "./loginThrottle";

export class CredentialConflictError extends Error {
  constructor() {
    super("Try again.");
    this.name = "CredentialConflictError";
  }
}

type GuardInput = {
  userId: string;
  readVersion: number;
  revokeSessions: boolean;
  /** Recovery only: key regeneration keeps the version, so match the key */
  recoveryKeyHash?: string;
};

/**
 * The first write of every credential change: locks the user row and fails
 * if another change committed since readVersion was read.
 */
export async function guardCredentialChange(
  tx: Prisma.TransactionClient,
  { userId, readVersion, revokeSessions, recoveryKeyHash }: GuardInput,
): Promise<number> {
  const sessionVersion = revokeSessions ? readVersion + 1 : readVersion;
  const { count } = await tx.user.updateMany({
    where: {
      id: userId,
      sessionVersion: readVersion,
      ...(recoveryKeyHash && { recoveryKeyHash }),
    },
    data: { sessionVersion },
  });
  if (count === 0) throw new CredentialConflictError();
  return sessionVersion;
}

type ConfirmResult =
  | { ok: true; sessionVersion: number }
  | { ok: false; message: string };

async function checkPassword(userId: string, password: string) {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { password: true, sessionVersion: true },
  });
  if (!row) throw new Error("User not found");
  const valid = await bcrypt.compare(password, row.password);
  return { valid, sessionVersion: row.sessionVersion };
}

/** Checks the current password against the lock sign-in uses too. */
export async function confirmCurrentPassword(
  user: { id: string; email: string },
  password: string,
): Promise<ConfirmResult> {
  const attempt = takeLoginAttempt(user.email);
  if (attempt === null) {
    return {
      ok: false,
      message: "Too many failed attempts. Try again in a few minutes.",
    };
  }
  const { valid, sessionVersion } = await checkPassword(
    user.id,
    password,
  ).catch((error) => {
    // A server error is not a wrong password
    refundLoginAttempt(user.email, attempt);
    throw error;
  });
  if (!valid) return { ok: false, message: "Current password is incorrect." };
  clearLoginFailures(user.email);
  return { ok: true, sessionVersion };
}
