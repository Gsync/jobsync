import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";
import { refreshSession } from "@/lib/auth/refreshSession";
import { takeLoginAttempt } from "@/lib/auth/loginThrottle";
import { hashToken } from "@/lib/mcp/tokens";
import { normalizeKey } from "../../../scripts/accounts/keys";
import {
  changePassword,
  getSecurityStatus,
  regenerateRecoveryKey,
  signOutOtherSessions,
} from "@/actions/security.actions";

// Only these delegates exist: an mcpAccessToken call would throw
vi.mock("@/lib/db", () => ({
  default: {
    user: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/utils/user.utils", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/auth/refreshSession", () => ({
  refreshSession: vi.fn(),
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn(), hash: vi.fn() },
}));

vi.mock("@/lib/telemetry", () => ({
  log: { error: vi.fn(), warn: vi.fn() },
}));

const findUnique = vi.mocked(prisma.user.findUnique);
const updateMany = vi.mocked(prisma.user.updateMany);
const update = vi.mocked(prisma.user.update);
const compare = vi.mocked(bcrypt.compare);
const refresh = vi.mocked(refreshSession);

const CURRENT = "current-password-1";
const NEW = "a-brand-new-passphrase";
const READ_VERSION = 4;

let counter = 0;
let email = "";

const change = (overrides: Partial<Parameters<typeof changePassword>[0]> = {}) =>
  changePassword({
    currentPassword: CURRENT,
    newPassword: NEW,
    confirmPassword: NEW,
    replaceRecoveryKey: false,
    ...overrides,
  });

const prismaCalls = () =>
  JSON.stringify([
    findUnique.mock.calls,
    updateMany.mock.calls,
    update.mock.calls,
  ]);

beforeEach(() => {
  email = `owner${++counter}@example.com`;
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: "u1",
    name: "Owner",
    email,
  });
  findUnique.mockResolvedValue({
    password: "stored-hash",
    sessionVersion: READ_VERSION,
  } as never);
  updateMany.mockResolvedValue({ count: 1 } as never);
  update.mockResolvedValue({} as never);
  vi.mocked(prisma.$transaction).mockImplementation(((fn: never) =>
    (fn as (tx: unknown) => unknown)(prisma)) as never);
  compare.mockResolvedValue(true as never);
  vi.mocked(bcrypt.hash).mockResolvedValue("new-hash" as never);
  refresh.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getSecurityStatus", () => {
  it("reports whether a key is set and when, never the hash", async () => {
    const createdAt = new Date("2026-12-01T00:00:00Z");
    findUnique.mockResolvedValue({
      recoveryKeyHash: "abc",
      recoveryKeyCreatedAt: createdAt,
    } as never);

    const result = await getSecurityStatus();

    expect(result).toEqual({
      success: true,
      data: { recoveryKeySet: true, recoveryKeyCreatedAt: createdAt },
    });
    expect(findUnique.mock.calls[0][0]).toMatchObject({
      where: { id: "u1" },
    });
  });

  it("reports no key for an upgraded account", async () => {
    findUnique.mockResolvedValue({
      recoveryKeyHash: null,
      recoveryKeyCreatedAt: null,
    } as never);

    const result = await getSecurityStatus();

    expect(result).toEqual({
      success: true,
      data: { recoveryKeySet: false, recoveryKeyCreatedAt: null },
    });
  });

  it("fails for a signed-out caller", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    const result = await getSecurityStatus();

    expect(result).toEqual({ success: false, message: "Not authenticated" });
  });
});

