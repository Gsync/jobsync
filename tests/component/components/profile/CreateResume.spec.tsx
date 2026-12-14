import CreateResume from "@/components/profile/CreateResume";
import { Resume } from "@/models/profile.model";
import { getUserSettings } from "@/actions/userSettings.actions";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import { checkLocalProviderConnection } from "@/utils/ai.utils";

vi.mock("@/utils/ai.utils", () => ({
  checkLocalProviderConnection: vi.fn(async (provider: string) => ({ isConnected: provider === "openai-compatible" })),
}));

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/actions/userSettings.actions", () => ({
  getUserSettings: vi.fn().mockResolvedValue({ success: false }),
}));

describe("CreateResume Component", () => {
  const mockReloadResumes = vi.fn();
  const mockSetResumeDialogOpen = vi.fn();
  const mockSetNewResumeId = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });
  const renderComponent = (resumeToEdit?: Resume) => {
    render(
      <CreateResume
        resumeDialogOpen={true}
        setResumeDialogOpen={mockSetResumeDialogOpen}
        resumeToEdit={resumeToEdit}
        reloadResumes={mockReloadResumes}
        setNewResumeId={mockSetNewResumeId}
      />
    );
  };
  it("should render the dialog when resumeDialogOpen is true", () => {
    renderComponent();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/create resume/i)).toBeInTheDocument();
  });

  it("should display the correct title when editing a resume", () => {
    const mockResumeToEdit = {
      id: "resume-id",
      title: "Test Resume",
      FileId: "file-id",
    } as Resume;

    renderComponent(mockResumeToEdit);

    expect(screen.getByText(/edit resume title/i)).toBeInTheDocument();

    const titleInput = screen.getByTestId("resume-title-input");
    expect(titleInput).toHaveValue("Test Resume");
  });

  it("enables Save in Edit only while the title differs from the saved one", async () => {
    renderComponent({ id: "resume-id", title: "Test Resume" } as Resume);
    const titleInput = screen.getByTestId("resume-title-input");
    const saveButton = () => screen.getByRole("button", { name: /save/i });

    fireEvent.change(titleInput, { target: { value: "Test Resume v2" } });
    await waitFor(() => expect(saveButton()).toBeEnabled());

    fireEvent.change(titleInput, { target: { value: "Test Resume" } });
    await waitFor(() => expect(saveButton()).toBeDisabled());
  });

  it("should display the correct title when creating a new resume", () => {
    renderComponent();

    expect(screen.getByText(/create resume/i)).toBeInTheDocument();

    const titleInput = screen.getByTestId("resume-title-input");
    expect(titleInput).toHaveValue("");
  });

  it("opens Create blank after an edit of the same mounted dialog", async () => {
    const props = {
      setResumeDialogOpen: mockSetResumeDialogOpen,
      reloadResumes: mockReloadResumes,
      setNewResumeId: mockSetNewResumeId,
    };
    const { rerender } = render(
      <CreateResume
        {...props}
        resumeDialogOpen={true}
        resumeToEdit={{ id: "resume-id", title: "Test Resume" } as Resume}
      />
    );
    expect(screen.getByTestId("resume-title-input")).toHaveValue("Test Resume");

    rerender(<CreateResume {...props} resumeDialogOpen={false} resumeToEdit={null} />);
    rerender(<CreateResume {...props} resumeDialogOpen={true} resumeToEdit={null} />);

    await waitFor(() => expect(screen.getByText(/create resume/i)).toBeInTheDocument());
    expect(screen.getByTestId("resume-title-input")).toHaveValue("");
  });

  it("updates the derived title when the uploaded file is replaced", async () => {
    renderComponent();
    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, {
      target: { files: [new File(["%PDF"], "frontend_resume.pdf", { type: "application/pdf" })] },
    });
    await waitFor(() => expect(screen.getByTestId("resume-title-input"))
      .toHaveValue("frontend resume"));

    fireEvent.change(input, {
      target: { files: [new File(["%PDF"], "senior-engineer.pdf", { type: "application/pdf" })] },
    });
    await waitFor(() => expect(screen.getByTestId("resume-title-input"))
      .toHaveValue("senior engineer"));
  });

  it("should call setResumeDialogOpen with false when cancel button is clicked", () => {
    renderComponent();

    const cancelButton = screen.getByRole("button", { name: /cancel/i });

    fireEvent.click(cancelButton);

    expect(mockSetResumeDialogOpen).toHaveBeenCalledWith(false);
  });

  it("should display validation errors when form is invalid", async () => {
    renderComponent();

    const titleInput = screen.getByTestId("resume-title-input");
    fireEvent.change(titleInput, { target: { value: "Temporary Title" } });
    fireEvent.change(titleInput, { target: { value: "" } });

    const saveButton = screen.getByRole("button", { name: /save/i });
    expect(saveButton).toBeDisabled();
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText(/resume title is required/i)).toBeInTheDocument();
    });
  });

  it("enables auto-fill when the selected compatible server is reachable", async () => {
    vi.mocked(getUserSettings).mockResolvedValueOnce({
      success: true,
      data: { settings: { ai: { provider: "openai-compatible", model: "qwen" } } },
    } as any);
    renderComponent();
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(["%PDF"], "cv.pdf", { type: "application/pdf" })] },
    });
    await waitFor(() => expect(screen.getByRole("switch")).toBeEnabled());
    expect(checkLocalProviderConnection).toHaveBeenCalledWith("openai-compatible");
  });

  it("opens the new resume, not the new profile, on a first upload with auto-fill", async () => {
    vi.mocked(getUserSettings).mockResolvedValueOnce({
      success: true,
      data: { settings: { ai: { provider: "openai", model: "gpt" } } },
    } as any);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        json: async () => ({
          success: true,
          data: { id: "profile-1", resumes: [{ id: "resume-1" }] },
        }),
      }),
    );
    renderComponent();

    const file = new File(["%PDF"], "my_cv.pdf", { type: "application/pdf" });
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /save/i })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(mockPush).toHaveBeenCalledWith("/dashboard/profile/resume/resume-1");
    expect(sessionStorage.getItem("import-pending:resume-1")).not.toBeNull();
  });
});
