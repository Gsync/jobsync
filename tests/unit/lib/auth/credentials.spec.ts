import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import { takeLoginAttempt } from "@/lib/auth/loginThrottle";
import {
  CredentialConflictError,
  confirmCurrentPassword,
  guardCredentialChange,
} from "@/lib/auth/credentials";

vi.mock("@/lib/db", () => ({
  default: { user: { findUnique: vi.fn() } },
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn() },
}));

const WRONG = "Current password is incorrect.";
const LOCKED = "Too many failed attempts. Try again in a few minutes.";

let counter = 0;
const freshUser = () => ({ id: "u1", email: `owner${++counter}@example.com` });

const fakeTx = (count: number) => {
  const updateMany = vi.fn().mockResolvedValue({ count });
  return { tx: { user: { updateMany } } as never, updateMany };
};

describe("guardCredentialChange", () => {
  const input = { userId: "u1", readVersion: 3, revokeSessions: true };

  it("throws CredentialConflictError when no row matches", async () => {
    const { tx } = fakeTx(0);

    const result = guardCredentialChange(tx, input);

    await expect(result).rejects.toBeInstanceOf(CredentialConflictError);
    await expect(result).rejects.toThrow("Try again.");
  });

  it("bumps the version when revoking", async () => {
    const { tx, updateMany } = fakeTx(1);

    expect(await guardCredentialChange(tx, input)).toBe(4);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "u1", sessionVersion: 3 },
      data: { sessionVersion: 4 },
    });
  });

  it("writes the read version back when not revoking", async () => {
    const { tx, updateMany } = fakeTx(1);

    const version = await guardCredentialChange(tx, {
      ...input,
      revokeSessions: false,
    });

    expect(version).toBe(3);
    expect(updateMany.mock.calls[0][0].data).toEqual({ sessionVersion: 3 });
  });

  it("adds recoveryKeyHash to the where only when given", async () => {
    const { tx, updateMany } = fakeTx(1);

    await guardCredentialChange(tx, input);
    await guardCredentialChange(tx, { ...input, recoveryKeyHash: "abc" });

    expect(updateMany.mock.calls[0][0].where).toEqual({
      id: "u1",
      sessionVersion: 3,
    });
    expect(updateMany.mock.calls[1][0].where).toEqual({
      id: "u1",
      sessionVersion: 3,
      recoveryKeyHash: "abc",
    });
  });
});

describe("confirmCurrentPassword", () => {
  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      password: "hash",
      sessionVersion: 2,
    } as never);
    vi.mocked(bcrypt.compare).mockImplementation(
      async (password) => password === "right-pass",
    );
  });

  async function failFiveTimes(user: { id: string; email: string }) {
    for (let i = 0; i < 5; i++) {
      expect(await confirmCurrentPassword(user, "wrong-pass")).toEqual({
        ok: false,
        message: WRONG,
      });
    }
  }

  it("returns the stored session version for the right password", async () => {
    expect(await confirmCurrentPassword(freshUser(), "right-pass")).toEqual({
      ok: true,
      sessionVersion: 2,
    });
  });

  it("five wrong current passwords lock the sixth check without calling bcrypt", async () => {
    const user = freshUser();
    await failFiveTimes(user);
    vi.mocked(bcrypt.compare).mockClear();

    expect(await confirmCurrentPassword(user, "right-pass")).toEqual({
      ok: false,
      message: LOCKED,
    });
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  it("the lock is shared with sign-in", async () => {
    const user = freshUser();
    await failFiveTimes(user);

    expect(takeLoginAttempt(user.email)).toBeNull();
  });

  it("a DB error refunds the attempt", async () => {
    const user = freshUser();
    vi.mocked(prisma.user.findUnique).mockRejectedValue(new Error("db down"));
    for (let i = 0; i < 5; i++) {
      await expect(confirmCurrentPassword(user, "right-pass")).rejects.toThrow(
        "db down",
      );
    }

    expect(takeLoginAttempt(user.email)).not.toBeNull();
  });

  it("success clears earlier failures", async () => {
    const user = freshUser();
    for (let i = 0; i < 4; i++) {
      await confirmCurrentPassword(user, "wrong-pass");
    }

    expect((await confirmCurrentPassword(user, "right-pass")).ok).toBe(true);
    await failFiveTimes(user);
  });
});
