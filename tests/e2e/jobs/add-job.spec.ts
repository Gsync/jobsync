import { addDays, format } from "date-fns";
import { test, expect, createNewJob, selectOrCreate, uniqueName } from "../fixtures";

test.describe("Add New Job", () => {
  test("should allow me to add a new job", async ({ page, cleanup }) => {
    const jobText = uniqueName("developer test title");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();
  });

  test("should edit the job created", async ({ page, cleanup }) => {
    const jobText = uniqueName("developer test title");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByText(jobText).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(
      page.getByPlaceholder("Copy and paste job link here"),
    ).toHaveValue("www.google.com");
    await expect(page.getByLabel("Job Title")).toContainText(jobText);
    await expect(page.getByLabel("Company")).toContainText(
      `company ${jobText.replace(/\s+/g, "-")}`,
    );
    await expect(page.getByLabel("Job Location")).toContainText(
      `location ${jobText.replace(/\s+/g, "-")}`,
    );
    await expect(page.getByLabel("Job Source")).toContainText("Indeed");
    await expect(page.getByRole("radio", { name: "Draft" })).toBeChecked();
    await expect(
      page.getByLabel("Job Description").getByRole("paragraph"),
    ).toContainText("test description");
    await page.getByText("test description").click();
    await page
      .getByLabel("Job Description")
      .locator("div")
      .fill("test description edited");
    await page.getByTestId("save-job-btn").click();
    // Dialog closes only on a successful save; assert that instead of the
    // toast, which auto-dismisses and can vanish before the poll under load.
    await expect(page.getByTestId("add-job-dialog-title")).not.toBeVisible();
  });

  test("should delete a job", async ({ page, cleanup }) => {
    const jobText = uniqueName("developer test title delete");
    // Registered as a safety net; the test deletes the job via the UI below
    // and the cleanup API is idempotent if the row is already gone.
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Delete Job" })
      .first()
      .click();
    await page.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByRole("row", { name: jobText })).not.toBeVisible();
  });

  test("should save a job without a job url", async ({ page, cleanup }) => {
    const jobText = uniqueName("developer test title no url");
    await createNewJob(page, jobText, cleanup, { skipUrl: true });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(
      page.getByPlaceholder("Copy and paste job link here"),
    ).toHaveValue("");
  });

  test("should persist applied status and date applied after saving", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title applied");
    await createNewJob(page, jobText, cleanup, {
      beforeSave: async (page) => {
        await page.getByRole("radio", { name: "Applied", exact: true }).click();
      },
    });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(
      page.getByRole("radio", { name: "Applied", exact: true }),
    ).toBeChecked();
    await expect(page.getByLabel("Date Applied")).toContainText(
      format(new Date(), "PP"),
    );
  });

  test("should persist a typed salary range after saving", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title salary");
    const salary = "$185k - $210k";
    await createNewJob(page, jobText, cleanup, {
      beforeSave: async (page) => {
        await page.getByLabel("Salary Range").click();
        const input = page.getByPlaceholder("Create or Search Salary Range");
        await input.fill(salary);
        // Same target as the shared selectOrCreate helper: CommandEmpty splits
        // "Create: " and the typed text across two <p>s, so match the wrapper
        // by text rather than by an option role it does not have.
        await page.getByText(`Create: ${salary}`).click();
        await expect(input).not.toBeVisible({ timeout: 15000 });
      },
    });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByLabel("Salary Range")).toContainText(salary);
  });

  test("should persist selected workplace type after saving", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title workplace");
    await createNewJob(page, jobText, cleanup, {
      beforeSave: async (page) => {
        await page.getByRole("radio", { name: "Remote" }).click();
      },
    });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByRole("radio", { name: "Remote" })).toBeChecked();
  });

  test("should persist selected due date after saving", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title due date");
    const expectedDueDate = format(addDays(new Date(), 7), "PP");
    await createNewJob(page, jobText, cleanup, {
      beforeSave: async (page) => {
        await page.getByLabel("Due Date").click();
        await page.getByText("Select Preset").click();
        await page.getByRole("option", { name: "In a week" }).click();
      },
    });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByLabel("Due Date")).toContainText(expectedDueDate);
  });

  test("should add and persist a note on an existing job", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title note");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();

    await page.getByRole("button", { name: "New Note" }).click();
    const noteContainer = page
      .getByText("Add Note", { exact: true })
      .locator("..");
    await noteContainer
      .locator('[contenteditable="true"]')
      .fill("test note content");
    await noteContainer.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("test note content")).toBeVisible();
  });

  test("should show validation errors when required fields are missing", async ({
    page,
  }) => {
    // No cleanup needed: submission fails validation, so nothing is created.
    await page.getByRole("button", { name: "Add Job", exact: true }).click();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();

    await page.getByTestId("save-job-btn").click();

    await expect(page.getByText("Job title is required.")).toBeVisible();
    await expect(page.getByText("Company name is required.")).toBeVisible();
    await expect(page.getByText("Location is required.")).toBeVisible();
    await expect(page.getByText("Source is required.")).toBeVisible();
  });

  test("should change job status from the jobs table actions menu", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title status menu");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByTestId("job-actions-menu-btn")
      .first()
      .click();
    // Radix submenus open on hover; clicking the subtrigger can toggle it
    // shut mid-open, so hover to open then wait for the item.
    await page.getByRole("menuitem", { name: "Change status" }).hover();
    const interviewItem = page.getByRole("menuitem", { name: "Interview" });
    await expect(interviewItem).toBeVisible();
    await interviewItem.click();

    // Assert on the persistent status cell rather than the toast, which
    // auto-dismisses after 5s and can vanish before the poll under load.
    await expect(
      page.getByRole("row", { name: jobText }).getByText("Interview"),
    ).toBeVisible();
  });

  test("should reuse an existing company when creating a second job", async ({
    page,
    cleanup,
  }) => {
    const firstJobText = uniqueName("developer test title reuse first");
    const secondJobText = uniqueName("developer test title reuse second");
    const sharedCompany = `company ${firstJobText.replace(/\s+/g, "-")}`;

    await createNewJob(page, firstJobText, cleanup);
    await expect(
      page.getByRole("row", { name: firstJobText }).first(),
    ).toBeVisible();

    await createNewJob(page, secondJobText, cleanup, {
      company: sharedCompany,
    });
    await expect(
      page.getByRole("row", { name: secondJobText }).first(),
    ).toBeVisible();

    await expect(
      page.getByRole("row", { name: firstJobText }).getByText(sharedCompany),
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: secondJobText }).getByText(sharedCompany),
    ).toBeVisible();
  });

  test("should find a job via the jobs search box", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title searchable");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    const searchInput = page.getByPlaceholder("Search jobs...");
    await searchInput.fill(jobText);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await searchInput.fill(uniqueName("no such job matches this"));
    await expect(page.getByRole("row", { name: jobText })).not.toBeVisible();
  });

  test("should filter the jobs list by status", async ({ page, cleanup }) => {
    const jobText = uniqueName("developer test title filter");
    await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page.getByTestId("job-filter-button").click();
    await page.getByRole("checkbox", { name: "Rejected", exact: true }).check();
    await page.getByRole("button", { name: /^Show (\d+ )?jobs?$/ }).click();
    await expect(page).toHaveURL(/status=rejected/);
    await expect(page.getByRole("row", { name: jobText })).not.toBeVisible();

    await page.getByTestId("job-filter-button").click();
    await page.getByRole("checkbox", { name: "Rejected", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Draft", exact: true }).check();
    await page.getByRole("button", { name: /^Show (\d+ )?jobs?$/ }).click();
    await expect(page).toHaveURL(/status=draft/);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();
  });

  test("should navigate to job details from the actions menu", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title view details");
    const jobId = await createNewJob(page, jobText, cleanup);
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByTestId("job-actions-menu-btn")
      .first()
      .click();
    await page.getByRole("menuitem", { name: "View Details" }).click();

    await expect(page).toHaveURL(new RegExp(`/dashboard/myjobs/${jobId}$`));
    await expect(page.getByText(jobText).first()).toBeVisible();
  });

  test("should create title, company and location with the Enter key", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title enter create");
    const suffix = jobText.replace(/\s+/g, "-");
    await createNewJob(page, jobText, cleanup, { useEnterKey: true });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByLabel("Job Title")).toContainText(jobText);
    await expect(page.getByLabel("Company")).toContainText(`company ${suffix}`);
    await expect(page.getByLabel("Job Location")).toContainText(
      `location ${suffix}`,
    );
  });

  test("should select an existing company with the Enter key instead of duplicating it", async ({
    page,
    cleanup,
  }) => {
    const firstJobText = uniqueName("developer test title enter reuse first");
    const secondJobText = uniqueName("developer test title enter reuse second");
    const sharedCompany = `company ${firstJobText.replace(/\s+/g, "-")}`;

    await createNewJob(page, firstJobText, cleanup);
    await expect(
      page.getByRole("row", { name: firstJobText }).first(),
    ).toBeVisible();

    // The company already exists, so cmdk highlights it and Enter must select
    // rather than fall through to ComboBox's create branch.
    await createNewJob(page, secondJobText, cleanup, {
      company: sharedCompany,
      useEnterKey: true,
    });
    await expect(
      page.getByRole("row", { name: secondJobText }).first(),
    ).toBeVisible();

    await expect(
      page.getByRole("row", { name: secondJobText }).getByText(sharedCompany),
    ).toBeVisible();
  });

  test("should not create or submit when Enter is pressed on an empty combobox search", async ({
    page,
  }) => {
    // No cleanup needed: nothing should be created by this test.
    await page.getByRole("button", { name: "Add Job", exact: true }).click();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();

    await page.getByLabel("Job Title").click();
    const input = page.getByPlaceholder("Create or Search title");
    await input.click();
    await input.press("Enter");

    // The popover stays open and the dialog must not submit.
    await expect(input).toBeVisible();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();
    await expect(page.getByText("Job title is required.")).not.toBeVisible();
  });

  test("should add and persist a skill tag on a job", async ({
    page,
    cleanup,
  }) => {
    const jobText = uniqueName("developer test title tag");
    const tagText = uniqueName("skill tag");
    cleanup.tag(tagText);

    await createNewJob(page, jobText, cleanup, {
      beforeSave: async (page) => {
        await page
          .getByRole("combobox", { name: "Search or add a skill..." })
          .click();
        await page.getByPlaceholder("Type a skill...").fill(tagText);
        await page.getByText(`Create "${tagText}"`).click();
        // Wait for the create server action to resolve and the field to
        // update (the badge only renders once the tag id lands in form
        // state) before letting createNewJob click Save.
        await expect(page.getByText(tagText, { exact: true })).toBeVisible();
      },
    });
    await expect(page.getByRole("row", { name: jobText }).first()).toBeVisible();

    await page
      .getByRole("row", { name: jobText })
      .getByRole("button", { name: "Edit Job" })
      .first()
      .click();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();
    await expect(page.getByText(tagText, { exact: true })).toBeVisible();
  });
});

