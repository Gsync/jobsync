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
import { verifySessionVersion } from "./lib/auth/sessionVersion";
import { log } from "./lib/telemetry";
import { isDemoServing } from "./lib/demo/mode";
import { demoAuth } from "./lib/demo/session";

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

type SessionVersionClaim = { version: number; proof: string };

const nextAuth = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    async jwt({ token, user, trigger, session }) {
      if (user?.id) {
        const sessionVersion = user.sessionVersion ?? 0;
        return { ...token, id: user.id, sessionVersion };
      }
      const id = (token.id as string | undefined) ?? token.sub;
      if (!id) return null;
      // A signed JWT proves nothing about the row: it may be gone or revoked
      const row = await prisma.user
        .findUnique({ where: { id }, select: { sessionVersion: true } })
        .catch((error: unknown) => {
          log.warn("[Auth] Session version check failed", {
            error: String(error),
          });
          return "unavailable" as const;
        });
      // A database blip must not sign everyone out; no data reads work anyway
      if (row === "unavailable") return token;
      if (!row) return null;
      // Any client can POST /api/auth/session; only a server proof adopts
      const claim = (
        session as { sessionVersionProof?: SessionVersionClaim } | undefined
      )?.sessionVersionProof;
      if (
        trigger === "update" &&
        claim?.version === row.sessionVersion &&
        verifySessionVersion(id, claim.version, claim.proof)
      ) {
        return { ...token, sessionVersion: row.sessionVersion };
      }
      return (token.sessionVersion ?? 0) === row.sessionVersion ? token : null;
    },
  },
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

export const { handlers, signIn, signOut, unstable_update } = nextAuth;
export const auth = isDemoServing()
  ? (demoAuth as typeof nextAuth.auth)
  : nextAuth.auth;
