import { auth } from "@/auth";
import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    toString: (): string => "authjs.session-token=refreshed",
  })),
  headers: vi.fn(
    async () =>
      new Headers({
        cookie: "authjs.session-token=stale",
        host: "jobs.example.com",
        "x-forwarded-proto": "http",
      }),
  ),
}));
vi.mock("@/lib/db", () => ({
  default: { user: { findUnique: vi.fn() } },
}));

describe("getCurrentUser", () => {
  it("returns the session user without querying Prisma", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", name: "Ada", email: "ada@example.com" },
    } as never);

    expect(await getCurrentUser()).toEqual({
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("returns null without a session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    expect(await getCurrentUser()).toBeNull();
  });

  // After an action sets a cookie, Next re-renders with the old Cookie
  // header in headers(); only cookies() carries the refreshed session
  it("reads the session from cookies(), not the request header", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    await getCurrentUser();

    const [request] = vi.mocked(auth).mock.calls[0] as unknown as [
      { headers: Headers },
    ];
    expect(request.headers.get("cookie")).toBe(
      "authjs.session-token=refreshed",
    );
  });

  // Without AUTH_URL, Auth.js derives the URL and cookie name from these
  it("keeps the request's host and protocol headers", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);

    await getCurrentUser();

    const [request] = vi.mocked(auth).mock.calls[0] as unknown as [
      { headers: Headers },
    ];
    expect(request.headers.get("host")).toBe("jobs.example.com");
    expect(request.headers.get("x-forwarded-proto")).toBe("http");
  });
});
