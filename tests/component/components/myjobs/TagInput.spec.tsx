import React, { useState } from "react";
import { TagInput } from "@/components/myjobs/TagInput";
import { Tag } from "@/models/job.model";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createTag } from "@/actions/tag.actions";
import { toastError } from "@/lib/toast";

vi.mock("@/actions/tag.actions", () => ({
  createTag: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastError: vi.fn(),
}));

// Required by Radix UI Popover / Command components
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();

document.createRange = () => {
  const range = new Range();
  range.getBoundingClientRect = vi.fn().mockReturnValue({
    bottom: 0,
    height: 0,
    left: 0,
    right: 0,
    top: 0,
    width: 0,
  });
  range.getClientRects = () => ({
    item: () => null,
    length: 0,
    [Symbol.iterator]: vi.fn(),
  });
  return range;
};

// Controlled wrapper so we can track state changes
function ControlledTagInput({
  availableTags,
  initialIds = [],
}: {
  availableTags: Tag[];
  initialIds?: string[];
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
  return (
    <TagInput
      availableTags={availableTags}
      selectedTagIds={selectedIds}
      onChange={setSelectedIds}
    />
  );
}

const MOCK_TAGS: Tag[] = [
  { id: "tag-1", label: "React", value: "react", createdBy: "user-1" },
  {
    id: "tag-2",
    label: "TypeScript",
    value: "typescript",
    createdBy: "user-1",
  },
  { id: "tag-3", label: "Node.js", value: "node.js", createdBy: "user-1" },
];

// Badge labels in render order, read off each chip's remove button.
function selectedLabels(): string[] {
  return screen
    .getAllByRole("button", { name: /^Remove / })
    .map((btn) => btn.getAttribute("aria-label")!.replace(/^Remove /, ""));
}

describe("TagInput Component", () => {
  const user = userEvent.setup({ skipHover: true });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("matches pasted skill names with surrounding spaces", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), " React ");
    expect(screen.getByRole("option", { name: "React" })).toBeVisible();
    expect(screen.getByRole("dialog", { name: "Search skills" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Search skills" })).toBeVisible();
  });

  it("explains when a skill is already selected", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} initialIds={["tag-1"]} />);
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), "Réact");
    expect(screen.getByText("Already selected.")).toBeVisible();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("locks other skills until creation finishes", async () => {
    let finish!: () => void;
    vi.mocked(createTag).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { success: true, data: { ...MOCK_TAGS[0], id: "new", label: "Re", value: "re" } };
    });
    render(<ControlledTagInput availableTags={MOCK_TAGS} initialIds={["tag-2"]} />);
    await user.click(screen.getByRole("combobox"));
    const input = screen.getByPlaceholderText("Type a skill...");
    await user.type(input, "Re");
    await user.click(screen.getByText('Create "Re"'));
    expect(screen.getByRole("option", { name: "React" })).toHaveAttribute("aria-disabled", "true");
    expect(input).toHaveAttribute("readonly");
    finish();
    await waitFor(() => expect(selectedLabels()).toEqual(["TypeScript", "Re"]));
  });

  it("renders the trigger button with default placeholder text", () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.getByText("Search or add a skill...")).toBeInTheDocument();
  });

  it("opens the dropdown and shows available tags when the trigger is clicked", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    const trigger = screen.getByRole("combobox");
    await user.click(trigger);

    await waitFor(() => {
      expect(screen.getByText("React")).toBeInTheDocument();
      expect(screen.getByText("TypeScript")).toBeInTheDocument();
      expect(screen.getByText("Node.js")).toBeInTheDocument();
    });
  });

  it("selects a tag when an option is clicked and renders it as a badge", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "React" }));

    await waitFor(() => {
      // Badge should appear in the selected tags area
      const badges = screen.getAllByText("React");
      expect(badges.length).toBeGreaterThan(0);
    });
  });

  it("closes the popover after selecting an existing tag", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "TypeScript" }));

    await waitFor(() => {
      // Options list should be gone
      expect(
        screen.queryByRole("option", { name: "React" }),
      ).not.toBeInTheDocument();
    });
  });

  it("excludes already-selected tags from the dropdown options", async () => {
    render(
      <ControlledTagInput availableTags={MOCK_TAGS} initialIds={["tag-1"]} />,
    );

    await user.click(screen.getByRole("combobox"));

    await waitFor(() => {
      expect(
        screen.queryByRole("option", { name: "React" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("option", { name: "TypeScript" }),
      ).toBeInTheDocument();
    });
  });

  it("removes a tag badge when the remove button is clicked", async () => {
    render(
      <ControlledTagInput
        availableTags={MOCK_TAGS}
        initialIds={["tag-1", "tag-2"]}
      />,
    );

    const removeReactBtn = screen.getByRole("button", {
      name: /remove react/i,
    });
    await user.click(removeReactBtn);

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /remove react/i }),
      ).not.toBeInTheDocument();
      // TypeScript badge should still be present
      expect(
        screen.getByRole("button", { name: /remove typescript/i }),
      ).toBeInTheDocument();
    });
  });

  it("orders badges by selection order, not the available-tag pool order", async () => {
    // getAllTags returns the pool sorted by label, so deriving the chips from
    // the pool made them render alphabetically while the saved Skill.order
    // followed the click order.
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "TypeScript" }));

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "React" }));

    await waitFor(() => {
      expect(selectedLabels()).toEqual(["TypeScript", "React"]);
    });
  });

  it("renders pre-selected badges in the given id order", async () => {
    // The skills edit dialog passes tagIds sorted by Skill.order, so the chips
    // must mirror what the resume view and PDF export show.
    render(
      <ControlledTagInput
        availableTags={MOCK_TAGS}
        initialIds={["tag-3", "tag-1", "tag-2"]}
      />,
    );

    await waitFor(() => {
      expect(selectedLabels()).toEqual(["Node.js", "React", "TypeScript"]);
    });
  });

  it("renders chips for pre-selected tags that load after mount", async () => {
    // Reproduces the import-edit bug: the picker mounts before its tag pool is
    // fetched. Chips must appear once availableTags arrives via a prop update.
    function LateLoadingTagInput() {
      const [tags, setTags] = useState<Tag[]>([]);
      React.useEffect(() => {
        const t = setTimeout(() => setTags(MOCK_TAGS), 0);
        return () => clearTimeout(t);
      }, []);
      return (
        <TagInput
          availableTags={tags}
          selectedTagIds={["tag-1", "tag-3"]}
          onChange={() => {}}
        />
      );
    }

    render(<LateLoadingTagInput />);

    // Initially empty pool -> no chip
    expect(
      screen.queryByRole("button", { name: /remove react/i }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /remove react/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /remove node.js/i }),
      ).toBeInTheDocument();
    });
  });

  it("renders selected tag badges for pre-selected tags", () => {
    render(
      <ControlledTagInput
        availableTags={MOCK_TAGS}
        initialIds={["tag-1", "tag-3"]}
      />,
    );

    expect(
      screen.getByRole("button", { name: /remove react/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /remove node.js/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /remove typescript/i }),
    ).not.toBeInTheDocument();
  });

  it("shows a create option when typed value has no exact match", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), "GraphQL");

    await waitFor(() => {
      expect(screen.getByText(/Create "GraphQL"/i)).toBeInTheDocument();
    });
  });

  it("hides the create option when the typed value exactly matches an existing tag", async () => {
    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), "react");

    await waitFor(() => {
      expect(screen.queryByText(/Create "react"/i)).not.toBeInTheDocument();
    });
  });

  it("calls createTag with the typed label and closes the popover on success", async () => {
    const newTag: Tag = {
      id: "tag-99",
      label: "GraphQL",
      value: "graphql",
      createdBy: "user-1",
    };
    (createTag as any).mockResolvedValue({ success: true, data: newTag });

    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), "GraphQL");
    await user.click(await screen.findByText(/Create "GraphQL"/i));

    await waitFor(() => {
      expect(createTag).toHaveBeenCalledWith("GraphQL");
      // Popover should be closed
      expect(
        screen.queryByRole("option", { name: "React" }),
      ).not.toBeInTheDocument();
    });
  });

  it("shows a toast error and keeps the popover open when createTag fails", async () => {

    (createTag as any).mockResolvedValue({
      success: false,
      message: "Server error",
    });

    render(<ControlledTagInput availableTags={MOCK_TAGS} />);

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Type a skill..."), "GraphQL");
    await user.click(await screen.findByText(/Create "GraphQL"/i));

    await waitFor(() => {
      expect(createTag).toHaveBeenCalledWith("GraphQL");
      expect(toastError).toHaveBeenCalledWith("Server error");
    });
  });

  it("disables the trigger and shows max-reached message when 10 tags are selected", () => {
    const tenTagIds = Array.from({ length: 10 }, (_, i) => `tag-${i + 100}`);
    const tenTags: Tag[] = tenTagIds.map((id, i) => ({
      id,
      label: `Skill ${i + 1}`,
      value: `skill-${i + 1}`,
      createdBy: "user-1",
    }));

    render(
      <ControlledTagInput
        availableTags={[...MOCK_TAGS, ...tenTags]}
        initialIds={tenTagIds}
      />,
    );

    const trigger = screen.getByRole("combobox");
    expect(trigger).toBeDisabled();
    expect(screen.getByText("Max 10 skills reached")).toBeInTheDocument();
  });
});
