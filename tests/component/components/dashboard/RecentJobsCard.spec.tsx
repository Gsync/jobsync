import { render, screen } from "@testing-library/react";
import { RecentJobsCard } from "@/components/dashboard/RecentJobsCard";

const job = (id: string, status: string, overrides = {}) => ({
  id,
  appliedDate: new Date("2026-12-10T09:00:00"),
  salaryRange: null,
  matchScore: null,
  JobTitle: { label: `Title ${id}` },
  Company: { id: `c-${id}`, label: `Company ${id}`, logoUrl: null },
  Status: { label: status, value: status.toLowerCase() },
  Location: { label: "Remote" },
  ...overrides,
});

const renderCard = (jobs: ReturnType<typeof job>[]) =>
  render(<RecentJobsCard jobs={jobs} today="2026-12-10" />);

describe("RecentJobsCard", () => {
  it("counts the listed jobs by pipeline status", () => {
    renderCard([job("1", "Applied"), job("2", "Applied"), job("3", "Interview")]);

    expect(screen.getByTestId("recent-jobs-pipeline").textContent).toBe(
      "2Applied1Interview0Offer0Rejected",
    );
  });

  it("shows a ring for a match score, including 0", () => {
    renderCard([
      job("1", "Applied", { matchScore: 86 }),
      job("2", "Applied", { matchScore: 0 }),
    ]);

    expect(screen.getByLabelText("86% match")).toBeInTheDocument();
    expect(screen.getByLabelText("0% match")).toBeInTheDocument();
  });

  it("shows a logo instead of a ring without a score", () => {
    const { container } = renderCard([job("1", "Applied")]);

    expect(screen.queryByLabelText(/match/)).not.toBeInTheDocument();
    expect(
      container.querySelector('img[src="/images/jobsync-logo.svg"]'),
    ).toBeInTheDocument();
  });

  it("links the title and the company separately", () => {
    renderCard([
      job("j1", "Applied", {
        Company: { id: "c1", label: "Fernway", logoUrl: null },
        salaryRange: "$170k",
      }),
    ]);
    const title = screen.getByRole("link", { name: "Title j1" });
    const company = screen.getByRole("link", { name: "Fernway" });

    expect(title).toHaveAttribute("href", "/dashboard/myjobs/j1");
    expect(company).toHaveAttribute("href", "/dashboard/admin/companies/c1");
    expect(title).not.toContainElement(company);
    expect(company).not.toContainElement(title);
    expect(company.parentElement?.textContent).toBe("Fernway · $170k");
    expect(screen.queryByText(/Remote/)).not.toBeInTheDocument();
  });

  it("omits the separator without a salary", () => {
    renderCard([job("1", "Applied")]);

    expect(
      screen.getByRole("link", { name: "Company 1" }).parentElement?.textContent,
    ).toBe("Company 1");
  });

  it("groups by applied day, with undated jobs under No date", () => {
    renderCard([
      job("1", "Applied"),
      job("2", "Applied"),
      job("3", "Applied", { appliedDate: null }),
    ]);

    expect(screen.getByText("Today, Thu Dec 10")).toBeInTheDocument();
    expect(screen.getByText("2 applications")).toBeInTheDocument();
    expect(screen.getByText("No date")).toBeInTheDocument();
  });

  it("says when there are no jobs", () => {
    renderCard([]);

    expect(screen.getByText("No recent jobs")).toBeInTheDocument();
  });
});
