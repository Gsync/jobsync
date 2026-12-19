import prisma from "@/lib/db";
import {
  RegistrationClosedError,
  assertRegistrationOpen,
  getInstanceState,
  isRegistrationForcedClosed,
} from "@/lib/instance/policy";

vi.mock("@/lib/db", () => ({
  default: { instanceSettings: { findUnique: vi.fn() } },
}));

vi.mock("@/lib/telemetry", () => ({
  log: { error: vi.fn(), warn: vi.fn() },
}));

const findUnique = vi.mocked(prisma.instanceSettings.findUnique);

const row = (over: Record<string, unknown> = {}) =>
  ({
    id: 1,
    registrationEnabled: false,
    setupCompletedAt: new Date(),
    setupSecretHash: null,
    setupSecretExpiresAt: null,
    ...over,
  }) as never;

const fakeTx = (count: number) => {
  const updateMany = vi.fn().mockResolvedValue({ count });
  return { tx: { instanceSettings: { updateMany } } as never, updateMany };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isRegistrationForcedClosed", () => {
  it("is true only for the literal string true", () => {
    expect(isRegistrationForcedClosed({ DISABLE_REGISTRATION: "true" })).toBe(true);
    expect(isRegistrationForcedClosed({ DISABLE_REGISTRATION: "false" })).toBe(false);
    expect(isRegistrationForcedClosed({})).toBe(false);
  });
});

describe("getInstanceState", () => {
  it("missing row reads as closed and not pending", async () => {
    findUnique.mockResolvedValue(null);

    const state = await getInstanceState();

    expect(state).toEqual({
      setupPending: false,
      registration: { open: false, forcedClosed: false },
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1 } }),
    );
  });

  it("a failed lookup reads as closed and not pending", async () => {
    findUnique.mockRejectedValue(new Error("db down"));

    const state = await getInstanceState();

    expect(state).toEqual({
      setupPending: false,
      registration: { open: false, forcedClosed: false },
    });
  });

  it("reports setup pending while setupCompletedAt is empty", async () => {
    findUnique.mockResolvedValue(row({ setupCompletedAt: null }));

    const state = await getInstanceState();

    expect(state.setupPending).toBe(true);
  });

  it("the override closes an open row", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "true");
    findUnique.mockResolvedValue(row({ registrationEnabled: true }));

    const state = await getInstanceState();

    expect(state.registration).toEqual({ open: false, forcedClosed: true });
  });

  it("an override of false or unset defers to the row", async () => {
    findUnique.mockResolvedValue(row({ registrationEnabled: true }));
    vi.stubEnv("DISABLE_REGISTRATION", "false");
    expect((await getInstanceState()).registration).toEqual({
      open: true,
      forcedClosed: false,
    });

    vi.stubEnv("DISABLE_REGISTRATION", "");
    expect((await getInstanceState()).registration).toEqual({
      open: true,
      forcedClosed: false,
    });
  });

  it("the override never opens a closed row", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "false");
    findUnique.mockResolvedValue(row({ registrationEnabled: false }));

    const state = await getInstanceState();

    expect(state.registration.open).toBe(false);
  });
});

describe("assertRegistrationOpen", () => {
  it("passes when the guarded update locks an open row", async () => {
    const { tx, updateMany } = fakeTx(1);

    await expect(assertRegistrationOpen(tx)).resolves.toBeUndefined();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 1, registrationEnabled: true },
      data: { registrationEnabled: true },
    });
  });

  it("throws on zero rows", async () => {
    const { tx } = fakeTx(0);

    const result = assertRegistrationOpen(tx);

    await expect(result).rejects.toBeInstanceOf(RegistrationClosedError);
    await expect(result).rejects.toThrow("Registration is closed.");
  });

  it("throws when forced closed, without writing", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "true");
    const { tx, updateMany } = fakeTx(1);

    await expect(assertRegistrationOpen(tx)).rejects.toBeInstanceOf(
      RegistrationClosedError,
    );
    expect(updateMany).not.toHaveBeenCalled();
  });
});
