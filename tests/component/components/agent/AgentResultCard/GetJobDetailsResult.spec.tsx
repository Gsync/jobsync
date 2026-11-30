import { render, screen } from "@testing-library/react";
import { GetJobDetailsResult } from "@/components/agent/AgentResultCard/GetJobDetailsResult";
import type { AgentJobDetails } from "@/models/agent.model";

const job: AgentJobDetails = {
  status: "ok",
  source: "open_page",
  title: "Senior Backend Engineer",
  company: "Northwind Cloud",
  applicationStatus: "Applied",
  applied: true,
  createdAt: "2026-11-20",
  description: "<<<JOB_POSTING_N1>>>\nPOSTING_BODY apply by 5 Dec\n<<<END_JOB_POSTING_N1>>>",
  chars: 2431,
  truncated: true,
};

it("names the job read from the open page without showing the posting", () => {
  const { container } = render(<GetJobDetailsResult output={job} />);
  expect(container).toHaveTextContent(
    "Read Senior Backend Engineer at Northwind Cloud (the job you're viewing).",
  );
  expect(container).toHaveTextContent("2,431 characters · truncated");
  expect(container).not.toHaveTextContent("POSTING_BODY");
  expect(container).not.toHaveTextContent("JOB_POSTING");
});

it("says when it read the job added in this chat", () => {
  const { container } = render(<GetJobDetailsResult output={{ ...job, source: "added_in_chat" }} />);
  expect(container).toHaveTextContent("(the job you added in this chat)");
});

it("says when no description is saved", () => {
  const { description: _d, chars: _c, truncated: _t, ...rest } = job;
  render(<GetJobDetailsResult output={{ ...rest, descriptionMissing: true }} />);
  expect(screen.getByText(/No job description saved/)).toBeInTheDocument();
});

it("lists both candidate jobs when a selection is needed", () => {
  const { container } = render(
    <GetJobDetailsResult
      output={{
        status: "needs_selection",
        jobs: [
          { source: "open_page", title: "Senior Backend Engineer", company: "Northwind Cloud" },
          { source: "added_in_chat", title: "Staff Engineer", company: "Contoso" },
        ],
      }}
    />,
  );
  expect(container).toHaveTextContent("Senior Backend Engineer at Northwind Cloud (the one you're viewing)");
  expect(container).toHaveTextContent("Staff Engineer at Contoso (the one you added in this chat)");
});

it("tells the user to open the job when there is none to read", () => {
  render(<GetJobDetailsResult output={{ status: "no_job" }} />);
  expect(screen.getByText("No job to read. Open the job's page, then ask again.")).toBeInTheDocument();
});

it("shows the reason when the job could not be read", () => {
  render(<GetJobDetailsResult output={{ status: "unreadable", reason: "Reading the job failed." }} />);
  expect(screen.getByText(/Reading the job failed\./)).toBeInTheDocument();
});
