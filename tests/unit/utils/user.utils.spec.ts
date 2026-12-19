import { auth } from "@/auth";
import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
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
});
