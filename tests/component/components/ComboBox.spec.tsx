import { Combobox } from "@/components/ComboBox";
import { createOption, useComboOptions } from "@/components/combo-box/useComboOptions";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addCompany } from "@/actions/company.actions";
import { createLocation, createJobSource } from "@/actions/job.actions";
import { createJobTitle } from "@/actions/jobtitle.actions";
import { createActivityType } from "@/actions/activity.actions";
import { createContactRole } from "@/actions/contactRole.actions";
import { toastError } from "@/lib/toast";
import { useForm } from "react-hook-form";
import { Form, FormField, FormItem } from "@/components/ui/form";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

vi.mock("@/actions/company.actions", () => ({
  addCompany: vi.fn(),
}));

vi.mock("@/actions/job.actions", () => ({
  createLocation: vi.fn(),
  createJobSource: vi.fn(),
}));

vi.mock("@/actions/jobtitle.actions", () => ({
  createJobTitle: vi.fn(),
}));

vi.mock("@/actions/activity.actions", () => ({
  createActivityType: vi.fn(),
}));

vi.mock("@/actions/contactRole.actions", () => ({
  createContactRole: vi.fn(),
}));

vi.mock("@/actions/tag.actions", () => ({
  createTag: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({
  toastError: vi.fn(),
}));

// jsdom lacks scrollIntoView, which cmdk calls when selecting an item
Element.prototype.scrollIntoView = vi.fn();

const companies = [
  { id: "existing-id", value: "metallica inc", label: "Metallica Inc" },
  { id: "other-id", value: "acme corp", label: "Acme Corp" },
];

function Harness({
  onChange,
  creatable = true,
  clearable,
  name = "company",
  options = companies,
  freeText = false,
  label,
  onSearchChange,
}: {
  onChange: (v: string) => void;
  creatable?: boolean;
  clearable?: boolean;
  name?: string;
  options?: { id: string; value: string; label: string }[];
  freeText?: boolean;
  label?: string;
  onSearchChange?: (search: string) => void;
}) {
  const creator = name === "workedAtCompany" ? "company" : name;
  const picker = useComboOptions(options, createOption[creator as keyof typeof createOption]);
  const form = useForm({ defaultValues: { [name]: "" } });
  return (
    <Form {...form}>
      <FormField
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem>
            <Combobox
              {...picker}
              field={{
                ...field,
                onChange: (v: string) => {
                  onChange(v);
                  field.onChange(v);
                },
              }}
              onCreate={creatable && !freeText ? picker.onCreate : undefined}
              clearable={clearable}
              freeText={freeText}
              label={label}
              onSearchChange={onSearchChange}
            />
          </FormItem>
        )}
      />
    </Form>
  );
}

type HarnessProps = Partial<React.ComponentProps<typeof Harness>>;

async function openCombobox(props: HarnessProps = {}) {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} {...props} />);

  await user.click(screen.getByRole("combobox"));
  const label = props.name ?? "company";
  const input = screen.getByPlaceholderText(
    new RegExp(`Search ${label}`, "i")
  ) as HTMLInputElement;
  return { user, onChange, input };
}

beforeEach(() => {
  vi.mocked(addCompany).mockResolvedValue({
    success: true,
    data: { id: "new-id", label: "acme", value: "acme" },
  } as never);
});

