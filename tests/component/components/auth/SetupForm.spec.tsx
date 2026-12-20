import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Setup from "@/app/(auth)/setup/page";
import { completeSetup } from "@/actions/setup.actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/actions/setup.actions", () => ({ completeSetup: vi.fn() }));
vi.mock("@/actions/auth.actions", () => ({ authenticate: vi.fn() }));
vi.mock("@/lib/db", () => ({
  default: { instanceSettings: { findUnique: async () => ({ setupCompletedAt: null, registrationEnabled: false }) } },
}));
vi.mock("@/lib/telemetry", () => ({ log: { error: vi.fn() } }));

afterEach(() => {
  vi.unstubAllEnvs();
});

function submitAccount() {
  for (const [label, value] of [
    ["Full Name", "Owner Person"],
    ["Email", "owner@example.com"],
    ["Password", "correct horse battery"],
    ["Confirm password", "correct horse battery"],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Create administrator" }));
}

it("lets the owner submit the default form without a secret or server command", async () => {
  vi.stubEnv("REQUIRE_SETUP_SECRET", undefined);
  vi.mocked(completeSetup).mockResolvedValue({ success: true });
  render(await Setup());
  expect(screen.queryByText(/docker exec/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Setup secret")).not.toBeInTheDocument();
  submitAccount();
  await waitFor(() => expect(completeSetup).toHaveBeenCalledTimes(1));
});

it("shows the command and requires the secret in protected mode", async () => {
  vi.stubEnv("REQUIRE_SETUP_SECRET", "true");
  render(await Setup());
  expect(screen.getByText(/docker exec/)).toBeVisible();
  expect(screen.getByLabelText("Setup secret")).toBeVisible();
  submitAccount();
  expect(await screen.findByText("Enter the setup secret.")).toBeVisible();
  expect(completeSetup).not.toHaveBeenCalled();
});
