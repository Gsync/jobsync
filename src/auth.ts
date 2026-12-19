import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { authConfig } from "./auth.config";
import { User } from "./models/user.model";
import prisma from "./lib/db";
import {
  LOGIN_RATE_LIMITED_CODE,
  clearLoginFailures,
  refundLoginAttempt,
  takeLoginAttempt,
} from "./lib/auth/loginThrottle";
import { LOGIN_THROTTLE } from "./lib/constants";

// Compared when no user exists, so unknown emails take as long as real ones
const DUMMY_HASH =
  "$2b$10$znLahsA6Dd.HzJyFVSwaqO5SzUZV1OzfaEGxASyp8hq2MNo3CPRPq";

class LoginRateLimited extends CredentialsSignin {
  code = LOGIN_RATE_LIMITED_CODE;
}

async function getUser(email: string): Promise<User | undefined> {
  try {
    const user = await prisma.user.findUnique({
      where: { email },
    });
    return user || undefined;
  } catch (error) {
    console.error("Failed to fetch user:", error);
    throw new Error("Failed to fetch user.");
  }
}

async function checkPassword(
  email: string,
  password: string,
): Promise<User | null> {
  const user = await getUser(email);
  const valid = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  return user && valid ? user : null;
}

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(credentials) {
        const parsedCredentials = z
          .object({
            email: z.email().max(LOGIN_THROTTLE.MAX_EMAIL_LENGTH),
            password: z.string().min(6),
          })
          .safeParse(credentials);

        if (!parsedCredentials.success) {
          console.log("Invalid credentials");
          return null;
        }
        const { email, password } = parsedCredentials.data;
        // Counted before the lookup, so unknown emails lock like real ones
        const attempt = takeLoginAttempt(email);
        if (attempt === null) throw new LoginRateLimited();

        const user = await checkPassword(email, password).catch((error) => {
          // A server error is not a wrong password
          refundLoginAttempt(email, attempt);
          throw error;
        });
        if (!user) {
          console.log("Invalid credentials");
          return null;
        }
        clearLoginFailures(email);
        return user;
      },
    }),
  ],
});
