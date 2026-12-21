import { NextRequest } from "next/server";

vi.mock("@/lib/db", () => ({ default: {} }));

// The mocked NextAuth instance, from the same module registry as the import
async function loadNextAuth() {
  const nextAuth = await import("next-auth");
  return nextAuth as unknown as { auth: unknown };
}

describe("demo auth", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("DEMO_PHASE", undefined);
    vi.stubEnv("DEMO_USER_ID", "u1");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the fixed demo user without a login", async () => {
    const { auth } = await import("@/auth");

    expect((await auth())?.user).toEqual({
      id: "u1",
      name: "Demo User",
      email: "demo@example.com",
    });
  });

  it("rejects when the demo user id is missing", async () => {
    vi.stubEnv("DEMO_USER_ID", undefined);
    const { auth } = await import("@/auth");

    await expect(auth()).rejects.toThrow("DEMO_USER_ID is not set");
  });

  it("lets dashboard requests through the proxy", async () => {
    const { proxy } = await import("@/proxy");
    const run = proxy as unknown as (request: NextRequest) => Response;

    const response = run(new NextRequest("http://localhost/dashboard"));

    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("keeps the NextAuth functions with demo mode off", async () => {
    vi.stubEnv("DEMO_MODE", undefined);
    const nextAuth = await loadNextAuth();

    expect((await import("@/auth")).auth).toBe(nextAuth.auth);
    expect((await import("@/proxy")).proxy).toBe(nextAuth.auth);
  });
});
