import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddJobResult } from "@/components/agent/AgentResultCard/AddJobResult";
import { quizInvokeParts, type AgentAddJobResult } from "@/models/agent.model";

const sendMessage = vi.fn();
let busy = false;
let preflight = { checked: true, ok: true };
vi.mock("@/components/agent/AgentChatProvider", () => ({
  useAgentChat: () => ({ sendMessage, busy, preflight }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  busy = false;
  preflight = { checked: true, ok: true };
});

const quizButton = () => screen.queryByRole("button", { name: "Technical quiz" });
const created: AgentAddJobResult = { created: true, jobId: "job-1", resolutions: [] };
const tracked: AgentAddJobResult = {
  created: false, resolutions: [], duplicateOf: { id: "job-2", title: "Engineer", company: "Acme" },
};

it.each([["a created job", created, "job-1"], ["an already tracked job", tracked, "job-2"]])(
  "quizzes on %s",
  async (_name, output, jobId) => {
    render(<AddJobResult output={output} input={{}} />);
    await userEvent.click(quizButton()!);
    expect(sendMessage).toHaveBeenCalledWith({ parts: quizInvokeParts("Technical quiz", { jobId }) });
  },
);

it.each<[string, AgentAddJobResult]>([
  ["a validation error", { created: false, resolutions: [], validationError: "company is required" }],
  ["a blocked company", { created: false, resolutions: [], companyBlock: { company: "Acme", reason: "x" } }],
])("offers no quiz after %s", (_name, output) => {
  render(<AddJobResult output={output} input={{}} />);
  expect(quizButton()).not.toBeInTheDocument();
});

it.each([
  ["while busy", () => { busy = true; }],
  ["with no AI model", () => { preflight = { checked: true, ok: false }; }],
])("disables the quiz button %s", (_name, arrange) => {
  arrange();
  render(<AddJobResult output={created} input={{}} />);
  expect(quizButton()).toBeDisabled();
});

it("shows the block from structured fields", () => {
  const output: AgentAddJobResult = {
    created: false,
    resolutions: [],
    companyBlock: { company: "Acme", reason: "Rejected 3 times" },
  };
  render(<AddJobResult output={output} input={{}} />);

  expect(screen.getByText("Not added: Acme is on your block list (Rejected 3 times).")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Manage your block list" })).toHaveAttribute(
    "href", "/dashboard/admin?tab=companies&scope=blocked",
  );
  expect(screen.queryByText(/Already tracked/)).not.toBeInTheDocument();
});
