import { unstable_update } from "@/auth";
import { refreshSession } from "@/lib/auth/refreshSession";
import { verifySessionVersion } from "@/lib/auth/sessionVersion";

vi.mock("@/auth", () => ({ unstable_update: vi.fn() }));

describe("refreshSession", () => {
  beforeAll(() => {
    vi.stubEnv("AUTH_SECRET", "test-secret");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("sends the new version with a proof the jwt callback accepts", async () => {
    vi.mocked(unstable_update).mockResolvedValue({ user: { id: "u1" } } as never);

    await refreshSession("u1", 4);

    const [arg] = vi.mocked(unstable_update).mock.calls[0];
    const claim = (arg as { sessionVersionProof: { version: number; proof: string } })
      .sessionVersionProof;
    expect(claim.version).toBe(4);
    expect(verifySessionVersion("u1", 4, claim.proof)).toBe(true);
  });

  it("returns true when a session comes back", async () => {
    vi.mocked(unstable_update).mockResolvedValue({ user: { id: "u1" } } as never);

    expect(await refreshSession("u1", 4)).toBe(true);
  });

  it("returns false when the session was cleared", async () => {
    vi.mocked(unstable_update).mockResolvedValue(null as never);

    expect(await refreshSession("u1", 4)).toBe(false);
  });
});
