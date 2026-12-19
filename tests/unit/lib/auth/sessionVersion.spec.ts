import {
  signSessionVersion,
  verifySessionVersion,
} from "@/lib/auth/sessionVersion";

describe("session version proof", () => {
  beforeAll(() => {
    vi.stubEnv("AUTH_SECRET", "test-secret");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("verifies a proof it signed", () => {
    const proof = signSessionVersion("u1", 3);

    expect(verifySessionVersion("u1", 3, proof)).toBe(true);
  });

  it("rejects a proof for another user", () => {
    expect(verifySessionVersion("u2", 3, signSessionVersion("u1", 3))).toBe(false);
  });

  it("rejects a proof for another version", () => {
    expect(verifySessionVersion("u1", 4, signSessionVersion("u1", 3))).toBe(false);
  });

  it("rejects a non-string proof", () => {
    expect(verifySessionVersion("u1", 3, 42)).toBe(false);
    expect(verifySessionVersion("u1", 3, undefined)).toBe(false);
  });

  it("rejects a truncated proof", () => {
    const proof = signSessionVersion("u1", 3).slice(0, -2);

    expect(verifySessionVersion("u1", 3, proof)).toBe(false);
  });

  it("rejects a proof signed with another secret", () => {
    const proof = signSessionVersion("u1", 3);
    vi.stubEnv("AUTH_SECRET", "rotated-secret");

    expect(verifySessionVersion("u1", 3, proof)).toBe(false);
    vi.stubEnv("AUTH_SECRET", "test-secret");
  });
});
