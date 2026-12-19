"use server";
import { AuthError, type CredentialsSignin } from "next-auth";
import { signIn } from "../auth";
import { delay } from "@/utils/delay";
import prisma from "@/lib/db";
import bcrypt from "bcryptjs";
import { SignupFormSchema } from "@/models/signupForm.schema";
import {
  LOGIN_RATE_LIMITED_CODE,
  clearLoginFailures,
} from "@/lib/auth/loginThrottle";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import {
  RegistrationClosedError,
  assertRegistrationOpen,
  getInstanceState,
} from "@/lib/instance/policy";
import { BCRYPT_ROUNDS } from "../../scripts/accounts/password";
import { normalizeKey } from "../../scripts/accounts/keys";
import { RecoverFormSchema } from "@/models/recoverForm.schema";
import { hashToken } from "@/lib/mcp/tokens";
import { CredentialConflictError, guardCredentialChange } from "@/lib/auth/credentials";
import {
  clearRecoveryFailures,
  refundRecoveryAttempt,
  takeRecoveryAttempt,
} from "@/lib/auth/recoveryThrottle";

const CLOSED = "Registration is closed.";

export async function signup(formData: {
  name: string;
  email: string;
  password: string;
}) {
  const parsed = SignupFormSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: "Invalid form data." };
  }

  const { name, email, password } = parsed.data;

  const { registration } = await getInstanceState();
  if (!registration.open) {
    return { error: CLOSED };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    return { error: "An account with this email already exists." };
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    // Checked again at commit: an administrator may close it meanwhile
    await prisma.$transaction(async (tx) => {
      await assertRegistrationOpen(tx);
      await createUserWithDefaults(tx, {
        name,
        email,
        passwordHash: hashedPassword,
      });
    });
  } catch (error) {
    if (error instanceof RegistrationClosedError) return { error: CLOSED };
    throw error;
  }
  // A lock set before the account existed must not block its first sign-in
  clearLoginFailures(email);

  return { success: true };
}

export async function authenticate(
  prevState: string | undefined,
  formData: FormData
) {
  try {
    await delay(1000);
    await signIn("credentials", {
      email: formData.get("email") as string,
      password: formData.get("password") as string,
      redirect: false,
    });
    return null;
  } catch (error) {
    if (error instanceof AuthError) {
      switch (error.type) {
        case "CredentialsSignin":
          return (error as CredentialsSignin).code === LOGIN_RATE_LIMITED_CODE
            ? "Too many failed sign-in attempts. Try again in a few minutes."
            : "Invalid credentials.";
        default:
          return "Something went wrong.";
      }
    }
    throw error;
  }
}

const RECOVERY_REJECTED = "Email or recovery key is incorrect.";

export async function recoverAccount(
  input: unknown,
): Promise<{ success: true } | { success: false; message: string }> {
  const parsed = RecoverFormSchema.safeParse(input);
  if (!parsed.success) return { success: false, message: "Invalid form data." };
  const { email, recoveryKey, newPassword } = parsed.data;
  const normalized = normalizeKey(recoveryKey);
  if (!normalized) return { success: false, message: RECOVERY_REJECTED };

  const attempt = takeRecoveryAttempt(email);
  if (attempt === null) {
    return { success: false, message: "Too many attempts. Try again in a few minutes." };
  }

  try {
    const recoveryKeyHash = hashToken(normalized);
    const account = await prisma.user.findFirst({
      where: { email, recoveryKeyHash },
      select: { id: true, sessionVersion: true },
    });
    if (!account) return { success: false, message: RECOVERY_REJECTED };

    const password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      await guardCredentialChange(tx, {
        userId: account.id,
        readVersion: account.sessionVersion,
        revokeSessions: true,
        recoveryKeyHash,
      });
      await tx.user.update({
        where: { id: account.id },
        data: { password, recoveryKeyHash: null, recoveryKeyCreatedAt: null },
      });
      await tx.mcpAccessToken.deleteMany({ where: { userId: account.id } });
    });
  } catch (error) {
    refundRecoveryAttempt(email, attempt);
    if (error instanceof CredentialConflictError) {
      return { success: false, message: "Try again." };
    }
    throw error;
  }
  clearRecoveryFailures(email);
  clearLoginFailures(email);
  return { success: true };
}
