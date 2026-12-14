import AddExperience from "@/components/profile/AddExperience";
import { addExperience, updateExperience } from "@/actions/profile.actions";
import { getAllCompanies } from "@/actions/company.actions";
import { getAllJobTitles } from "@/actions/jobtitle.actions";
import { getAllJobLocations } from "@/actions/jobLocation.actions";
import { screen, render, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResumeSection } from "@/models/profile.model";
import { toastSuccess, toastError } from "@/lib/toast";

vi.mock("@/actions/profile.actions", () => ({
  addExperience: vi.fn(),
  updateExperience: vi.fn(),
}));

vi.mock("@/actions/company.actions", () => ({
  getAllCompanies: vi.fn(),
}));

vi.mock("@/actions/jobtitle.actions", () => ({
  getAllJobTitles: vi.fn(),
}));

vi.mock("@/actions/jobLocation.actions", () => ({
  getAllJobLocations: vi.fn(),
}));

// Mock TiptapEditor component
vi.mock("@/components/TiptapEditor", () => ({
  default: function TiptapEditor({ field }: any) {
    return (
      <textarea
        data-testid="tiptap-editor"
        value={field.value || ""}
        onChange={(e) => field.onChange(e.target.value)}
        placeholder="Enter job description"
      />
    );
  },
}));

// Mock Combobox component
vi.mock("@/components/ComboBox", () => ({
  Combobox: ({ field, options }: any) => {
    return (
      <select
        data-testid={`combobox-${field.name}`}
        value={field.value || ""}
        onChange={(e) => field.onChange(e.target.value)}
      >
        <option value="">Select...</option>
        {options?.map((option: any) => (
          <option key={option.id} value={option.id}>
            {option.label || option.value}
          </option>
        ))}
      </select>
    );
  },
}));

// Mock DatePicker component
vi.mock("@/components/DatePicker", () => ({
  DatePicker: ({ field, isEnabled }: any) => {
    return (
      <input
        data-testid={`datepicker-${field.name}`}
        type="date"
        value={
          field.value ? new Date(field.value).toISOString().split("T")[0] : ""
        }
        onChange={(e) =>
          field.onChange(e.target.value ? new Date(e.target.value) : undefined)
        }
        disabled={!isEnabled}
      />
    );
  },
}));

// Mock toast
vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

