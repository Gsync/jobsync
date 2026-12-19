import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";
import {
  getAdministrationSettings,
  setRegistrationEnabled,
} from "@/actions/instanceSettings.actions";

// Only these delegates exist: touching any other model would throw
vi.mock("@/lib/db", () => ({
  default: {
    user: { findFirst: vi.fn() },
    instanceSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock("@/utils/user.utils", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/telemetry", () => ({
  log: { error: vi.fn(), warn: vi.fn() },
}));

const findFirst = vi.mocked(prisma.user.findFirst);
const upsert = vi.mocked(prisma.instanceSettings.upsert);
const findUnique = vi.mocked(prisma.instanceSettings.findUnique);

beforeEach(() => {
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u1" } as never);
  findFirst.mockResolvedValue({ id: "u1" } as never);
  findUnique.mockResolvedValue({
    registrationEnabled: false,
    setupCompletedAt: new Date(),
  } as never);
  upsert.mockResolvedValue({} as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("instanceSettings actions", () => {
  it("a non-admin cannot read or change registration", async () => {
    findFirst.mockResolvedValue(null);

    const read = await getAdministrationSettings();
    const write = await setRegistrationEnabled(true);

    expect(read).toEqual({ success: false, message: "Not authorized" });
    expect(write).toEqual({ success: false, message: "Not authorized" });
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "u1", isAdmin: true },
      select: { id: true },
    });
    expect(findUnique).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  // Settings loads this for every user; a non-admin is not an action error
  it("a non-admin reading the policy logs no error", async () => {
    findFirst.mockResolvedValue(null);

    await getAdministrationSettings();

    expect(console.error).not.toHaveBeenCalled();
  });

  it("a signed-out caller gets Not authenticated", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null as never);

    const write = await setRegistrationEnabled(true);

    expect(write).toEqual({ success: false, message: "Not authenticated" });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("an admin reads the registration policy", async () => {
    findUnique.mockResolvedValue({
      registrationEnabled: true,
      setupCompletedAt: new Date(),
    } as never);

    const result = await getAdministrationSettings();

    expect(result).toEqual({
      success: true,
      data: { open: true, forcedClosed: false },
    });
  });

  it("an admin can open and close registration", async () => {
    expect(await setRegistrationEnabled(true)).toEqual({ success: true });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        update: { registrationEnabled: true },
      }),
    );

    expect(await setRegistrationEnabled(false)).toEqual({ success: true });
    expect(upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        update: { registrationEnabled: false },
      }),
    );
  });

  it("recreating a missing row keeps setup complete", async () => {
    await setRegistrationEnabled(true);

    const arg = upsert.mock.calls[0][0];
    expect(arg.create).toEqual({
      id: 1,
      registrationEnabled: true,
      setupCompletedAt: expect.any(Date),
    });
    expect(arg.update).toEqual({ registrationEnabled: true });
  });

  it("enabling fails while forced closed", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "true");

    const result = await setRegistrationEnabled(true);

    expect(result).toEqual({
      success: false,
      message: "Registration is forced closed by DISABLE_REGISTRATION.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("closing still works while forced closed", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "true");

    expect(await setRegistrationEnabled(false)).toEqual({ success: true });
  });

  it("the role grants no other access", async () => {
    await getAdministrationSettings();
    await setRegistrationEnabled(true);

    // The db mock has no other delegates, so any other read would have failed
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
