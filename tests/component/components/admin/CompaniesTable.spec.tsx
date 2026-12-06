import { unblockCompany } from "@/actions/company.actions";
import CompaniesTable from "@/components/admin/CompaniesTable";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";

vi.mock("@/actions/company.actions", () => ({
  blockCompany: vi.fn(),
  deleteCompanyById: vi.fn(),
  editCompanyBlockReason: vi.fn(),
  setCompanyWatched: vi.fn(),
  unblockCompany: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

const company = { id: "c1", label: "Acme", value: "acme", createdBy: "u1" };
const blocked = {
  ...company,
  blockedAt: new Date(Date.now() - 10 * 60 * 1000),
  blockReason: "Rejected 3 times",
};

function renderTable(
  companies = [company],
  scope?: ComponentProps<typeof CompaniesTable>["scope"],
) {
  const reloadCompanies = vi.fn();
  render(
    <CompaniesTable
      companies={companies}
      scope={scope}
      editCompany={vi.fn()}
      reloadCompanies={reloadCompanies}
    />,
  );
  return { reloadCompanies };
}

async function openMenu() {
  const user = userEvent.setup({ skipHover: true });
  await user.click(screen.getByRole("button", { name: "Toggle menu" }));
  return user;
}

describe("CompaniesTable", () => {
  it("offers Block and Watch for an unblocked company", async () => {
    renderTable();
    const user = await openMenu();

    expect(screen.getByRole("menuitem", { name: "Watch" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Unblock" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Block" }));
    expect(screen.getByRole("heading", { name: "Block Acme" })).toBeInTheDocument();
  });

  it("offers Edit reason and Unblock, and hides Watch, for a blocked company", async () => {
    renderTable([blocked]);
    expect(screen.getByTitle("Blocked: Rejected 3 times")).toBeInTheDocument();
    const user = await openMenu();

    expect(screen.getByRole("menuitem", { name: "Unblock" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Watch" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Edit reason" }));
    expect(screen.getByLabelText("Reason")).toHaveValue("Rejected 3 times");
  });

  it("shows reason and blocked time in the blocked scope", () => {
    renderTable([blocked], "blocked");

    expect(screen.getByRole("columnheader", { name: "Reason" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Blocked" })).toBeInTheDocument();
    expect(screen.getByText("Rejected 3 times")).toBeInTheDocument();
    expect(screen.getByText(/10 minutes ago/)).toBeInTheDocument();
  });

  it("unblocks from the row menu", async () => {
    vi.mocked(unblockCompany).mockResolvedValue({ success: true });
    const { reloadCompanies } = renderTable([blocked], "blocked");
    const user = await openMenu();
    await user.click(screen.getByRole("menuitem", { name: "Unblock" }));

    expect(unblockCompany).toHaveBeenCalledWith("c1");
    expect(reloadCompanies).toHaveBeenCalledOnce();
  });
});
