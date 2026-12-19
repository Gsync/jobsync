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
  takeLoginAttempt,
} from "./lib/auth/loginThrottle";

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

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(credentials) {
        const parsedCredentials = z
          .object({ email: z.email(), password: z.string().min(6) })
          .safeParse(credentials);

        if (!parsedCredentials.success) {
          console.log("Invalid credentials");
          return null;
        }
        const { email, password } = parsedCredentials.data;
        // Counted before the lookup, so unknown emails lock like real ones
        if (!takeLoginAttempt(email)) throw new LoginRateLimited();

        const user = await getUser(email);
        if (user && (await bcrypt.compare(password, user.password))) {
          clearLoginFailures(email);
          return user;
        }
        console.log("Invalid credentials");
        return null;
      },
    }),
  ],
});
