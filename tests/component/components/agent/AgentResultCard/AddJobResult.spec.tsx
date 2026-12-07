import { render, screen } from "@testing-library/react";
import { AddJobResult } from "@/components/agent/AgentResultCard/AddJobResult";
import type { AgentAddJobResult } from "@/models/agent.model";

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
