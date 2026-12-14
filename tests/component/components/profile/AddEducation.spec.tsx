import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResumeSection } from "@/models/profile.model";
import AddEducation from "@/components/profile/AddEducation";
import { addEducation, updateEducation } from "@/actions/profile.actions";
import { getAllJobLocations } from "@/actions/jobLocation.actions";
import { toastSuccess, toastError } from "@/lib/toast";

// Mock the actions
vi.mock("@/actions/profile.actions", () => ({
  addEducation: vi.fn(),
  updateEducation: vi.fn(),
}));

vi.mock("@/actions/jobLocation.actions", () => ({
  getAllJobLocations: vi.fn(),
}));

// Mock toast
vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

// Mock Combobox component
vi.mock("@/components/ComboBox", () => ({
  Combobox: ({ field, options }: any) => (
    <select
      data-testid="combobox-location"
      value={field.value || ""}
      onChange={(e) => field.onChange(e.target.value)}
    >
      <option value="">Select...</option>
      {options?.map((option: any) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

// Mock DatePicker component
vi.mock("@/components/DatePicker", () => ({
  DatePicker: ({ field, isEnabled }: any) => (
    <input
      type="date"
      data-testid={`datepicker-${field.name}`}
      value={
        field.value ? new Date(field.value).toISOString().split("T")[0] : ""
      }
      onChange={(e) => field.onChange(new Date(e.target.value))}
      disabled={!isEnabled}
    />
  ),
}));

// Mock TiptapEditor component
vi.mock("@/components/TiptapEditor", () => ({
  __esModule: true,
  default: ({ field }: any) => (
    <textarea
      data-testid="tiptap-editor"
      value={field.value || ""}
      onChange={(e) => field.onChange(e.target.value)}
    />
  ),
}));

describe("AddEducation Component", () => {
  const user = userEvent.setup();
  const mockResumeId = "resume-123";
  const mockSectionId = "section-456";
  const mockSetDialogOpen = vi.fn();

  const mockLocations = [
    { id: "location-1", label: "New York, NY", value: "New York, NY" },
    {
      id: "location-2",
      label: "San Francisco, CA",
      value: "San Francisco, CA",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (getAllJobLocations as any).mockResolvedValue(mockLocations);
  });


  it.each(["add", "edit"])("shows the date-order error under the ending picker and saves after correction (%s)", async (mode) => {
    vi.mocked(addEducation).mockReset();
    vi.mocked(updateEducation).mockReset();
    const saveAction = mode === "add" ? addEducation : updateEducation;
    const otherAction = mode === "add" ? updateEducation : addEducation;
    vi.mocked(saveAction).mockResolvedValue({ success: true });
    const section: ResumeSection = {
      id: mockSectionId,
      resumeId: mockResumeId,
      sectionTitle: "Education",
      sectionType: "education" as any,
      educations: [{
        id: "edu-1",
        institution: "MIT",
        degree: "BSc",
        fieldOfStudy: "CS",
        location: mockLocations[0] as any,
        startDate: new Date(2020, 8, 1),
        endDate: new Date(2024, 5, 1),
        description: "Studied computer science",
      }],
    };

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        educationToEdit={mode === "edit" ? section : undefined}
      />
    );
    await waitFor(() => {
      expect(within(screen.getByTestId("combobox-location")).getAllByRole("option")).toHaveLength(3);
    });
    if (mode === "add") {
      await user.type(screen.getByPlaceholderText("Ex: Stanford"), "MIT");
      await user.type(screen.getByPlaceholderText("Ex: Bachelor's"), "BSc");
      await user.type(screen.getByPlaceholderText("Ex: Computer Science"), "CS");
      await user.selectOptions(screen.getByTestId("combobox-location"), "location-1");
    }
    fireEvent.change(screen.getByTestId("datepicker-startDate"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByTestId("datepicker-endDate"), { target: { value: "2014-11-12" } });
    await user.click(screen.getByRole("button", { name: /save/i }));

    const item = screen.getByText("End Date").closest("div")!;
    const message = "End date must be on or after the start date";
    expect(await within(item).findByText(message)).toBeInTheDocument();
    expect(addEducation).not.toHaveBeenCalled();
    expect(updateEducation).not.toHaveBeenCalled();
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

  const editSection: ResumeSection = {
    id: mockSectionId,
    resumeId: mockResumeId,
    sectionTitle: "Education",
    sectionType: "education" as any,
    educations: [{
      id: "edu-1",
      institution: "MIT",
      degree: "BSc",
      fieldOfStudy: "CS",
      location: mockLocations[0] as any,
      startDate: new Date(2020, 8, 1),
      endDate: new Date(2024, 5, 1),
      description: "Studied computer science",
    }],
  };
  const props = {
    resumeId: mockResumeId,
    sectionId: mockSectionId,
    setDialogOpen: mockSetDialogOpen,
  };

  it("keeps Save disabled when Edit opens until a field changes", async () => {
    render(<AddEducation {...props} dialogOpen={true} educationToEdit={editSection} />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Ex: Stanford")).toHaveValue("MIT");
    });
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();

    await user.type(screen.getByPlaceholderText("Ex: Stanford"), "!");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
    });
  });

  it("opens Add with the default values after an edit of the same mounted dialog", async () => {
    const { rerender } = render(
      <AddEducation {...props} dialogOpen={true} educationToEdit={editSection} />
    );
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Ex: Stanford")).toHaveValue("MIT");
    });

    rerender(<AddEducation {...props} dialogOpen={false} />);
    rerender(<AddEducation {...props} dialogOpen={true} />);

    await waitFor(() => {
      expect(screen.getByText("Add Education")).toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText("Ex: Stanford")).toHaveValue("");
    expect(screen.getByPlaceholderText("Ex: Bachelor's")).toHaveValue("");
    expect(screen.getByPlaceholderText("Ex: Computer Science")).toHaveValue("");
    expect(screen.getByTestId("combobox-location")).toHaveValue("");
    expect(screen.getByTestId("tiptap-editor")).toHaveValue("");
    expect(screen.getByRole("switch")).toBeChecked();
  });

  it("should render Add Education dialog with correct title", async () => {
    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Add Education")).toBeInTheDocument();
    });
  });

  it("should render Edit Education dialog when educationToEdit is provided", async () => {
    const mockEducationToEdit = {
      id: "education-1",
      educations: [
        {
          id: "edu-1",
          institution: "Stanford University",
          degree: "Bachelor's",
          fieldOfStudy: "Computer Science",
          location: {
            id: "location-1",
            label: "Stanford, CA",
            value: "Stanford, CA",
          },
          startDate: new Date("2018-09-01"),
          endDate: new Date("2022-06-01"),
          description: "Studied computer science",
        },
      ],
    };

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        educationToEdit={mockEducationToEdit as any}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Education")).toBeInTheDocument();
    });
  });

  it("should render section title field when sectionId is not provided", async () => {
    render(
      <AddEducation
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
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Add Education")).toBeInTheDocument();
    });

    expect(screen.queryByLabelText(/section title/i)).not.toBeInTheDocument();
  });

  it("should render all form fields correctly", async () => {
    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("School")).toBeInTheDocument();
      expect(screen.getByTestId("combobox-location")).toBeInTheDocument();
      expect(screen.getByText("Degree")).toBeInTheDocument();
      expect(screen.getByText("Field of study")).toBeInTheDocument();
      expect(screen.getByText("Start Date")).toBeInTheDocument();
      expect(screen.getByText("End Date")).toBeInTheDocument();
      expect(screen.getByText(/degree completed/i)).toBeInTheDocument();
      expect(screen.getByText("Description")).toBeInTheDocument();
    });
  });

  it("should populate form fields when editing an education", async () => {
    const mockEducationToEdit = {
      id: "education-1",
      educations: [
        {
          id: "edu-1",
          institution: "Stanford University",
          degree: "Bachelor's",
          fieldOfStudy: "Computer Science",
          location: {
            id: "location-1",
            label: "Stanford, CA",
            value: "Stanford, CA",
          },
          startDate: new Date("2018-09-01"),
          endDate: new Date("2022-06-01"),
          description: "Studied computer science",
        },
      ],
    };

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        educationToEdit={mockEducationToEdit as any}
      />
    );

    await waitFor(() => {
      const institutionInput = screen.getByPlaceholderText(
        "Ex: Stanford"
      ) as HTMLInputElement;
      expect(institutionInput.value).toBe("Stanford University");

      const degreeInput = screen.getByPlaceholderText(
        "Ex: Bachelor's"
      ) as HTMLInputElement;
      expect(degreeInput.value).toBe("Bachelor's");

      const fieldOfStudyInput = screen.getByPlaceholderText(
        "Ex: Computer Science"
      ) as HTMLInputElement;
      expect(fieldOfStudyInput.value).toBe("Computer Science");
    });
  });

  it("should close dialog when Cancel button is clicked", async () => {
    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Add Education")).toBeInTheDocument();
    });

    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    await user.click(cancelButton);

    expect(mockSetDialogOpen).toHaveBeenCalledWith(false);
  });

  it("should toggle degree completed label text", async () => {
    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/degree completed/i)).toBeInTheDocument();
    });

    const degreeCompletedSwitch = screen.getByRole("switch");
    await user.click(degreeCompletedSwitch);

    await waitFor(() => {
      expect(screen.getByText(/currently studying/i)).toBeInTheDocument();
    });
  });

  it("should call addEducation when submitting a new education", async () => {
    (addEducation as any).mockResolvedValue({
      success: true,
      message: "Education added successfully",
    });

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    // Wait for options to be loaded and rendered in the select element
    await waitFor(() => {
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;
      expect(locationSelect.options.length).toBeGreaterThan(1);
    });

    const institutionInput = screen.getByPlaceholderText(
      "Ex: Stanford"
    ) as HTMLInputElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const degreeInput = screen.getByPlaceholderText(
      "Ex: Bachelor's"
    ) as HTMLInputElement;
    const fieldOfStudyInput = screen.getByPlaceholderText(
      "Ex: Computer Science"
    ) as HTMLInputElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;
    const descriptionEditor = screen.getByTestId(
      "tiptap-editor"
    ) as HTMLTextAreaElement;

    await user.type(institutionInput, "MIT");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(degreeInput, "Master's");
    await user.type(fieldOfStudyInput, "Artificial Intelligence");
    await user.type(startDateInput, "2020-09-01");
    await user.type(descriptionEditor, "Advanced AI studies");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(addEducation).toHaveBeenCalledTimes(1);
      expect(addEducation).toHaveBeenCalledWith(
        expect.objectContaining({
          institution: "MIT",
          location: "location-1",
          degree: "Master's",
          fieldOfStudy: "Artificial Intelligence",
          description: "Advanced AI studies",
        })
      );
    });
  });

  it("should call updateEducation when editing an existing education", async () => {
    const mockEducationToEdit = {
      id: "education-1",
      educations: [
        {
          id: "edu-1",
          institution: "Stanford University",
          degree: "Bachelor's",
          fieldOfStudy: "Computer Science",
          location: {
            id: "location-1",
            label: "Stanford, CA",
            value: "Stanford, CA",
          },
          startDate: new Date("2018-09-01"),
          endDate: new Date("2022-06-01"),
          description: "Studied computer science",
        },
      ],
    };

    (updateEducation as any).mockResolvedValue({
      success: true,
      message: "Education updated successfully",
    });

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        educationToEdit={mockEducationToEdit as any}
      />
    );

    await waitFor(() => {
      const institutionInput = screen.getByPlaceholderText(
        "Ex: Stanford"
      ) as HTMLInputElement;
      expect(institutionInput.value).toBe("Stanford University");
    });

    const degreeInput = screen.getByPlaceholderText(
      "Ex: Bachelor's"
    ) as HTMLInputElement;
    await user.clear(degreeInput);
    await user.type(degreeInput, "Master's");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(updateEducation).toHaveBeenCalledTimes(1);
      expect(updateEducation).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "edu-1",
          degree: "Master's",
        })
      );
    });
  });

  it("should close dialog and show success toast on successful submission", async () => {


    (addEducation as any).mockResolvedValue({
      success: true,
      message: "Education added successfully",
    });

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    // Wait for options to be loaded
    await waitFor(() => {
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;
      expect(locationSelect.options.length).toBeGreaterThan(1);
    });

    const institutionInput = screen.getByPlaceholderText(
      "Ex: Stanford"
    ) as HTMLInputElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const degreeInput = screen.getByPlaceholderText(
      "Ex: Bachelor's"
    ) as HTMLInputElement;
    const fieldOfStudyInput = screen.getByPlaceholderText(
      "Ex: Computer Science"
    ) as HTMLInputElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;

    await user.type(institutionInput, "Harvard");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(degreeInput, "PhD");
    await user.type(fieldOfStudyInput, "Mathematics");
    await user.type(startDateInput, "2019-09-01");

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
        "Education has been added successfully"
      );
    });
  });

  it("should show error toast on failed submission", async () => {


    (addEducation as any).mockResolvedValue({
      success: false,
      message: "Failed to add education",
    });

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    // Wait for options to be loaded
    await waitFor(() => {
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;
      expect(locationSelect.options.length).toBeGreaterThan(1);
    });

    const institutionInput = screen.getByPlaceholderText(
      "Ex: Stanford"
    ) as HTMLInputElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const degreeInput = screen.getByPlaceholderText(
      "Ex: Bachelor's"
    ) as HTMLInputElement;
    const fieldOfStudyInput = screen.getByPlaceholderText(
      "Ex: Computer Science"
    ) as HTMLInputElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;

    await user.type(institutionInput, "Yale");
    await user.selectOptions(locationSelect, "location-2");
    await user.type(degreeInput, "Bachelor's");
    await user.type(fieldOfStudyInput, "Physics");
    await user.type(startDateInput, "2021-09-01");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith("Failed to add education");
      expect(mockSetDialogOpen).not.toHaveBeenCalledWith(false);
    });
  });

  it("should show updated success message when editing", async () => {


    const mockEducationToEdit = {
      id: "education-1",
      educations: [
        {
          id: "edu-1",
          institution: "MIT",
          degree: "Bachelor's",
          fieldOfStudy: "Engineering",
          location: {
            id: "location-1",
            label: "Cambridge, MA",
            value: "Cambridge, MA",
          },
          startDate: new Date("2017-09-01"),
          endDate: new Date("2021-06-01"),
          description: "Engineering studies",
        },
      ],
    };

    (updateEducation as any).mockResolvedValue({
      success: true,
      message: "Education updated successfully",
    });

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
        educationToEdit={mockEducationToEdit as any}
      />
    );

    await waitFor(() => {
      const institutionInput = screen.getByPlaceholderText(
        "Ex: Stanford"
      ) as HTMLInputElement;
      expect(institutionInput.value).toBe("MIT");
    });

    const institutionInput = screen.getByPlaceholderText(
      "Ex: Stanford"
    ) as HTMLInputElement;
    await user.clear(institutionInput);
    await user.type(institutionInput, "MIT Updated");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith(
        "Education has been updated successfully"
      );
    });
  });

  it("should not render dialog when dialogOpen is false", () => {
    const { container } = render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={false}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    expect(screen.queryByText("Add Education")).not.toBeInTheDocument();
    expect(container.querySelector("form")).not.toBeInTheDocument();
  });

  it("should load locations on mount", async () => {
    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    await waitFor(() => {
      expect(getAllJobLocations).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;
      expect(locationSelect.options.length).toBe(3); // "Select..." + 2 locations
    });
  });

  it("should display loading indicator when form is submitting", async () => {
    (addEducation as any).mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ success: true, message: "Success" }), 100)
        )
    );

    render(
      <AddEducation
        resumeId={mockResumeId}
        sectionId={mockSectionId}
        dialogOpen={true}
        setDialogOpen={mockSetDialogOpen}
      />
    );

    // Wait for options to be loaded
    await waitFor(() => {
      const locationSelect = screen.getByTestId(
        "combobox-location"
      ) as HTMLSelectElement;
      expect(locationSelect.options.length).toBeGreaterThan(1);
    });

    const institutionInput = screen.getByPlaceholderText(
      "Ex: Stanford"
    ) as HTMLInputElement;
    const locationSelect = screen.getByTestId(
      "combobox-location"
    ) as HTMLSelectElement;
    const degreeInput = screen.getByPlaceholderText(
      "Ex: Bachelor's"
    ) as HTMLInputElement;
    const fieldOfStudyInput = screen.getByPlaceholderText(
      "Ex: Computer Science"
    ) as HTMLInputElement;
    const startDateInput = screen.getByTestId(
      "datepicker-startDate"
    ) as HTMLInputElement;

    await user.type(institutionInput, "Oxford");
    await user.selectOptions(locationSelect, "location-1");
    await user.type(degreeInput, "Master's");
    await user.type(fieldOfStudyInput, "Literature");
    await user.type(startDateInput, "2022-09-01");

    // Wait for form to be valid
    await waitFor(() => {
      const saveButton = screen.getByRole("button", { name: /save/i });
      expect(saveButton).not.toBeDisabled();
    });

    const saveButton = screen.getByRole("button", { name: /save/i });
    await user.click(saveButton);

    // Check for loading spinner
    await waitFor(() => {
      expect(screen.getByText("Save").closest("button")).toContainHTML(
        "spinner"
      );
    });
  });
});
