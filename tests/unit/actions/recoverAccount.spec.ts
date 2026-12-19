import bcrypt from "bcryptjs";
import { recoverAccount } from "@/actions/auth.actions";
import { clearLoginFailures, takeLoginAttempt } from "@/lib/auth/loginThrottle";
import { clearRecoveryFailures, takeRecoveryAttempt } from "@/lib/auth/recoveryThrottle";
import { hashToken } from "@/lib/mcp/tokens";

const db = vi.hoisted(() => {
  const tx = {
    user: { updateMany: vi.fn(), update: vi.fn() },
    mcpAccessToken: { deleteMany: vi.fn() },
  };
  return {
    tx,
    user: { findFirst: vi.fn() },
    $transaction: vi.fn((work: (client: typeof tx) => Promise<void>) => work(tx)),
  };
});
vi.mock("@/lib/db", () => ({ default: db }));
vi.mock("@/auth", () => ({ signIn: vi.fn() }));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn() } }));

const input = {
  email: "owner@example.com",
  recoveryKey: "7k2m 9qxr 4tbn h8wd",
  newPassword: "correct horse battery",
  confirmPassword: "correct horse battery",
};
const keyHash = hashToken("7K2M9QXR4TBNH8WD");
const owner = { id: "owner-id", sessionVersion: 4 };
const rejected = { success: false, message: "Email or recovery key is incorrect." };
const conflict = { success: false, message: "Try again." };
const checkedKey = { id: owner.id, sessionVersion: 4, recoveryKeyHash: keyHash };

beforeEach(() => {
  clearLoginFailures(input.email);
  clearRecoveryFailures(input.email);
  db.user.findFirst.mockResolvedValue(owner);
  db.tx.user.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(bcrypt.hash).mockResolvedValue("password-hash" as never);
});

it("replaces the password, clears the key, revokes sessions and deletes tokens in one transaction", async () => {
  expect(await recoverAccount(input)).toEqual({ success: true });
  expect(bcrypt.hash).toHaveBeenCalledWith(input.newPassword, 10);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(db.tx.user.updateMany).toHaveBeenCalledWith({
    where: checkedKey, data: { sessionVersion: 5 },
  });
  expect(db.tx.user.update).toHaveBeenCalledWith({
    where: { id: owner.id },
    data: { password: "password-hash", recoveryKeyHash: null, recoveryKeyCreatedAt: null },
  });
  expect(db.tx.mcpAccessToken.deleteMany).toHaveBeenCalledWith({ where: { userId: owner.id } });
  expect(db.tx.user.updateMany).toHaveBeenCalledBefore(db.tx.user.update);
  expect(db.tx.user.updateMany).toHaveBeenCalledBefore(db.tx.mcpAccessToken.deleteMany);
});

it.each(["unknown", "keyless", "wrong-key"])("uses one identical lookup and failure response for %s", async (account) => {
  const email = account + "@example.com";
  const rows = [
    { email: "keyless@example.com", recoveryKeyHash: null },
    { email: "wrong-key@example.com", recoveryKeyHash: hashToken("123456789ABCDEFG") },
  ];
  db.user.findFirst.mockImplementation(({ where }) =>
    Promise.resolve(rows.find(row => row.email === where.email && row.recoveryKeyHash === where.recoveryKeyHash) ?? null),
  );
  expect(await recoverAccount({ ...input, email })).toEqual(rejected);
  expect(db.user.findFirst).toHaveBeenCalledExactlyOnceWith({
    where: { email, recoveryKeyHash: keyHash }, select: { id: true, sessionVersion: true },
  });
  expect(bcrypt.hash).not.toHaveBeenCalled();
  expect(db.$transaction).not.toHaveBeenCalled();
});

it("allows only one concurrent redemption of the same key", async () => {
  db.tx.user.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  const results = await Promise.all([recoverAccount(input), recoverAccount(input)]);
  expect(results).toEqual(expect.arrayContaining([{ success: true }, conflict]));
  expect(db.tx.user.update).toHaveBeenCalledTimes(1);
  expect(db.tx.mcpAccessToken.deleteMany).toHaveBeenCalledTimes(1);
});

it("rejects a key replaced after lookup even if the session version still matches", async () => {
  db.tx.user.updateMany.mockResolvedValue({ count: 0 });
  expect(await recoverAccount(input)).toEqual(conflict);
  expect(db.tx.user.updateMany).toHaveBeenCalledWith({
    where: checkedKey, data: { sessionVersion: 5 },
  });
  expect(db.tx.user.update).not.toHaveBeenCalled();
  expect(db.tx.mcpAccessToken.deleteMany).not.toHaveBeenCalled();
});

it("locks recovery on the sixth wrong key without locking sign-in", async () => {
  db.user.findFirst.mockResolvedValue(null);
  for (let i = 0; i < 5; i++) expect(await recoverAccount(input)).toEqual(rejected);
  expect(await recoverAccount(input)).toEqual({
    success: false, message: "Too many attempts. Try again in a few minutes.",
  });
  expect(db.user.findFirst).toHaveBeenCalledTimes(5);
  expect(takeLoginAttempt(input.email)).not.toBeNull();
});

it("recovers with sign-in locked and clears both failure counts on success", async () => {
  for (let i = 0; i < 5; i++) takeLoginAttempt(input.email);
  for (let i = 0; i < 4; i++) takeRecoveryAttempt(input.email);
  expect(takeLoginAttempt(input.email)).toBeNull();
  expect(await recoverAccount(input)).toEqual({ success: true });
  expect(takeLoginAttempt(input.email)).not.toBeNull();
  expect(takeRecoveryAttempt(input.email)).not.toBeNull();
});

it.each(["lookup", "transaction"])("refunds a recovery attempt on a %s error", async (stage) => {
  for (let i = 0; i < 4; i++) takeRecoveryAttempt(input.email);
  const error = new Error("database unavailable");
  if (stage === "lookup") db.user.findFirst.mockRejectedValueOnce(error);
  else db.tx.mcpAccessToken.deleteMany.mockRejectedValueOnce(error);
  await expect(recoverAccount(input)).rejects.toBe(error);
  expect(takeRecoveryAttempt(input.email)).not.toBeNull();
});

it.each([
  [{ newPassword: "short", confirmPassword: "short" }, "Invalid form data."],
  [{ confirmPassword: "some other passphrase" }, "Invalid form data."],
  [{ recoveryKey: "not a key" }, rejected.message],
])("rejects invalid input before counting an attempt or querying", async (changes, message) => {
  for (let i = 0; i < 4; i++) takeRecoveryAttempt(input.email);
  expect(await recoverAccount({ ...input, ...changes })).toEqual({ success: false, message });
  expect(db.user.findFirst).not.toHaveBeenCalled();
  expect(takeRecoveryAttempt(input.email)).not.toBeNull();
});

it("never logs the recovery key", async () => {
  const levels = ["debug", "info", "log", "warn", "error"] as const;
  const spies = levels.map(level => vi.spyOn(console, level).mockImplementation(() => {}));
  try {
    db.user.findFirst.mockResolvedValueOnce(null);
    expect(await recoverAccount(input)).toEqual(rejected);
    expect(await recoverAccount(input)).toEqual({ success: true });
    for (const spy of spies) {
      const logged = JSON.stringify(spy.mock.calls).toUpperCase().replace(/[\s-]/g, "");
      expect(logged).not.toContain("7K2M9QXR4TBNH8WD");
    }
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
