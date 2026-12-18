import { createMcpToken } from "@/actions/mcpToken.actions";
import prisma from "@/lib/db";

vi.mock("@/lib/db", () => ({
  default: {
    mcpAccessToken: { count: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/actions/shared", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1" })),
}));

const db = vi.mocked(prisma, true);

beforeEach(() => {
  db.mcpAccessToken.count.mockResolvedValue(0);
  db.mcpAccessToken.create.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({
    id: "t1",
    lastUsedAt: null,
    createdAt: new Date(),
    ...data,
  })) as never);
});

describe("createMcpToken expiry", () => {
  // The 30 | 90 | 365 type is compile-time only; a direct action call can
  // send any number.
  it.each([1_000_000, 0, -1, Number.NaN])(
    "refuses an expiry of %s days without creating a token",
    async (expiryDays) => {
      const result = await createMcpToken({
        name: "Claude Desktop",
        expiryDays: expiryDays as 30,
      });

      expect(result).toEqual({ success: false, message: "Invalid expiry." });
      expect(db.mcpAccessToken.create).not.toHaveBeenCalled();
    },
  );

  it.each([30, 90, 365] as const)("creates a token for a %s-day preset", async (expiryDays) => {
    const result = await createMcpToken({ name: "Claude Desktop", expiryDays });

    expect(result.success).toBe(true);
    expect(db.mcpAccessToken.create).toHaveBeenCalledTimes(1);
  });
});

describe("createMcpToken name", () => {
  // The settings page blocks a blank name; a direct action call does not
  it.each([
    ["a blank name", "   ", "Name is required."],
    ["a name over the limit", "x".repeat(101), "Name is too long."],
  ])("refuses %s without creating a token", async (_label, name, message) => {
    const result = await createMcpToken({ name, expiryDays: 30 });

    expect(result).toEqual({ success: false, message });
    expect(db.mcpAccessToken.create).not.toHaveBeenCalled();
  });

  it("creates a token whose name is exactly at the limit", async () => {
    const result = await createMcpToken({ name: "x".repeat(100), expiryDays: 30 });

    expect(result.success).toBe(true);
  });
});