describe("Combobox search", () => {
  it.each(["company", "workedAtCompany"])("matches legal suffixes for %s", async (name) => {
    const { user, input, onChange } = await openCombobox({
      name,
      options: [{ id: "acme-id", label: "Acme Inc", value: "acme" }],
    });
    await user.type(input, "Acme LLC{Enter}");
    expect(onChange).toHaveBeenCalledWith("acme-id");
    expect(addCompany).not.toHaveBeenCalled();
  });

  it("shows an unavailable selection until its label loads again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("Acme Corp"));
    rerender(<Harness onChange={onChange} options={[]} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("Selection unavailable");
    rerender(<Harness onChange={onChange} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("Acme Corp");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("matches a displayed label even when the stored value drops the suffix", async () => {
    const { user, input, onChange } = await openCombobox({
      options: [{ id: "acme", label: "Acme Corp", value: "acme" }],
    });
    await user.type(input, "Acme Corp{Enter}");
    expect(onChange).toHaveBeenCalledWith("acme");
    expect(addCompany).not.toHaveBeenCalled();
  });

  it("offers keyboard creation alongside partial matches", async () => {
    const { user, input } = await openCombobox();
    await user.type(input, "Metal");
    const create = screen.getByRole("option", { name: /Create.*Metal/ });
    expect(create).toBeVisible();
    expect(create.textContent).toBe("Create: Metal");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(addCompany).toHaveBeenCalledWith({ company: "Metal" });
  });

  it("prioritizes an exact label after a partial match", async () => {
    const { user, input, onChange } = await openCombobox({
      options: [
        { id: "partial", label: "Greater Montréal", value: "greater montreal" },
        { id: "exact", label: "Montréal", value: "montreal" },
      ],
    });
    await user.type(input, "Montreal{Enter}");
    expect(onChange).toHaveBeenCalledWith("exact");
  });

  it("ignores a repeated Enter while creation is pending", async () => {
    let finish!: () => void;
    vi.mocked(addCompany).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { success: true, data: { id: "z", label: "Zebra", value: "zebra" } };
    });
    const { user, input, onChange } = await openCombobox();
    await user.type(input, "Zebra{Enter}{Enter}");
    expect(addCompany).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("z"));
  });

  it("allows clearing an optional selection", async () => {
    const { user, onChange } = await openCombobox({ clearable: true });
    await user.click(screen.getByText("Acme Corp"));
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Clear selection" }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("resets the search on dismissal", async () => {
    const { user, input } = await openCombobox();
    await user.type(input, "Zebra{Escape}");
    await user.click(screen.getByRole("combobox"));
    expect(screen.getByPlaceholderText(/Search company/)).toHaveValue("");
  });

  it("keeps the search for retry when creation fails", async () => {
    vi.mocked(addCompany).mockResolvedValue({ success: false, message: "Duplicate" });
    const { user, input } = await openCombobox();
    await user.type(input, "Zebra{Enter}");
    expect(toastError).toHaveBeenCalledWith("Duplicate");
    expect(input).toHaveValue("Zebra");
  });
});

