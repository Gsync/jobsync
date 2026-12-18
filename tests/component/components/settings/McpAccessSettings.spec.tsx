import { fireEvent, render, screen } from "@testing-library/react";
import McpAccessSettings from "@/components/settings/McpAccessSettings";
import { APP_CONSTANTS } from "@/lib/constants";

const TOKEN = "jsync_test";

const createMcpToken = vi.fn();

vi.mock("@/actions/mcpToken.actions", () => ({
  listMcpTokens: vi.fn(async () => []),
  createMcpToken: (input: unknown) => createMcpToken(input),
  revokeMcpToken: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

// Vitest's jsdom environment exposes its JSDOM instance as a global
const dom = (globalThis as unknown as {
  jsdom: { reconfigure(options: { url: string }): void };
}).jsdom;
const DEFAULT_URL = "http://localhost:3737/";

async function generateAndReadDesktopSnippet() {
  render(<McpAccessSettings />);
  fireEvent.click(await screen.findByRole("button", { name: /Generate/ }));
  const nameInput = screen.getByPlaceholderText("e.g. Claude Desktop");
  fireEvent.change(nameInput, { target: { value: "Claude Desktop" } });
  fireEvent.keyDown(nameInput, { key: "Enter" });
  const label = await screen.findByText("Claude Desktop (via mcp-remote)");
  return label.parentElement!.querySelector("pre")!.textContent!;
}

describe("McpAccessSettings — Claude Desktop snippet", () => {
  beforeEach(() => {
    createMcpToken.mockResolvedValue({
      success: true,
      token: TOKEN,
      record: { id: "t1", name: "Claude Desktop" },
    });
  });

  afterEach(() => dom.reconfigure({ url: DEFAULT_URL }));

  it("is JSON with the token in env, not args", async () => {
    const config = JSON.parse(await generateAndReadDesktopSnippet());

    expect(config.mcpServers.jobsync).toEqual({
      command: "npx",
      args: [
        "mcp-remote",
        "http://localhost:3737/api/mcp",
        "--header",
        "Authorization:${AUTH_HEADER}",
      ],
      env: { AUTH_HEADER: `Bearer ${TOKEN}` },
    });
  });

  it("adds --allow-http for a plain http LAN URL", async () => {
    dom.reconfigure({ url: "http://192.168.1.20:3737/" });

    const config = JSON.parse(await generateAndReadDesktopSnippet());

    expect(config.mcpServers.jobsync.args).toEqual([
      "mcp-remote",
      "http://192.168.1.20:3737/api/mcp",
      "--header",
      "Authorization:${AUTH_HEADER}",
      "--allow-http",
    ]);
  });
});

describe("McpAccessSettings — token name", () => {
  it("caps the name at the length the server accepts", async () => {
    render(<McpAccessSettings />);
    fireEvent.click(await screen.findByRole("button", { name: /Generate/ }));

    expect(screen.getByPlaceholderText("e.g. Claude Desktop")).toHaveAttribute(
      "maxLength",
      String(APP_CONSTANTS.MCP_TOKEN_NAME_MAX_LENGTH),
    );
  });
});
