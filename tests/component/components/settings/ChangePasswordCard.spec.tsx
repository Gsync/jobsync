import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChangePasswordCard from "@/components/settings/security/ChangePasswordCard";
import { changePassword } from "@/actions/security.actions";
import { toastSuccess } from "@/lib/toast";

const { mockRefresh } = vi.hoisted(() => ({ mockRefresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("@/actions/security.actions", () => ({
  changePassword: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

const KEY = "ABCD-EFGH-JKMN-PQRS";
const NEW = "a-brand-new-passphrase";

async function submit() {
  await userEvent.type(
    screen.getByLabelText("Current password"),
    "current-password-1",
  );
  await userEvent.type(screen.getByLabelText("New password"), NEW);
  await userEvent.type(screen.getByLabelText("Confirm new password"), NEW);
  await userEvent.click(screen.getByRole("button", { name: "Change password" }));
}

describe("ChangePasswordCard", () => {
  it("pre-checks key generation when no key is set", () => {
    render(<ChangePasswordCard recoveryKeySet={false} onChanged={vi.fn()} />);

    expect(
      screen.getByRole("switch", { name: "Generate a recovery key" }),
    ).toBeChecked();
  });

  it("leaves replacement unchecked when a key exists", () => {
    render(<ChangePasswordCard recoveryKeySet onChanged={vi.fn()} />);

    expect(
      screen.getByRole("switch", { name: "Replace my recovery key" }),
    ).not.toBeChecked();
  });

  // A key saved from the Recovery key card must not be voided by default
  it("turns replacement off when a key is created elsewhere", () => {
    const { rerender } = render(
      <ChangePasswordCard recoveryKeySet={false} onChanged={vi.fn()} />,
    );

    rerender(<ChangePasswordCard recoveryKeySet onChanged={vi.fn()} />);

    expect(
      screen.getByRole("switch", { name: "Replace my recovery key" }),
    ).not.toBeChecked();
  });

  it("shows the key, toasts and refreshes after a refreshed change", async () => {
    vi.mocked(changePassword).mockResolvedValue({
      success: true,
      data: { recoveryKey: KEY, sessionRefreshed: true },
    });
    const onChanged = vi.fn();
    render(<ChangePasswordCard recoveryKeySet={false} onChanged={onChanged} />);

    await submit();

    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: "current-password-1",
      newPassword: NEW,
      confirmPassword: NEW,
      replaceRecoveryKey: true,
    });
    expect(await screen.findByText(KEY)).toBeInTheDocument();
    expect(toastSuccess).toHaveBeenCalledWith(
      "Password changed. Other sessions were signed out.",
    );
    expect(mockRefresh).toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
  });

  it("keeps the key on screen and skips router.refresh when the session was not refreshed", async () => {
    vi.mocked(changePassword).mockResolvedValue({
      success: true,
      data: { recoveryKey: KEY, sessionRefreshed: false },
    });
    render(<ChangePasswordCard recoveryKeySet={false} onChanged={vi.fn()} />);

    await submit();

    expect(await screen.findByText(KEY)).toBeInTheDocument();
    expect(screen.getByText(/Password changed\. Sign in again\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute(
      "href",
      "/signin",
    );
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("shows the server's message when the change fails", async () => {
    vi.mocked(changePassword).mockResolvedValue({
      success: false,
      message: "Current password is incorrect.",
    });
    render(<ChangePasswordCard recoveryKeySet onChanged={vi.fn()} />);

    await submit();

    expect(
      await screen.findByText("Current password is incorrect."),
    ).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

describe("ChangePasswordCard after a new key", () => {
  it("leaves replacement unchecked once the new key exists", async () => {
    vi.mocked(changePassword).mockResolvedValue({
      success: true,
      data: { recoveryKey: KEY, sessionRefreshed: true },
    });
    const { rerender } = render(
      <ChangePasswordCard recoveryKeySet={false} onChanged={vi.fn()} />,
    );

    await submit();
    await screen.findByText(KEY);
    rerender(<ChangePasswordCard recoveryKeySet onChanged={vi.fn()} />);

    expect(
      screen.getByRole("switch", { name: "Replace my recovery key" }),
    ).not.toBeChecked();
  });
});
