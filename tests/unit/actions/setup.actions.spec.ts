import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import { completeSetup } from "@/actions/setup.actions";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { hashKey } from "../../../scripts/accounts/keys";

vi.mock("@/lib/db", () => {
  const mockPrisma: Record<string, unknown> = {
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma)),
    instanceSettings: { findUnique: vi.fn(), updateMany: vi.fn() },
    user: { create: vi.fn(), update: vi.fn() },
  };
  return { default: mockPrisma };
});

vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn() },
}));

vi.mock("@/lib/accounts/createUser", () => ({
  createUserWithDefaults: vi.fn(),
}));

const REJECTED = "The setup secret is invalid or has expired.";
const SECRET = "7K2M-9QXR-4TBN-H8WD";
const findUnique = vi.mocked(prisma.instanceSettings.findUnique);
const updateMany = vi.mocked(prisma.instanceSettings.updateMany);

const account = {
  name: "Owner Person",
  email: "owner@example.com",
  newPassword: "correct horse battery",
  confirmPassword: "correct horse battery",
};
const input = (over: Record<string, string> = {}) => ({
  ...account,
  secret: SECRET,
  ...over,
});

beforeEach(() => {
  vi.mocked(bcrypt.hash).mockResolvedValue("hashed" as never);
  vi.mocked(createUserWithDefaults).mockResolvedValue({ id: "u1" });
  findUnique.mockResolvedValue({ id: 1 } as never);
  updateMany.mockResolvedValue({ count: 1 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("completeSetup without a setup secret", () => {
  it.each([undefined, "false"])("allows a first claim with REQUIRE_SETUP_SECRET=%s", async (value) => {
    vi.stubEnv("REQUIRE_SETUP_SECRET", value);

    expect(await completeSetup(account)).toEqual({ success: true });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 1, setupCompletedAt: null },
      data: {
        setupCompletedAt: expect.any(Date),
        setupSecretHash: null,
        setupSecretExpiresAt: null,
        registrationEnabled: false,
      },
    });
    expect(createUserWithDefaults).toHaveBeenCalledWith(prisma, expect.objectContaining({ isAdmin: true }));
    expect(updateMany).toHaveBeenCalledBefore(vi.mocked(createUserWithDefaults));
  });

  it("skips hashing when setup is already complete", async () => {
    vi.stubEnv("REQUIRE_SETUP_SECRET", undefined);
    findUnique.mockResolvedValueOnce(null);

    expect(await completeSetup(account)).toEqual({ success: false, message: "Setup is no longer available." });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 1, setupCompletedAt: null },
      select: { id: true },
    });
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("does not queue concurrent password hashes for the same instance", async () => {
    vi.stubEnv("REQUIRE_SETUP_SECRET", undefined);
    const results = await Promise.all([completeSetup(account), completeSetup(account)]);

    expect(bcrypt.hash).toHaveBeenCalledTimes(1);
    expect(results).toContainEqual({ success: true });
    expect(results).toContainEqual({ success: false, message: expect.stringMatching(/try again/i) });
  });

  it("rejects a second claim when the pending row no longer matches", async () => {
    vi.stubEnv("REQUIRE_SETUP_SECRET", undefined);
    updateMany.mockResolvedValue({ count: 0 });

    expect(await completeSetup(account)).toEqual({ success: false, message: "Setup is no longer available." });
    expect(createUserWithDefaults).not.toHaveBeenCalled();
  });
});

describe("completeSetup with a required setup secret", () => {
  beforeEach(() => {
    vi.stubEnv("REQUIRE_SETUP_SECRET", "true");
  });

  it("rejects a direct submission without a secret", async () => {
    expect((await completeSetup(account)).success).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("creates the administrator and closes setup in one transaction", async () => {
    const result = await completeSetup(input());

    expect(result).toEqual({ success: true });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 1,
        setupCompletedAt: null,
        setupSecretHash: hashKey("7K2M9QXR4TBNH8WD"),
        setupSecretExpiresAt: { gt: expect.any(Date) },
      },
      data: {
        setupCompletedAt: expect.any(Date),
        setupSecretHash: null,
        setupSecretExpiresAt: null,
        registrationEnabled: false,
      },
    });
    expect(createUserWithDefaults).toHaveBeenCalledWith(prisma, {
      name: "Owner Person",
      email: "owner@example.com",
      passwordHash: "hashed",
      isAdmin: true,
    });
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createUserWithDefaults).mock.invocationCallOrder[0],
    );
  });

  it("accepts a secret typed in lowercase with spaces", async () => {
    const result = await completeSetup(
      input({ secret: " 7k2m 9qxr 4tbn h8wd " }),
    );

    expect(result).toEqual({ success: true });
    expect(updateMany.mock.calls[0][0].where).toMatchObject({
      setupSecretHash: hashKey("7K2M9QXR4TBNH8WD"),
    });
  });

  it("rejects a malformed secret before any query", async () => {
    const result = await completeSetup(input({ secret: "not-a-key" }));

    expect(result).toEqual({ success: false, message: REJECTED });
    expect(findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("skips hashing when the pending setup secret does not match or has expired", async () => {
    findUnique.mockResolvedValueOnce(null);

    expect(await completeSetup(input())).toEqual({ success: false, message: REJECTED });
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        id: 1,
        setupCompletedAt: null,
        setupSecretHash: hashKey("7K2M9QXR4TBNH8WD"),
        setupSecretExpiresAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects an invalid, expired or used secret without creating a user", async () => {
    updateMany.mockResolvedValue({ count: 0 });

    const result = await completeSetup(input());

    expect(result).toEqual({ success: false, message: REJECTED });
    expect(createUserWithDefaults).not.toHaveBeenCalled();
  });

  it("a seeding failure creates nothing and leaves the secret usable", async () => {
    vi.mocked(createUserWithDefaults).mockRejectedValue(new Error("boom"));

    const result = await completeSetup(input());

    expect(result.success).toBe(false);
    // The only write ran inside the rolled-back transaction callback
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  // create-user may already have made this account before setup runs
  it("says the email is taken instead of showing the database error", async () => {
    vi.mocked(createUserWithDefaults).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    expect(await completeSetup(input())).toEqual({
      success: false,
      message: "An account with this email already exists.",
    });
  });

  it("rejects a 14-character password before any query", async () => {
    const result = await completeSetup(
      input({ newPassword: "a".repeat(14), confirmPassword: "a".repeat(14) }),
    );

    expect(result.success).toBe(false);
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects mismatched passwords before any query", async () => {
    const result = await completeSetup(
      input({ confirmPassword: "something else entirely" }),
    );

    expect(result.success).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
