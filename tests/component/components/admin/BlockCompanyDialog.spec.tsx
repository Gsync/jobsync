import { blockCompany, editCompanyBlockReason } from "@/actions/company.actions";
import { BlockCompanyDialog } from "@/components/admin/BlockCompanyDialog";
import { toastError } from "@/lib/toast";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/actions/company.actions", () => ({
  blockCompany: vi.fn(),
  editCompanyBlockReason: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

const target = { id: "c1", label: "Acme" };

function renderDialog(blockReason?: string) {
  const onSaved = vi.fn();
  render(
    <BlockCompanyDialog
      target={{ ...target, blockReason }}
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  );
  return { onSaved, user: userEvent.setup() };
}

describe("BlockCompanyDialog", () => {
  it("keeps Block disabled until the reason has non-space text", async () => {
    const { user } = renderDialog();
    const reason = screen.getByLabelText("Reason");
    const block = screen.getByRole("button", { name: "Block" });

    await user.type(reason, "   ");
    expect(block).toBeDisabled();
    await user.type(reason, "Rejected");
    expect(block).toBeEnabled();
  });

  it("blocks with the typed reason and reports back", async () => {
    vi.mocked(blockCompany).mockResolvedValue({ success: true });
    const { user, onSaved } = renderDialog();

    await user.type(screen.getByLabelText("Reason"), "Rejected");
    await user.click(screen.getByRole("button", { name: "Block" }));

    expect(blockCompany).toHaveBeenCalledWith("c1", "Rejected");
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("edits an existing reason", async () => {
    vi.mocked(editCompanyBlockReason).mockResolvedValue({ success: true });
    const { user } = renderDialog("Old");
    const reason = screen.getByLabelText("Reason");

    expect(screen.getByRole("heading", { name: "Edit block reason" })).toBeInTheDocument();
    expect(reason).toHaveValue("Old");
    await user.clear(reason);
    await user.type(reason, "New");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(editCompanyBlockReason).toHaveBeenCalledWith("c1", "New");
  });

  it("stays open and shows the error on failure", async () => {
    vi.mocked(blockCompany).mockResolvedValue({ success: false, message: "Boom" });
    const { user, onSaved } = renderDialog();

    await user.type(screen.getByLabelText("Reason"), "Rejected");
    await user.click(screen.getByRole("button", { name: "Block" }));

    expect(toastError).toHaveBeenCalledWith("Boom");
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Reason")).toHaveValue("Rejected");
  });
});
