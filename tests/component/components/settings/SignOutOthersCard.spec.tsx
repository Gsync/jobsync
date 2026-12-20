import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SignOutOthersCard from "@/components/settings/security/SignOutOthersCard";
import { signOutOtherSessions } from "@/actions/security.actions";
import { toastSuccess } from "@/lib/toast";

vi.mock("@/actions/security.actions", () => ({
  signOutOtherSessions: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

async function submit() {
  await userEvent.type(
    screen.getByLabelText("Current password"),
    "current-password-1",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Sign out other sessions" }),
  );
}

describe("SignOutOthersCard", () => {
  it("confirms with the current password and toasts", async () => {
    vi.mocked(signOutOtherSessions).mockResolvedValue({
      success: true,
      data: { sessionRefreshed: true },
    });
    render(<SignOutOthersCard />);

    await submit();

    expect(signOutOtherSessions).toHaveBeenCalledWith({
      currentPassword: "current-password-1",
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      "Other sessions were signed out.",
    );
  });

  it("asks to sign in again when the session was not refreshed", async () => {
    vi.mocked(signOutOtherSessions).mockResolvedValue({
      success: true,
      data: { sessionRefreshed: false },
    });
    render(<SignOutOthersCard />);

    await submit();

    expect(await screen.findByText(/Sign in again\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "href",
      "/signin",
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("allows retrying when the sign-out request rejects", async () => {
    vi.mocked(signOutOtherSessions).mockRejectedValueOnce(new Error("offline"));
    render(<SignOutOthersCard />);

    await submit();

    expect(screen.getByRole("button", { name: "Sign out other sessions" })).toBeEnabled();
    expect(screen.getByText(/try again/i)).toBeInTheDocument();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("shows the server's message on failure", async () => {
    vi.mocked(signOutOtherSessions).mockResolvedValue({
      success: false,
      message: "Try again.",
    });
    render(<SignOutOthersCard />);

    await submit();

    expect(await screen.findByText("Try again.")).toBeInTheDocument();
  });
});
