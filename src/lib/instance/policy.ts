import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/db";
import { log } from "@/lib/telemetry";

export type RegistrationPolicy = { open: boolean; forcedClosed: boolean };

export type InstanceState = {
  setupPending: boolean;
  registration: RegistrationPolicy;
};

export class RegistrationClosedError extends Error {
  constructor() {
    super("Registration is closed.");
    this.name = "RegistrationClosedError";
  }
}

export function isRegistrationForcedClosed(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.DISABLE_REGISTRATION === "true";
}

export async function getInstanceState(): Promise<InstanceState> {
  const forcedClosed = isRegistrationForcedClosed();
  try {
    const row = await prisma.instanceSettings.findUnique({
      where: { id: 1 },
      select: { registrationEnabled: true, setupCompletedAt: true },
    });
    if (!row) return closedState(forcedClosed);
    return {
      setupPending: row.setupCompletedAt === null,
      registration: {
        open: row.registrationEnabled && !forcedClosed,
        forcedClosed,
      },
    };
  } catch (error) {
    log.error("[Instance] Could not read instance settings", {
      error: error instanceof Error ? error.message : String(error),
    });
    return closedState(forcedClosed);
  }
}

function closedState(forcedClosed: boolean): InstanceState {
  return { setupPending: false, registration: { open: false, forcedClosed } };
}

// The no-op write locks the row so a concurrent close waits for this commit
export async function assertRegistrationOpen(
  tx: Prisma.TransactionClient,
): Promise<void> {
  if (isRegistrationForcedClosed()) throw new RegistrationClosedError();
  const { count } = await tx.instanceSettings.updateMany({
    where: { id: 1, registrationEnabled: true },
    data: { registrationEnabled: true },
  });
  if (count === 0) throw new RegistrationClosedError();
}
