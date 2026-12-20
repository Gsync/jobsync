import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Settings from "@/app/dashboard/settings/page";
import { getAdministrationSettings, setRegistrationEnabled } from "@/actions/instanceSettings.actions";
import { toastError } from "@/lib/toast";

const { mockReplace, search } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  search: { value: "" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(search.value),
}));

vi.mock("@/components/settings/AiSettings", () => ({ default: () => <p>ai-provider section</p> }));
vi.mock("@/components/settings/ApiKeySettings", () => ({ default: () => <p>api-keys section</p> }));
vi.mock("@/components/settings/DisplaySettings", () => ({ default: () => <p>appearance section</p> }));
vi.mock("@/components/settings/McpAccessSettings", () => ({ default: () => <p>mcp-access section</p> }));
vi.mock("@/components/settings/DataSettings", () => ({ default: () => <p>data section</p> }));
vi.mock("@/components/settings/SecuritySettings", () => ({ default: () => <p>security section</p> }));
vi.mock("@/actions/instanceSettings.actions", () => ({
  getAdministrationSettings: vi.fn(),
  setRegistrationEnabled: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

beforeEach(() => {
  search.value = "";
  vi.mocked(getAdministrationSettings).mockResolvedValue({ success: false, message: "Not authorized" });
});

describe("Settings page", () => {
  it("opens on AI Provider without a tab", () => {
    render(<Settings />);
    expect(screen.getByText("ai-provider section")).toBeInTheDocument();
  });

  it("opens the section named by ?tab=", () => {
    search.value = "tab=api-keys";
    render(<Settings />);
    expect(screen.getByText("api-keys section")).toBeInTheDocument();
    expect(screen.queryByText("ai-provider section")).not.toBeInTheDocument();
  });

  it("falls back to AI Provider for an unknown tab", () => {
    search.value = "tab=nope";
    render(<Settings />);
    expect(screen.getByText("ai-provider section")).toBeInTheDocument();
  });

  it("writes the chosen section to the URL", async () => {
    render(<Settings />);
    await userEvent.click(screen.getByRole("button", { name: /Data/ }));
    expect(mockReplace).toHaveBeenCalledWith("?tab=data", { scroll: false });
  });

  it("hides Administration from a non-admin, even by ?tab=", async () => {
    search.value = "tab=administration";
    render(<Settings />);
    await screen.findByRole("button", { name: /Data/ });
    expect(screen.queryByRole("button", { name: /Administration/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("shows Administration to an admin", async () => {
    vi.mocked(getAdministrationSettings).mockResolvedValue({ success: true, data: { open: false, forcedClosed: false } });
    search.value = "tab=administration";
    render(<Settings />);
    expect(await screen.findByRole("switch")).not.toBeChecked();
    expect(screen.getByRole("button", { name: /Administration/ })).toBeInTheDocument();
  });

  it("keeps registration open when returning to Administration after saving", async () => {
    vi.mocked(getAdministrationSettings).mockResolvedValue({ success: true, data: { open: false, forcedClosed: false } });
    vi.mocked(setRegistrationEnabled).mockResolvedValueOnce({ success: true });
    search.value = "tab=administration";
    const { rerender } = render(<Settings />);
    await userEvent.click(await screen.findByRole("switch"));
    await userEvent.click(screen.getByRole("button", { name: "Open registration" }));
    expect(screen.getByRole("switch")).toBeChecked();

    search.value = "tab=security";
    rerender(<Settings />);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    search.value = "tab=administration";
    rerender(<Settings />);
    expect(screen.getByRole("switch")).toBeChecked();
    expect(getAdministrationSettings).toHaveBeenCalledTimes(1);
  });

  it("allows retrying when the registration request rejects", async () => {
    vi.mocked(getAdministrationSettings).mockResolvedValue({ success: true, data: { open: true, forcedClosed: false } });
    vi.mocked(setRegistrationEnabled).mockRejectedValueOnce(new Error("offline"));
    search.value = "tab=administration";
    render(<Settings />);
    const toggle = await screen.findByRole("switch");
    await userEvent.click(toggle);
    expect(toggle).toBeEnabled();
    expect(toggle).toBeChecked();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/registration/i));
  });

  it("shows Security to a non-admin by ?tab=security", () => {
    search.value = "tab=security";
    render(<Settings />);
    expect(screen.getByText("security section")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Security/ })).toBeInTheDocument();
  });
});
