import NextAuth, { type NextAuthConfig } from "next-auth";
import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import "@/auth";
import { LOGIN_RATE_LIMITED_CODE } from "@/lib/auth/loginThrottle";
import { signSessionVersion } from "@/lib/auth/sessionVersion";

vi.mock("@/lib/db", () => ({
  default: { user: { findUnique: vi.fn() } },
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn() },
}));

type Authorize = (credentials: Record<string, string>) => Promise<unknown>;
// Captured at load: clearMocks empties mock.calls before every test.
const config = vi.mocked(NextAuth).mock.calls[0][0] as NextAuthConfig;
const authorize = (config.providers[0] as unknown as { authorize: Authorize })
  .authorize;

type Jwt = (params: Record<string, unknown>) => Promise<unknown>;
const jwt = config.callbacks!.jwt as unknown as Jwt;

const user = { id: "u1", email: "", password: "hash" };
let counter = 0;
const freshEmail = () => `owner${++counter}@example.com`;

async function failFiveTimes(email: string) {
  for (let i = 0; i < 5; i++) {
    expect(await authorize({ email, password: "wrong-pass" })).toBeNull();
  }
}

describe("credentials authorize", () => {
  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);
    vi.mocked(bcrypt.compare).mockImplementation(
      async (password) => password === "right-pass",
    );
  });

  it("refuses the sixth attempt without checking the password", async () => {
    const email = freshEmail();
    await failFiveTimes(email);
    vi.mocked(bcrypt.compare).mockClear();

    await expect(
      authorize({ email, password: "wrong-pass" }),
    ).rejects.toMatchObject({ code: LOGIN_RATE_LIMITED_CODE });
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  it("refuses the right password while the account is locked", async () => {
    const email = freshEmail();
    await failFiveTimes(email);

    await expect(
      authorize({ email, password: "right-pass" }),
    ).rejects.toMatchObject({ code: LOGIN_RATE_LIMITED_CODE });
  });

  it("locks an unknown email the same way", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    const email = freshEmail();
    await failFiveTimes(email);

    await expect(
      authorize({ email, password: "wrong-pass" }),
    ).rejects.toMatchObject({ code: LOGIN_RATE_LIMITED_CODE });
  });

  it("clears the count after a successful sign-in", async () => {
    const email = freshEmail();
    for (let i = 0; i < 4; i++) {
      await authorize({ email, password: "wrong-pass" });
    }

    expect(await authorize({ email, password: "right-pass" })).toBe(user);
    await failFiveTimes(email);
  });

  it("refuses an email longer than 254 characters before counting it", async () => {
    const email = `${"a".repeat(250)}@x.com`;

    expect(await authorize({ email, password: "wrong-pass" })).toBeNull();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("does not count an attempt that ends in a database error", async () => {
    const email = freshEmail();
    vi.mocked(prisma.user.findUnique).mockRejectedValue(new Error("db down"));
    for (let i = 0; i < 5; i++) {
      await expect(
        authorize({ email, password: "right-pass" }),
      ).rejects.toThrow("Failed to fetch user.");
    }
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);

    expect(await authorize({ email, password: "right-pass" })).toBe(user);
  });

  it("does not lock a user whose fifth attempt hits a database error", async () => {
    const email = freshEmail();
    for (let i = 0; i < 4; i++) {
      await authorize({ email, password: "wrong-pass" });
    }
    vi.mocked(prisma.user.findUnique).mockRejectedValue(new Error("db down"));
    await expect(
      authorize({ email, password: "right-pass" }),
    ).rejects.toThrow("Failed to fetch user.");
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);

    expect(await authorize({ email, password: "right-pass" })).toBe(user);
  });

  it("checks a password for an unknown email too, so timing matches", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

    expect(
      await authorize({ email: freshEmail(), password: "right-pass" }),
    ).toBeNull();
    expect(bcrypt.compare).toHaveBeenCalledTimes(1);
  });
});

describe("jwt session version", () => {
  beforeAll(() => {
    vi.stubEnv("AUTH_SECRET", "test-secret");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  const storedVersion = (sessionVersion: number) =>
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      sessionVersion,
    } as never);
  const update = (session: unknown, token: Record<string, unknown>) =>
    jwt({ token, trigger: "update", session });

  it("copies the version from the signing-in user without a DB read", async () => {
    const token = await jwt({
      token: { sub: "u1" },
      user: { id: "u1", sessionVersion: 3 },
      trigger: "signIn",
    });

    expect(token).toEqual({ sub: "u1", id: "u1", sessionVersion: 3 });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("keeps a token whose version matches", async () => {
    storedVersion(2);
    const token = { id: "u1", sessionVersion: 2 };

    expect(await jwt({ token })).toBe(token);
  });

  it("revokes a token whose version moved on", async () => {
    storedVersion(3);

    expect(await jwt({ token: { id: "u1", sessionVersion: 2 } })).toBeNull();
  });

  it("keeps a pre-upgrade token without a version", async () => {
    storedVersion(0);
    const token = { id: "u1" };

    expect(await jwt({ token })).toBe(token);
  });

  // Auth.js reads a throw as no session, and the dashboard drops the cookie
  it("keeps the token when the user lookup fails", async () => {
    vi.mocked(prisma.user.findUnique).mockRejectedValue(new Error("db down"));
    const token = { id: "u1", sessionVersion: 2 };

    expect(await jwt({ token })).toBe(token);
  });

  it("revokes when the user row is gone", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

    expect(await jwt({ token: { id: "u1", sessionVersion: 0 } })).toBeNull();
  });

  it("adopts the stored version on update with a valid proof", async () => {
    storedVersion(3);
    const claim = { version: 3, proof: signSessionVersion("u1", 3) };

    const token = await update({ sessionVersionProof: claim }, {
      id: "u1",
      sessionVersion: 2,
    });

    expect(token).toEqual({ id: "u1", sessionVersion: 3 });
  });

  it("ignores an update without a proof", async () => {
    storedVersion(3);
    const stale = { id: "u1", sessionVersion: 2 };

    expect(await update({}, stale)).toBeNull();
    expect(await update({ sessionVersionProof: { version: 3 } }, stale)).toBeNull();
  });

  it("ignores an update with a forged proof", async () => {
    storedVersion(3);
    const forged = { version: 3, proof: "0".repeat(64) };

    expect(
      await update({ sessionVersionProof: forged }, { id: "u1", sessionVersion: 2 }),
    ).toBeNull();
  });

  it("ignores an update with a proof for another version", async () => {
    storedVersion(3);
    const old = { version: 2, proof: signSessionVersion("u1", 2) };
    const ahead = { version: 3, proof: signSessionVersion("u1", 4) };
    const stale = { id: "u1", sessionVersion: 1 };

    expect(await update({ sessionVersionProof: old }, stale)).toBeNull();
    expect(await update({ sessionVersionProof: ahead }, stale)).toBeNull();
  });

  it("ignores an update with another user's proof", async () => {
    storedVersion(3);
    const claim = { version: 3, proof: signSessionVersion("u2", 3) };

    expect(
      await update({ sessionVersionProof: claim }, { id: "u1", sessionVersion: 2 }),
    ).toBeNull();
  });
});
