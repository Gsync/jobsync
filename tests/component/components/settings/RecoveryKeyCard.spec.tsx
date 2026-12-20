import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RecoveryKeyCard from "@/components/settings/security/RecoveryKeyCard";
import { regenerateRecoveryKey } from "@/actions/security.actions";

vi.mock("@/actions/security.actions", () => ({
  regenerateRecoveryKey: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

const KEY = "ABCD-EFGH-JKMN-PQRS";
const KEY_PATTERN = /[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/;

const noKey = { recoveryKeySet: false, recoveryKeyCreatedAt: null };
const withKey = {
  recoveryKeySet: true,
  recoveryKeyCreatedAt: new Date(2026, 11, 1),
};

async function generate(password = "current-password-1") {
  await userEvent.click(screen.getByRole("button", { name: /recovery key/i }));
  await userEvent.type(screen.getByLabelText("Current password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
}

beforeEach(() => {
  vi.mocked(regenerateRecoveryKey).mockResolvedValue({
    success: true,
    data: { recoveryKey: KEY },
  });
});

describe("RecoveryKeyCard", () => {
  it("reminds a user with no key to set one up", () => {
    render(<RecoveryKeyCard status={noKey} onIssued={vi.fn()} />);

    expect(
      screen.getByText(
        "Set up a recovery key so you can reset your password if you forget it.",
      ),
    ).toBeInTheDocument();
  });

  it("never renders a stored key, only its creation date", () => {
    const { container } = render(
      <RecoveryKeyCard status={withKey} onIssued={vi.fn()} />,
    );

    expect(screen.getByText("Created Dec 1, 2026")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(KEY_PATTERN);
  });

  it("warns that regenerating voids the old key", async () => {
    render(<RecoveryKeyCard status={withKey} onIssued={vi.fn()} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Regenerate recovery key" }),
    );

    expect(screen.getByText(/old key stops working/i)).toBeInTheDocument();
  });

  it("shows the returned key once after generation", async () => {
    const onIssued = vi.fn();
    render(<RecoveryKeyCard status={noKey} onIssued={onIssued} />);

    await generate();

    expect(regenerateRecoveryKey).toHaveBeenCalledWith({
      currentPassword: "current-password-1",
    });
    expect(await screen.findByText(KEY)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy/ })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Download .txt" }),
    ).toBeInTheDocument();
    expect(onIssued).toHaveBeenCalled();
  });

  it("allows retrying when the key request rejects", async () => {
    vi.mocked(regenerateRecoveryKey).mockRejectedValueOnce(new Error("offline"));
    const onIssued = vi.fn();
    render(<RecoveryKeyCard status={withKey} onIssued={onIssued} />);

    await generate();

    expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
    expect(screen.getByText(/try again/i)).toBeInTheDocument();
    expect(onIssued).not.toHaveBeenCalled();
  });

  it("shows the error and no key when the password is wrong", async () => {
    vi.mocked(regenerateRecoveryKey).mockResolvedValue({
      success: false,
      message: "Current password is incorrect.",
    });
    render(<RecoveryKeyCard status={noKey} onIssued={vi.fn()} />);

    await generate("wrong");

    expect(
      await screen.findByText("Current password is incorrect."),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(KEY_PATTERN);
  });
});