describe("changePassword", () => {
  it("change password revokes other sessions and refreshes this one", async () => {
    const result = await change();

    expect(result).toEqual({
      success: true,
      data: { recoveryKey: null, sessionRefreshed: true },
    });
    expect(updateMany.mock.calls[0][0]).toEqual({
      where: { id: "u1", sessionVersion: READ_VERSION },
      data: { sessionVersion: READ_VERSION + 1 },
    });
    expect(update.mock.calls[0][0]).toMatchObject({
      where: { id: "u1" },
      data: { password: "new-hash" },
    });
    expect(refresh).toHaveBeenCalledWith("u1", READ_VERSION + 1);
  });

  it("change password keeps access tokens", async () => {
    const result = await change({ replaceRecoveryKey: true });

    // The mock has no mcpAccessToken delegate, so any call would fail here
    expect(result.success).toBe(true);
    expect(prismaCalls()).not.toContain("mcpAccessToken");
  });

  it("a failed refresh still returns success with the new key", async () => {
    refresh.mockResolvedValue(false);

    const result = await change({ replaceRecoveryKey: true });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.sessionRefreshed).toBe(false);
    expect(result.data.recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
  });

  it("a refresh that throws still returns success with the new key", async () => {
    refresh.mockRejectedValue(new Error("cookie write failed"));

    const result = await change({ replaceRecoveryKey: true });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.sessionRefreshed).toBe(false);
    expect(result.data.recoveryKey).not.toBeNull();
  });

  it("change password with replaceRecoveryKey returns a new key and stores only its hash", async () => {
    const result = await change({ replaceRecoveryKey: true });

    expect(result.success).toBe(true);
    if (!result.success) return;
    const key = result.data.recoveryKey!;
    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.recoveryKeyHash).toBe(hashToken(normalizeKey(key)!));
    expect(data.recoveryKeyCreatedAt).toBeInstanceOf(Date);
    expect(prismaCalls()).not.toContain(key);
    expect(prismaCalls()).not.toContain(normalizeKey(key)!);
  });

  it("change password without replacement keeps the existing key", async () => {
    await change();

    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("recoveryKeyHash");
    expect(data).not.toHaveProperty("recoveryKeyCreatedAt");
  });

  it("rejects a new password under 15 characters or a mismatched confirmation before checking the current password", async () => {
    const short = await change({ newPassword: "short", confirmPassword: "short" });
    const mismatch = await change({ confirmPassword: `${NEW}x` });

    expect(short).toEqual({
      success: false,
      message: "Password must be at least 15 characters.",
    });
    expect(mismatch).toEqual({
      success: false,
      message: "Passwords do not match.",
    });
    expect(compare).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("regenerateRecoveryKey", () => {
  it("regenerating keeps other sessions signed in", async () => {
    const result = await regenerateRecoveryKey({ currentPassword: CURRENT });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(updateMany.mock.calls[0][0]).toEqual({
      where: { id: "u1", sessionVersion: READ_VERSION },
      data: { sessionVersion: READ_VERSION },
    });
    expect(update.mock.calls[0][0]).toMatchObject({
      where: { id: "u1" },
      data: { recoveryKeyHash: hashToken(normalizeKey(result.data.recoveryKey)!) },
    });
    expect(prismaCalls()).not.toContain(result.data.recoveryKey);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("signOutOtherSessions", () => {
  it("sign out other sessions bumps the version and keeps password, key and tokens", async () => {
    const result = await signOutOtherSessions({ currentPassword: CURRENT });

    expect(result).toEqual({ success: true, data: { sessionRefreshed: true } });
    expect(updateMany.mock.calls[0][0]).toEqual({
      where: { id: "u1", sessionVersion: READ_VERSION },
      data: { sessionVersion: READ_VERSION + 1 },
    });
    expect(update).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledWith("u1", READ_VERSION + 1);
  });

  it("a failed refresh still returns success", async () => {
    refresh.mockResolvedValue(false);

    const result = await signOutOtherSessions({ currentPassword: CURRENT });

    expect(result).toEqual({ success: true, data: { sessionRefreshed: false } });
  });
});

describe("all credential actions", () => {
  const actions = [
    ["changePassword", () => change({ replaceRecoveryKey: true })],
    ["regenerateRecoveryKey", () => regenerateRecoveryKey({ currentPassword: CURRENT })],
    ["signOutOtherSessions", () => signOutOtherSessions({ currentPassword: CURRENT })],
  ] as const;

  it.each(actions)(
    "%s answers Try again. when the guard finds no row",
    async (_name, run) => {
      updateMany.mockResolvedValue({ count: 0 } as never);

      const result = await run();

      expect(result).toEqual({ success: false, message: "Try again." });
      expect(update).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it.each(actions)(
    "%s answers a wrong current password without writing",
    async (_name, run) => {
      compare.mockResolvedValue(false as never);

      const result = await run();

      expect(result).toEqual({
        success: false,
        message: "Current password is incorrect.",
      });
      expect(updateMany).not.toHaveBeenCalled();
    },
  );

  it("a wrong current password on each action counts toward the shared lock", async () => {
    compare.mockResolvedValue(false as never);

    await change();
    await change();
    await regenerateRecoveryKey({ currentPassword: "wrong" });
    await regenerateRecoveryKey({ currentPassword: "wrong" });
    await signOutOtherSessions({ currentPassword: "wrong" });

    expect(takeLoginAttempt(email)).toBeNull();
    const locked = await signOutOtherSessions({ currentPassword: CURRENT });
    expect(locked).toEqual({
      success: false,
      message: "Too many failed attempts. Try again in a few minutes.",
    });
  });
});
