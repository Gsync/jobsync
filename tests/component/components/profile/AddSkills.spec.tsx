import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AddSkills from "@/components/profile/AddSkills";
import { getAllTags } from "@/actions/tag.actions";
import { ResumeSection } from "@/models/profile.model";

vi.mock("@/actions/profile.actions", () => ({
  addSkillsSection: vi.fn(),
  updateSkillsSection: vi.fn(),
}));

vi.mock("@/actions/tag.actions", () => ({
  getAllTags: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/components/myjobs/TagInput", () => ({
  TagInput: () => <div data-testid="tag-input" />,
}));

const skillsToEdit: ResumeSection = {
  id: "section-1",
  resumeId: "resume-1",
  sectionTitle: "Core Skills",
  sectionType: "skills" as any,
  skills: [
    { id: "s1", category: "Languages", order: 0, tagId: "tag-1", Tag: {} as any },
  ],
};

describe("AddSkills Save button", () => {
  const user = userEvent.setup();

  beforeEach(() => {
    vi.mocked(getAllTags).mockResolvedValue([]);
  });

  it.each([
    ["Add", undefined],
    ["Edit", skillsToEdit],
  ])("stays disabled when %s opens until a field changes", async (_mode, toEdit) => {
    render(
      <AddSkills
        resumeId="resume-1"
        dialogOpen={true}
        setDialogOpen={vi.fn()}
        skillsToEdit={toEdit}
      />,
    );
    const heading = screen.getByPlaceholderText("e.g. Core Skills");
    await waitFor(() => expect(heading).toHaveValue("Core Skills"));
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();

    await user.type(heading, "!");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
    });
  });

  it("opens Add with the default values after an edit of the same mounted dialog", async () => {
    const props = { resumeId: "resume-1", setDialogOpen: vi.fn() };
    const edited = { ...skillsToEdit, sectionTitle: "Technical Skills" };
    const { rerender } = render(
      <AddSkills {...props} dialogOpen={true} skillsToEdit={edited} />,
    );
    await waitFor(() => {
      expect(screen.getByPlaceholderText("e.g. Core Skills")).toHaveValue("Technical Skills");
    });
    expect(screen.getByPlaceholderText(/Category name/)).toHaveValue("Languages");

    rerender(<AddSkills {...props} dialogOpen={false} skillsToEdit={null} />);
    rerender(<AddSkills {...props} dialogOpen={true} skillsToEdit={null} />);

    await waitFor(() => {
      expect(screen.getByText("Add Skills")).toBeInTheDocument();
    });
    expect(screen.getByPlaceholderText("e.g. Core Skills")).toHaveValue("Core Skills");
    const categories = screen.getAllByPlaceholderText(/Category name/);
    expect(categories).toHaveLength(1);
    expect(categories[0]).toHaveValue("");
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });
});
