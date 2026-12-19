import { fireEvent, render, screen } from "@testing-library/react";
import { recoverAccount } from "@/actions/auth.actions";
import RecoverForm from "@/components/auth/RecoverForm";

vi.mock("@/actions/auth.actions", () => ({ recoverAccount: vi.fn() }));

const values = {
  email: "owner@example.com",
  recoveryKey: "7K2M-9QXR-4TBN-H8WD",
  newPassword: "another correct passphrase",
  confirmPassword: "another correct passphrase",
};

function submit() {
  render(<RecoverForm />);
  for (const [label, value] of [
    ["Email", values.email],
    ["Recovery key", values.recoveryKey],
    ["New password", values.newPassword],
    ["Confirm new password", values.confirmPassword],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
}

it("shows the reset consequences and sign-in link, and removes the key", async () => {
  vi.mocked(recoverAccount).mockResolvedValue({ success: true });
  submit();
  expect(await screen.findByText(/your access tokens were deleted/i)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin");
  expect(recoverAccount).toHaveBeenCalledWith(values);
  expect(screen.queryByLabelText("Recovery key")).not.toBeInTheDocument();
  expect(screen.queryByText(/(?:[0-9A-Z]{4}-){3}[0-9A-Z]{4}/i)).not.toBeInTheDocument();
});

it("keeps the form available to retry a rejected key", async () => {
  vi.mocked(recoverAccount).mockResolvedValue({
    success: false, message: "Email or recovery key is incorrect.",
  });
  submit();
  expect(await screen.findByText("Email or recovery key is incorrect.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Reset password" })).toBeEnabled();
});

it("offers a retry when the server cannot complete the request", async () => {
  vi.mocked(recoverAccount).mockRejectedValue(new Error("database unavailable"));
  submit();
  expect(await screen.findByText("Could not confirm the reset. Try again.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Reset password" })).toBeEnabled();
});
