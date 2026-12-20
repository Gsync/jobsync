import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { CONTACT_ROLES, JOB_SOURCES, JOB_STAGES, JOB_STATUSES } from "@/lib/constants";

function makeTx() {
  return {
    user: { create: vi.fn().mockResolvedValue({ id: "u1" }) },
    jobSource: { createMany: vi.fn() },
    contactRole: { createMany: vi.fn() },
    jobStatus: {
      upsert: vi.fn(),
      findMany: vi
        .fn()
        .mockResolvedValue(JOB_STATUSES.map((s) => ({ id: `id-${s.value}`, value: s.value }))),
    },
    jobStageType: { createMany: vi.fn() },
  };
}

const input = { name: "Ann", email: "a@x.com", passwordHash: "h" };

describe("createUserWithDefaults", () => {
  it("seeds every default for the new user", async () => {
    const tx = makeTx();
    const result = await createUserWithDefaults(tx as never, input);

    expect(result).toEqual({ id: "u1" });
    const sources = tx.jobSource.createMany.mock.calls[0][0].data;
    expect(sources).toHaveLength(JOB_SOURCES.length);
    expect(sources.every((r: { createdBy: string }) => r.createdBy === "u1")).toBe(true);
    const roles = tx.contactRole.createMany.mock.calls[0][0].data;
    expect(roles).toHaveLength(CONTACT_ROLES.length);
    expect(roles.every((r: { createdBy: string }) => r.createdBy === "u1")).toBe(true);
    const stages = tx.jobStageType.createMany.mock.calls[0][0].data;
    expect(stages).toHaveLength(JOB_STAGES.length);
    expect(stages.every((r: { createdBy: string }) => r.createdBy === "u1")).toBe(true);
  });

  it("creates a non-admin by default and an admin on request", async () => {
    const tx = makeTx();
    await createUserWithDefaults(tx as never, input);
    expect(tx.user.create.mock.calls[0][0].data.isAdmin).toBe(false);

    const tx2 = makeTx();
    await createUserWithDefaults(tx2 as never, { ...input, isAdmin: true });
    expect(tx2.user.create.mock.calls[0][0].data.isAdmin).toBe(true);
  });
});
