"use server";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import {
  NotAuthorizedError,
  assertAdmin,
  requireUser,
} from "@/actions/shared";
import {
  type RegistrationPolicy,
  getInstanceState,
  isRegistrationForcedClosed,
} from "@/lib/instance/policy";

type Failure = { success: false; message: string };

export async function getAdministrationSettings(): Promise<
  { success: true; data: RegistrationPolicy } | Failure
> {
  try {
    const user = await requireUser();
    await assertAdmin(user.id);
    const { registration } = await getInstanceState();
    return { success: true, data: registration };
  } catch (error) {
    // Settings asks on every visit, so a non-admin is expected, not an error
    if (error instanceof NotAuthorizedError) {
      return { success: false, message: error.message };
    }
    return handleError(error, "Failed to load administration settings.") as Failure;
  }
}

export async function setRegistrationEnabled(
  enabled: boolean,
): Promise<{ success: true } | Failure> {
  try {
    const user = await requireUser();
    await assertAdmin(user.id);
    if (enabled && isRegistrationForcedClosed()) {
      return {
        success: false,
        message: "Registration is forced closed by DISABLE_REGISTRATION.",
      };
    }
    // A signed-in admin proves setup is done, so a recreated row says so
    await prisma.instanceSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        registrationEnabled: enabled,
        setupCompletedAt: new Date(),
      },
      update: { registrationEnabled: enabled },
    });
    return { success: true };
  } catch (error) {
    return handleError(error, "Failed to update registration.") as Failure;
  }
}
