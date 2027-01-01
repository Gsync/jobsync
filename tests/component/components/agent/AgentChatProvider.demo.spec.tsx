import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/dashboard/myjobs",
}));
vi.mock("@/actions/agentChat.actions", () => ({
  clearChatConversation: vi.fn(async () => ({ success: true })),
  saveChatConversation: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/actions/userSettings.actions", () => ({
  getUserSettings: vi.fn(async () => ({
    success: true,
    data: { settings: { ai: { provider: "deepseek", model: "deepseek-chat" } } },
  })),
}));
vi.mock("@/actions/demo.actions", () => ({
  getDemoAiTargets: vi.fn(async () => ({
    success: true,
    data: { match: { id: "j1", label: "Developer at Acme" }, coverLetter: null, review: null, quiz: null },
  })),
}));
vi.mock("@/actions/job.actions", () => ({ getJobDetails: vi.fn() }));
vi.mock("@/actions/profile.actions", () => ({ getDefaultResumeId: vi.fn(), getResumeById: vi.fn() }));

import { clearChatConversation, saveChatConversation } from "@/actions/agentChat.actions";
import { AgentChatTrigger } from "@/components/AgentChatTrigger";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";
import { AgentChatProvider } from "@/components/agent/AgentChatProvider";
import { DemoProvider } from "@/context/DemoContext";
import { RightRailProvider } from "@/context/RightRailContext";
import { SidebarProvider } from "@/context/SidebarContext";

const PHRASE = "zebra-canary-4471";
const PREPARED = "This demo plays prepared answers only. Try one of these:";

async function openPanel(demoMode: boolean) {
  render(
    <DemoProvider enabled={demoMode}>
      <SidebarProvider initialExpanded>
        <RightRailProvider>
          <AgentChatProvider initialMessages={[]}>
            <AgentChatTrigger />
            <AgentChatPanel />
          </AgentChatProvider>
        </RightRailProvider>
      </SidebarProvider>
    </DemoProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Chat AI" }));
}

const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const type = (text: string) => userEvent.type(screen.getByPlaceholderText(/^Ask or paste/), `${text}{Enter}`);

describe("AgentChatProvider in demo mode", () => {
  const fetchSpy = vi.fn(async () => new Response(null, { status: 500 }));

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", fetchSpy);
  });
  afterEach(() => vi.unstubAllGlobals());

  const expectNothingSent = () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(saveChatConversation).not.toHaveBeenCalled();
    expect(clearChatConversation).not.toHaveBeenCalled();
  };

  it("keeps typed text, a chip and Clear in the browser", async () => {
    await openPanel(true);
    await type(PHRASE);
    expect(await screen.findByText(PHRASE)).toBeInTheDocument();
    expect(await screen.findByText(PREPARED)).toBeInTheDocument();

    // The chips under the reply run the same scripts as the empty state's
    await userEvent.click(await screen.findByRole("button", { name: "Match a job" }));
    const link = await screen.findByRole("link", { name: "Developer at Acme" });
    expect(link).toHaveAttribute("href", "/dashboard/myjobs/j1");

    await click("Clear Session");
    await waitFor(() => expect(screen.queryByText(PHRASE)).not.toBeInTheDocument());
    expectNothingSent();
  });

  it("plays the sample job through to the approval card and saves nothing", async () => {
    await openPanel(true);
    await click("Add a job");
    await userEvent.click(await screen.findByRole("button", { name: "Confirm" }, { timeout: 3000 }));

    expect(await screen.findByText(
      "Could not add the job — changes aren't saved in the demo.", undefined, { timeout: 3000 },
    )).toBeInTheDocument();
    expectNothingSent();
  });

  it("plays the sample question", async () => {
    await openPanel(true);
    await click("Add a question");
    expect(await screen.findByText("Changes aren't saved in the demo.", undefined, { timeout: 3000 }))
      .toBeInTheDocument();
    expectNothingSent();
  });

  it("drops a reply that is still playing when the conversation is cleared", async () => {
    await openPanel(true);
    await type(PHRASE);
    await screen.findByText(/^This demo/);
    await click("Clear Session");
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));

    expect(screen.queryByText(/^This demo plays prepared answers only/)).not.toBeInTheDocument();
    expect(screen.getByText(/^This demo plays prepared answers, using/)).toBeInTheDocument();
  });

  it("still clears the saved conversation outside demo mode", async () => {
    await openPanel(false);
    await click("Add a job");
    expect(saveChatConversation).toHaveBeenCalledTimes(1);
    await click("Clear Session");
    expect(clearChatConversation).toHaveBeenCalledTimes(1);
  });
});
