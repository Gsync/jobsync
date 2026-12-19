import { redirect } from "next/navigation";
import { getSecurityStatus } from "@/actions/security.actions";
import StartPage from "@/app/dashboard/start/page";

// Like Next, redirect never returns
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@/actions/security.actions", () => ({
  getSecurityStatus: vi.fn(),
}));

const status = vi.mocked(getSecurityStatus);

describe("StartPage", () => {
  it("sends a user without a recovery key to Settings → Security", async () => {
    status.mockResolvedValue({
      success: true,
      data: { recoveryKeySet: false, recoveryKeyCreatedAt: null },
    });

    await expect(StartPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledExactlyOnceWith("/dashboard/settings?tab=security");
  });

  it("sends a user with a recovery key to the dashboard", async () => {
    status.mockResolvedValue({
      success: true,
      data: { recoveryKeySet: true, recoveryKeyCreatedAt: new Date() },
    });

    await expect(StartPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledExactlyOnceWith("/dashboard");
  });

  it("falls back to the dashboard when the status read fails", async () => {
    status.mockResolvedValue({ success: false, message: "boom" });

    await expect(StartPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(redirect).toHaveBeenCalledExactlyOnceWith("/dashboard");
  });
});
