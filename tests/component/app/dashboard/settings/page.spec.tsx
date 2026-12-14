import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Settings from "@/app/dashboard/settings/page";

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

beforeEach(() => {
  search.value = "";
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
});