describe("Combobox Enter key", () => {
  describe("creating", () => {
    it("creates a new option when nothing matches the search", async () => {
      const { user, input } = await openCombobox();

      await user.type(input, "Zebra{Enter}");

      await waitFor(() =>
        expect(addCompany).toHaveBeenCalledWith({ company: "Zebra" })
      );
    });

    it("trims surrounding whitespace before creating", async () => {
      const { user, input } = await openCombobox();

      await user.type(input, "  Zebra  {Enter}");

      await waitFor(() =>
        expect(addCompany).toHaveBeenCalledWith({ company: "Zebra" })
      );
    });

    it("selects the created option and closes the popover", async () => {
      const { user, input, onChange } = await openCombobox();

      await user.type(input, "Zebra{Enter}");

      await waitFor(() => expect(onChange).toHaveBeenCalledWith("new-id"));
      await waitFor(() =>
        expect(screen.queryByPlaceholderText(/Search company/i)).toBeNull()
      );
    });

    it("routes to the right action for each field name", async () => {
      vi.mocked(createJobTitle).mockResolvedValue({ id: "t1", label: "Staff Engineer" } as never);
      const { user, input } = await openCombobox({
        name: "title",
        options: [],
      });

      await user.type(input, "Staff Engineer{Enter}");

      await waitFor(() =>
        expect(createJobTitle).toHaveBeenCalledWith("Staff Engineer")
      );
      expect(addCompany).not.toHaveBeenCalled();
    });

    it("routes activityType to createActivityType", async () => {
      vi.mocked(createActivityType).mockResolvedValue({ id: "a1", label: "Networking" } as never);
      const { user, input } = await openCombobox({
        name: "activityType",
        options: [],
      });

      await user.type(input, "Networking{Enter}");

      await waitFor(() =>
        expect(createActivityType).toHaveBeenCalledWith("Networking")
      );
    });

    it("creates a contact role from the typed label", async () => {
      vi.mocked(createContactRole).mockResolvedValue({
        success: true,
        data: { id: "r9", label: "Panel Lead", created: true },
      } as never);
      const { user, input, onChange } = await openCombobox({
        name: "contactRole",
        options: [],
      });

      await user.type(input, "Panel Lead{Enter}");

      await waitFor(() =>
        expect(createContactRole).toHaveBeenCalledWith("Panel Lead")
      );
      expect(onChange).toHaveBeenCalledWith("r9");
    });

    it("creates a company from the worked-together picker", async () => {
      const { user, input, onChange } = await openCombobox({
        name: "workedAtCompany",
        options: [],
      });

      await user.type(input, "Shopify{Enter}");

      await waitFor(() =>
        expect(addCompany).toHaveBeenCalledWith({ company: "Shopify" })
      );
      await waitFor(() => expect(onChange).toHaveBeenCalledWith("new-id"));
    });
  });

  describe("not creating", () => {
    it("does nothing on Enter with an empty input", async () => {
      const { user, input, onChange } = await openCombobox({ options: [] });

      await user.type(input, "{Enter}");

      await new Promise((r) => setTimeout(r, 50));
      expect(addCompany).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does nothing on Enter with a whitespace-only input", async () => {
      const { user, input, onChange } = await openCombobox({ options: [] });

      await user.type(input, "   {Enter}");

      await new Promise((r) => setTimeout(r, 50));
      expect(addCompany).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does not create when the combobox is not creatable", async () => {
      const { user, input, onChange } = await openCombobox({
        creatable: false,
        options: [],
      });

      await user.type(input, "Zebra{Enter}");

      await new Promise((r) => setTimeout(r, 50));
      expect(addCompany).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does not create on non-Enter keys", async () => {
      const { user, input } = await openCombobox({ options: [] });

      await user.type(input, "Zebra");
      await user.keyboard("{Escape}");

      await new Promise((r) => setTimeout(r, 50));
      expect(addCompany).not.toHaveBeenCalled();
    });

    it("selects an exact match instead of creating a duplicate", async () => {
      const { user, input, onChange } = await openCombobox();

      await user.type(input, "Acme Corp{Enter}");

      await waitFor(() => expect(onChange).toHaveBeenCalledWith("other-id"));
      expect(addCompany).not.toHaveBeenCalled();
    });

    it("matches case-insensitively when selecting an existing option", async () => {
      const { user, input, onChange } = await openCombobox();

      await user.type(input, "ACME CORP{Enter}");

      await waitFor(() => expect(onChange).toHaveBeenCalledWith("other-id"));
      expect(addCompany).not.toHaveBeenCalled();
    });
  });

  // Tailwind's `capitalize` renders a stored "eBay" as "EBay". jsdom applies
  // no stylesheet, so assert on the class chain around the label instead.
  describe("label casing", () => {
    const trademark = [{ id: "ebay-id", value: "ebay", label: "eBay" }];

    function expectNoCapitalize(el: HTMLElement | null) {
      for (let node = el; node; node = node.parentElement) {
        expect(node.className).not.toMatch(/(^|\s|:)capitalize(\s|$)/);
      }
    }

    it("does not capitalize an option label in the list", async () => {
      await openCombobox({ options: trademark });

      expectNoCapitalize(screen.getByText("eBay"));
    });

    it("does not capitalize the create prompt", async () => {
      const { user, input } = await openCombobox({ options: [] });

      await user.type(input, "eBay");

      expectNoCapitalize(screen.getByText("eBay"));
    });

    it("does not capitalize the selected label on the trigger", async () => {
      const { user } = await openCombobox({ options: trademark });

      await user.click(screen.getByText("eBay"));

      await waitFor(() =>
        expect(screen.queryByPlaceholderText(/Search company/i)).toBeNull()
      );
      expectNoCapitalize(screen.getByText("eBay"));
    });
  });

  describe("preserving cmdk defaults", () => {
    it("still selects an arrow-key highlighted option on Enter", async () => {
      const { user, input, onChange } = await openCombobox();

      await user.type(input, "{ArrowDown}");
      await user.keyboard("{Enter}");

      await waitFor(() => expect(onChange).toHaveBeenCalled());
      expect(addCompany).not.toHaveBeenCalled();
      expect(input).toBeDefined();
    });

    it("is not blocked by a highlighted item in an unrelated cmdk list", async () => {
      const user = userEvent.setup();
      render(
        <>
          {/* A second cmdk list mounted elsewhere in the document, e.g. the
              skills TagInput popover mid-close-animation */}
          <Command>
            <CommandList>
              <CommandGroup>
                <CommandItem value="unrelated">Unrelated</CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
          <Harness onChange={vi.fn()} />
        </>
      );

      await user.click(screen.getByRole("combobox"));
      await user.type(
        screen.getByPlaceholderText(/Search company/i),
        "Zebra{Enter}"
      );

      await waitFor(() =>
        expect(addCompany).toHaveBeenCalledWith({ company: "Zebra" })
      );
    });
  });

  describe("creation failures", () => {
    it("surfaces an error toast when location creation fails", async () => {
      vi.mocked(createLocation).mockResolvedValue({
        success: false,
        message: "Location already exists",
        data: undefined,
      } as never);
      const { user, input, onChange } = await openCombobox({
        name: "location",
        options: [],
      });

      await user.type(input, "Toronto{Enter}");

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does not select anything when the role create fails", async () => {
      vi.mocked(createContactRole).mockResolvedValue({
        success: false,
        message: "Failed to create contact role.",
      } as never);
      const { user, input, onChange } = await openCombobox({
        name: "contactRole",
        options: [],
      });

      await user.type(input, "Oops{Enter}");

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      expect(onChange).not.toHaveBeenCalled();
    });

    it("surfaces an error toast when source creation fails", async () => {
      vi.mocked(createJobSource).mockResolvedValue({
        success: false,
        message: "Source already exists",
        data: undefined,
      } as never);
      const { user, input, onChange } = await openCombobox({
        name: "source",
        options: [],
      });

      await user.type(input, "Referral{Enter}");

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});

describe("Combobox freeText", () => {
  const salaries = [
    { id: "Under 50,000", value: "Under 50,000", label: "Under 50,000" },
    {
      id: "100,000 - 110,000",
      value: "100,000 - 110,000",
      label: "100,000 - 110,000",
    },
  ];

  it("stores typed text as the value and calls no create action", async () => {
    const { user, input, onChange } = await openCombobox({
      name: "salaryRange",
      options: salaries,
      freeText: true,
    });

    await user.type(input, "$120k - $150k CAD{Enter}");

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("$120k - $150k CAD")
    );
    expect(addCompany).not.toHaveBeenCalled();
    expect(createJobTitle).not.toHaveBeenCalled();
    expect(createLocation).not.toHaveBeenCalled();
    expect(createJobSource).not.toHaveBeenCalled();
    expect(createActivityType).not.toHaveBeenCalled();
  });

  it("stores the preset text when a suggestion is picked", async () => {
    const { user, onChange } = await openCombobox({
      name: "salaryRange",
      options: salaries,
      freeText: true,
    });

    await user.click(screen.getByRole("option", { name: "100,000 - 110,000" }));

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("100,000 - 110,000")
    );
  });

  it("displays a value that matches no option", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Harness
        onChange={onChange}
        name="salaryRange"
        options={salaries}
        freeText
      />
    );

    await user.click(screen.getByRole("combobox"));
    const input = screen.getByPlaceholderText(/Search salaryRange/i);
    await user.type(input, "$190k - $220k{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("combobox")).toHaveTextContent("$190k - $220k")
    );
  });

  it("trims typed text before storing it", async () => {
    const { user, input, onChange } = await openCombobox({
      name: "salaryRange",
      options: salaries,
      freeText: true,
    });

    await user.type(input, "  Negotiable  ");
    await user.click(screen.getByText("Negotiable", { selector: "p" }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("Negotiable"));
  });

  it("keeps the created label across renders without exposing the raw id", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} options={companies} />);

    await user.click(screen.getByRole("combobox"));
    const input = screen.getByPlaceholderText(/Search company/i);
    await user.type(input, "Zebra{Enter}");

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("new-id"));
    expect(screen.getByRole("combobox")).not.toHaveTextContent("new-id");
    expect(screen.getByRole("combobox")).toHaveTextContent("acme");
  });
});

describe("Combobox label", () => {
  it("uses the label prop in both placeholders", async () => {
    const user = userEvent.setup();
    render(
      <Harness onChange={vi.fn()} name="salaryRange" label="Salary Range" />
    );

    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveTextContent("Select Salary Range");

    await user.click(trigger);
    expect(
      screen.getByPlaceholderText("Create or Search Salary Range")
    ).toBeInTheDocument();
  });

  it("falls back to the field name when no label is given", async () => {
    const user = userEvent.setup();
    render(<Harness onChange={vi.fn()} />);

    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveTextContent("Select company");

    await user.click(trigger);
    expect(
      screen.getByPlaceholderText("Create or Search company")
    ).toBeInTheDocument();
  });
});

describe("Combobox onSearchChange", () => {
  it("reports what the user types to the caller", async () => {
    const user = userEvent.setup();
    const onSearchChange = vi.fn();
    render(
      <Harness onChange={vi.fn()} options={[]} onSearchChange={onSearchChange} />
    );

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(/Search company/i), "Ada");

    await waitFor(() => expect(onSearchChange).toHaveBeenCalledWith("Ada"));
  });
});
