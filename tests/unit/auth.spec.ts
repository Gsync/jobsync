import NextAuth, { type NextAuthConfig } from "next-auth";
import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import "@/auth";
import { LOGIN_RATE_LIMITED_CODE } from "@/lib/auth/loginThrottle";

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