describe("AddExperience Component", () => {
  const mockSetDialogOpen = vi.fn();
  const mockResumeId = "resume-123";
  const mockSectionId = "section-123";
  const user = userEvent.setup();

  const mockCompanies = [
    { id: "company-1", label: "Tech Corp", value: "tech-corp" },
    { id: "company-2", label: "Startup Inc", value: "startup-inc" },
  ];

  const mockJobTitles = [
    { id: "title-1", label: "Software Engineer", value: "software-engineer" },
    { id: "title-2", label: "Senior Developer", value: "senior-developer" },
  ];

  const mockLocations = [
    { id: "location-1", label: "New York, NY", value: "new-york-ny" },
    { id: "location-2", label: "San Francisco, CA", value: "san-francisco-ca" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (getAllCompanies as any).mockResolvedValue(mockCompanies);
    (getAllJobTitles as any).mockResolvedValue(mockJobTitles);
    (getAllJobLocations as any).mockResolvedValue(mockLocations);
  });


  it.each(["add", "edit"])("shows the date-order error under the ending picker and saves after correction (%s)", async (mode) => {
    vi.mocked(addExperience).mockReset();
    vi.mocked(updateExperience).mockReset();
    const saveAction = mode === "add" ? addExperience : updateExperience;
    const otherAction = mode === "add" ? updateExperience : addExperience;
    vi.mocked(saveAction).mockResolvedValue({ success: true });
    const section: ResumeSection = {
      id: mockSectionId,
      resumeId: mockResumeId,
      sectionTitle: "Experience",
      sectionType: "experience" as any,
      workExperiences: [{
        id: "exp-1",
        Company: mockCompanies[0] as any,
        jobTitle: mockJobTitles[0] as any,
        location: mockLocations[0] as any,
        startDate: new Date(2020, 0, 1),
        endDate: new Date(2022, 11, 31),
        description: "Developed application features",
      }],
    };

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mode === "edit" ? section : undefined}
      />
    );
    await waitFor(() => {
      expect(within(screen.getByTestId("combobox-location")).getAllByRole("option")).toHaveLength(3);
    });
    if (mode === "add") {
      await user.selectOptions(screen.getByTestId("combobox-title"), "title-1");
      await user.selectOptions(screen.getByTestId("combobox-company"), "company-1");
      await user.selectOptions(screen.getByTestId("combobox-location"), "location-1");
      await user.type(screen.getByTestId("tiptap-editor"), "Developed application features");
    }
    fireEvent.change(screen.getByTestId("datepicker-startDate"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByTestId("datepicker-endDate"), { target: { value: "2014-11-12" } });
    await user.click(screen.getByRole("button", { name: /save/i }));

    const item = screen.getByText("End Date").closest("div")!;
    const message = "End date must be on or after the start date";
    expect(await within(item).findByText(message)).toBeInTheDocument();
    expect(addExperience).not.toHaveBeenCalled();
    expect(updateExperience).not.toHaveBeenCalled();
    expect(mockSetDialogOpen).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toastSuccess).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("datepicker-endDate"), { target: { value: "2026-11-02" } });
    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(mockSetDialogOpen).toHaveBeenCalledWith(false));
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(saveAction).toHaveBeenCalledTimes(1);
    expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({
      endDate: new Date("2026-11-02"),
    }));
    expect(otherAction).not.toHaveBeenCalled();
  });

  it("should render Add Experience dialog with correct title", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Add Experience")).toBeInTheDocument();
    });
  });

  it("should render Edit Experience dialog when experienceToEdit is provided", async () => {
    const mockExperienceToEdit: ResumeSection = {
      id: "section-1",
      resumeId: mockResumeId,
      sectionTitle: "Work Experience",
      sectionType: "experience" as any,
      workExperiences: [
        {
          id: "exp-1",
          Company: mockCompanies[0] as any,
          jobTitle: mockJobTitles[0] as any,
          location: mockLocations[0] as any,
          startDate: new Date("2020-01-01"),
          endDate: new Date("2022-12-31"),
          currentJob: false,
          description: "Worked on various projects",
        },
      ],
    };

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mockExperienceToEdit}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Experience")).toBeInTheDocument();
    });
  });

  it("should render section title field when sectionId is not provided", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={undefined}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/section title/i)).toBeInTheDocument();
    });
  });

  it("should not render section title field when sectionId is provided", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.queryByLabelText(/section title/i)).not.toBeInTheDocument();
    });
  });

  it("should render all form fields correctly", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/job title/i)).toBeInTheDocument();
      expect(screen.getByTestId("combobox-title")).toBeInTheDocument();
      expect(screen.getByText(/company/i)).toBeInTheDocument();
      expect(screen.getByTestId("combobox-company")).toBeInTheDocument();
      expect(screen.getByText(/job location/i)).toBeInTheDocument();
      expect(screen.getByTestId("combobox-location")).toBeInTheDocument();
      expect(screen.getByText(/start date/i)).toBeInTheDocument();
      expect(screen.getByTestId("datepicker-startDate")).toBeInTheDocument();
      expect(screen.getByText(/end date/i)).toBeInTheDocument();
      expect(screen.getByTestId("datepicker-endDate")).toBeInTheDocument();
      expect(screen.getByText(/job description/i)).toBeInTheDocument();
      expect(screen.getByTestId("tiptap-editor")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /cancel/i })
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /save/i })).toBeInTheDocument();
    });
  });

  it("should populate form fields when editing an experience", async () => {
    const mockExperienceToEdit: ResumeSection = {
      id: "section-1",
      resumeId: mockResumeId,
      sectionTitle: "Work Experience",
      sectionType: "experience" as any,
      workExperiences: [
        {
          id: "exp-1",
          Company: mockCompanies[0] as any,
          jobTitle: mockJobTitles[0] as any,
          location: mockLocations[0] as any,
          startDate: new Date("2020-01-01"),
          endDate: new Date("2022-12-31"),
          currentJob: false,
          description: "Worked on various projects",
        },
      ],
    };

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mockExperienceToEdit}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId(
        "combobox-title"
      ) as HTMLSelectElement;
      const companySelect = screen.getByTestId(
        "combobox-company"
      ) as HTMLSelectElement;
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;

      expect(jobTitleSelect.value).toBe("title-1");
      expect(companySelect.value).toBe("company-1");
      expect(locationSelect.value).toBe("location-1");
    });
  });

  const editSection: ResumeSection = {
    id: "section-1",
    resumeId: mockResumeId,
    sectionTitle: "Work Experience",
    sectionType: "experience" as any,
    workExperiences: [
      {
        id: "exp-1",
        Company: mockCompanies[0] as any,
        jobTitle: mockJobTitles[0] as any,
        location: mockLocations[0] as any,
        startDate: new Date("2020-01-01"),
        endDate: new Date("2022-12-31"),
        currentJob: false,
        description: "Worked on various projects",
      },
    ],
  };

  it("opens Add blank after an edit of the same mounted dialog", async () => {
    const props = {
      resumeId: mockResumeId,
      sectionId: mockSectionId,
      setDialogOpen: mockSetDialogOpen,
    };

    const { rerender } = render(
      <AddExperience
        {...props}
        dialogOpen={true}
        experienceToEdit={editSection}
      />
    );
    await waitFor(() => {
      expect(
        (screen.getByTestId("combobox-title") as HTMLSelectElement).value
      ).toBe("title-1");
    });

    rerender(<AddExperience {...props} dialogOpen={false} />);
    rerender(<AddExperience {...props} dialogOpen={true} />);

    await waitFor(() => {
      expect(screen.getByText("Add Experience")).toBeInTheDocument();
    });
    expect(
      (screen.getByTestId("combobox-title") as HTMLSelectElement).value
    ).toBe("");
    expect(
      (screen.getByTestId("combobox-company") as HTMLSelectElement).value
    ).toBe("");
    expect(
      (screen.getByTestId("combobox-location") as HTMLSelectElement).value
    ).toBe("");
    expect(
      (screen.getByTestId("tiptap-editor") as HTMLTextAreaElement).value
    ).toBe("");
  });

  it("keeps Save disabled when Edit opens until a field changes", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={editSection}
      />
    );
    await waitFor(() => {
      expect(
        (screen.getByTestId("combobox-title") as HTMLSelectElement).value
      ).toBe("title-1");
    });
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();

    await user.type(screen.getByTestId("tiptap-editor"), "!");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
    });
  });

  it("should close dialog when Cancel button is clicked", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /cancel/i })
      ).toBeInTheDocument();
    });

    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    await user.click(cancelButton);

    expect(mockSetDialogOpen).toHaveBeenCalledWith(false);
  });

  it("should disable Save button when form is not dirty", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).toBeDisabled();
    });
  });

  it("should disable end date when current job is checked", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("switch")).toBeInTheDocument();
    });

    const currentJobSwitch = screen.getByRole("switch");
    const endDateInput = screen.getByTestId(
      "datepicker-endDate"
    ) as HTMLInputElement;

    expect(endDateInput).not.toBeDisabled();

    await user.click(currentJobSwitch);

    await waitFor(() => {
      expect(endDateInput).toBeDisabled();
    });
  });

  it("should toggle current job label text", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/job ended/i)).toBeInTheDocument();
    });

    const currentJobSwitch = screen.getByRole("switch");
    await user.click(currentJobSwitch);

    await waitFor(() => {
      expect(screen.getByText(/current job/i)).toBeInTheDocument();
    });
  });

  it("should call addExperience when submitting a new experience", async () => {
    (addExperience as any).mockResolvedValue({
      success: true,
      message: "Experience added successfully",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    // Wait for options to be loaded and rendered in the select elements
    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId(
        "combobox-title"
      ) as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId(
      "combobox-title"
    ) as HTMLSelectElement;
    const companySelect = screen.getByTestId(
      "combobox-company"
    ) as HTMLSelectElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;
    const jobDescriptionEditor = screen.getByTestId(
      "tiptap-editor"
    ) as HTMLTextAreaElement;

    await user.selectOptions(jobTitleSelect, "title-1");
    await user.selectOptions(companySelect, "company-1");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(startDateInput, "2023-01-01");
    await user.type(jobDescriptionEditor, "Developed amazing features");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(addExperience).toHaveBeenCalledTimes(1);
      expect(addExperience).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "title-1",
          company: "company-1",
          location: "location-1",
          jobDescription: "Developed amazing features",
        })
      );
    });
  });

  it("should call updateExperience when editing an existing experience", async () => {
    const mockExperienceToEdit: ResumeSection = {
      id: "section-1",
      resumeId: mockResumeId,
      sectionTitle: "Work Experience",
      sectionType: "experience" as any,
      workExperiences: [
        {
          id: "exp-1",
          Company: mockCompanies[0] as any,
          jobTitle: mockJobTitles[0] as any,
          location: mockLocations[0] as any,
          startDate: new Date("2020-01-01"),
          endDate: new Date("2022-12-31"),
          currentJob: false,
          description: "Worked on various projects",
        },
      ],
    };

    (updateExperience as any).mockResolvedValue({
      success: true,
      message: "Experience updated successfully",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mockExperienceToEdit}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId(
        "combobox-title"
      ) as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId(
      "combobox-title"
    ) as HTMLSelectElement;
    await user.selectOptions(jobTitleSelect, "title-2");

    // Wait for form to be dirty and valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(updateExperience).toHaveBeenCalledTimes(1);
      expect(updateExperience).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "exp-1",
          title: "title-2",
        })
      );
    });
  });

  it("should clear the end date when an ended job is switched to current", async () => {
    const mockExperienceToEdit: ResumeSection = {
      id: "section-1",
      resumeId: mockResumeId,
      sectionTitle: "Work Experience",
      sectionType: "experience" as any,
      workExperiences: [
        {
          id: "exp-1",
          Company: mockCompanies[0] as any,
          jobTitle: mockJobTitles[0] as any,
          location: mockLocations[0] as any,
          startDate: new Date("2020-01-01"),
          endDate: new Date("2022-12-31"),
          currentJob: false,
          description: "Worked on various projects",
        },
      ],
    };

    (updateExperience as any).mockResolvedValue({
      success: true,
      message: "Experience updated successfully",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mockExperienceToEdit}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/job ended/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("switch"));

    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    await user.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(updateExperience).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "exp-1",
          currentJob: true,
          endDate: null,
        })
      );
    });
  });

  it("should close dialog and show success toast on successful submission", async () => {
    (addExperience as any).mockResolvedValue({
      success: true,
      message: "Experience added successfully",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId("combobox-title") as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId(
      "combobox-title"
    ) as HTMLSelectElement;
    const companySelect = screen.getByTestId(
      "combobox-company"
    ) as HTMLSelectElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;
    const jobDescriptionEditor = screen.getByTestId(
      "tiptap-editor"
    ) as HTMLTextAreaElement;

    await user.selectOptions(jobTitleSelect, "title-1");
    await user.selectOptions(companySelect, "company-1");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(startDateInput, "2023-01-01");
    await user.type(jobDescriptionEditor, "Developed amazing features");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(mockSetDialogOpen).toHaveBeenCalledWith(false);
      expect(toastSuccess).toHaveBeenCalledWith(
        "Experience has been added successfully"
      );
    });
  });

  it("should show error toast on failed submission", async () => {


    (addExperience as any).mockResolvedValue({
      success: false,
      message: "Failed to add experience",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId("combobox-title") as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId(
      "combobox-title"
    ) as HTMLSelectElement;
    const companySelect = screen.getByTestId(
      "combobox-company"
    ) as HTMLSelectElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;
    const jobDescriptionEditor = screen.getByTestId(
      "tiptap-editor"
    ) as HTMLTextAreaElement;

    await user.selectOptions(jobTitleSelect, "title-1");
    await user.selectOptions(companySelect, "company-1");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(startDateInput, "2023-01-01");
    await user.type(jobDescriptionEditor, "Developed amazing features");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith("Failed to add experience");
      expect(mockSetDialogOpen).not.toHaveBeenCalledWith(false);
    });
  });

  it("should show updated success message when editing", async () => {


    const mockExperienceToEdit: ResumeSection = {
      id: "section-1",
      resumeId: mockResumeId,
      sectionTitle: "Work Experience",
      sectionType: "experience" as any,
      workExperiences: [
        {
          id: "exp-1",
          Company: mockCompanies[0] as any,
          jobTitle: mockJobTitles[0] as any,
          location: mockLocations[0] as any,
          startDate: new Date("2020-01-01"),
          endDate: new Date("2022-12-31"),
          currentJob: false,
          description: "Worked on various projects",
        },
      ],
    };

    (updateExperience as any).mockResolvedValue({
      success: true,
      message: "Experience updated successfully",
    });

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        experienceToEdit={mockExperienceToEdit}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId(
        "combobox-title"
      ) as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId(
      "combobox-title"
    ) as HTMLSelectElement;
    await user.selectOptions(jobTitleSelect, "title-2");

    // Wait for form to be dirty and valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith(
        "Experience has been updated successfully"
      );
    });
  });

  it("should not render dialog when dialogOpen is false", () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={false}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    expect(screen.queryByText("Add Experience")).not.toBeInTheDocument();
  });

  it("should load companies, job titles, and locations on mount", async () => {
    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(getAllCompanies).toHaveBeenCalledTimes(1);
      expect(getAllJobTitles).toHaveBeenCalledTimes(1);
      expect(getAllJobLocations).toHaveBeenCalledTimes(1);
    });
  });

  it("should display loading indicator when form is submitting", async () => {
    (addExperience as any).mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ success: true }), 100);
        })
    );

    render(
      <AddExperience
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      const jobTitleSelect = screen.getByTestId(
        "combobox-title"
      ) as HTMLSelectElement;
      expect(jobTitleSelect.options.length).toBeGreaterThan(1);
    });

    const jobTitleSelect = screen.getByTestId("combobox-title");
    const companySelect = screen.getByTestId("combobox-company");
    const locationSelect = screen.getByTestId("combobox-location");
    const startDateInput = screen.getByTestId("datepicker-startDate");
    const jobDescriptionEditor = screen.getByTestId("tiptap-editor");

    await user.selectOptions(jobTitleSelect, "title-1");
    await user.selectOptions(companySelect, "company-1");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(startDateInput, "2023-01-01");
    await user.type(jobDescriptionEditor, "Developed amazing features");

    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      const saveBtn = screen.getByRole("button", { name: /save/i });
      expect(saveBtn.querySelector(".spinner")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(addExperience).toHaveBeenCalledTimes(1);
    });
  });
});