test.describe("Job pickers", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "Add Job", exact: true }).click();
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();
  });

  test("matches the displayed company suffix without offering a duplicate", async ({
    page,
    cleanup,
  }) => {
    const base = uniqueName("Northwind");
    const company = `${base} LLC`;
    cleanup.company(base);
    await selectOrCreate(page, "Company", "Create or Search company", company);

    await page.getByLabel("Company").click();
    const input = page.getByRole("combobox", { name: "Search company" });
    const option = page.getByRole("option", { name: company, exact: true });
    // A partial suffix can only match the displayed label, not the stored key.
    await input.fill(`${base} LL`);
    await expect(option).toBeVisible();
    await input.fill(company);
    await expect(option).toBeVisible();
    await expect(page.getByRole("option", { name: /^Create:/ })).toHaveCount(0);
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expect(page.getByLabel("Company")).toHaveText(company);
  });

  test("creates a title by keyboard alongside a partial match", async ({
    page,
    cleanup,
  }) => {
    const title = uniqueName("Designer");
    const partial = `Senior ${title}`;
    cleanup.title(partial);
    await selectOrCreate(page, "Job Title", "Create or Search title", partial);

    await page.getByLabel("Job Title").click();
    const input = page.getByRole("combobox", { name: "Search title" });
    await input.fill(title);
    await expect(page.getByRole("option", { name: partial })).toHaveAttribute("aria-selected", "true");
    await input.press("ArrowDown");
    await expect(page.getByRole("option", { name: `Create: ${title}` })).toHaveAttribute("aria-selected", "true");
    cleanup.title(title);
    await input.press("Enter");
    await expect(page.getByLabel("Job Title")).toHaveText(title, { timeout: 15000 });
  });

  test("Enter prefers an exact title over a newer partial match", async ({
    page,
    cleanup,
  }) => {
    const title = uniqueName("Analyst");
    const partial = `Lead ${title}`;
    for (const value of [title, partial]) {
      cleanup.title(value);
      await selectOrCreate(page, "Job Title", "Create or Search title", value);
    }

    await page.getByLabel("Job Title").click();
    const input = page.getByRole("combobox", { name: "Search title" });
    await input.fill(title);
    await expect(page.getByRole("option")).toHaveText([title, partial]);
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expect(page.getByLabel("Job Title")).toHaveText(title);
  });

  test("Escape resets the search and restores focus inside Add Job", async ({ page }) => {
    const trigger = page.getByLabel("Job Title");
    await trigger.click();
    const input = page.getByRole("combobox", { name: "Search title" });
    await input.fill("designer");
    await input.press("Escape");
    await expect(page.getByTestId("add-job-dialog-title")).toBeVisible();
    await expect(trigger).toBeFocused();
    await trigger.press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
  });

  test("arrow keys change the salary selection without submitting the job", async ({ page }) => {
    const trigger = page.getByLabel("Salary Range", { exact: true });
    await trigger.click();
    const input = page.getByRole("combobox", { name: "Search Salary Range" });
    const selected = page.getByRole("option", { selected: true });
    await expect(selected).toHaveText("Under 50,000");
    await input.press("ArrowDown");
    await expect(selected).toHaveText("50,000 - 60,000");
    await input.press("ArrowDown");
    await expect(selected).toHaveText("60,000 - 70,000");
    await input.press("ArrowUp");
    await expect(selected).toHaveText("50,000 - 60,000");
    await input.press("Enter");
    await expect(trigger).toHaveText("50,000 - 60,000");
    await expect(page.getByText("Job title is required.")).toBeHidden();
  });

  test("rejects an already selected skill despite casing and whitespace", async ({
    page,
    cleanup,
  }) => {
    const skill = uniqueName("Design");
    cleanup.tag(skill);
    const trigger = page.getByRole("combobox", { name: "Search or add a skill..." });
    await trigger.click();
    const input = page.getByPlaceholder("Type a skill...");
    await input.fill(skill);
    await page.getByText(`Create "${skill}"`).click();
    const badge = page.getByRole("button", { name: `Remove ${skill}` });
    await expect(badge).toBeVisible({ timeout: 15000 });

    await trigger.click();
    await input.fill(`  ${skill.toUpperCase()}  `);
    await expect(page.getByText("Already selected.")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);
    await input.press("Escape");
    await expect(badge).toHaveCount(1);
  });
});
