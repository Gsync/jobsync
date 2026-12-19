import type { Prisma } from "@/generated/prisma/client";
import {
  CONTACT_ROLES,
  JOB_SOURCES,
  JOB_STAGES,
  JOB_STATUSES,
} from "@/lib/constants";

type NewUser = {
  name: string;
  email: string;
  passwordHash: string;
  isAdmin?: boolean;
};

export async function createUserWithDefaults(
  tx: Prisma.TransactionClient,
  input: NewUser,
): Promise<{ id: string }> {
  const user = await tx.user.create({
    data: {
      name: input.name,
      email: input.email,
      password: input.passwordHash,
      isAdmin: input.isAdmin ?? false,
    },
  });

  await tx.jobSource.createMany({
    data: JOB_SOURCES.map((source) => ({
      label: source.label,
      value: source.value,
      createdBy: user.id,
    })),
  });

  await tx.contactRole.createMany({
    data: CONTACT_ROLES.map((role) => ({
      label: role.label,
      value: role.value,
      createdBy: user.id,
    })),
  });

  for (const status of JOB_STATUSES) {
    await tx.jobStatus.upsert({
      where: { value: status.value },
      update: {},
      create: status,
    });
  }

  // Stage types point at JobStatus, so this must follow the upsert loop.
  const statusRows = await tx.jobStatus.findMany({
    select: { id: true, value: true },
  });
  const statusIdByValue = new Map(statusRows.map((s) => [s.value, s.id]));
  await tx.jobStageType.createMany({
    data: JOB_STAGES.map((stage) => ({
      label: stage.label,
      value: stage.value,
      statusId: statusIdByValue.get(stage.status)!,
      sortOrder: stage.sortOrder,
      createdBy: user.id,
    })),
  });

  return { id: user.id };
}
