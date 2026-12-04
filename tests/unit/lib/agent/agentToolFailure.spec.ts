import { toolFailure } from "@/lib/agent/turn/toolFailure";

describe("toolFailure", () => {
  it.each([
    ["a validation error", { created: false, validationError: "bad date" }, "bad date"],
    ["an error", { items: [], error: "Saving failed" }, "Saving failed"],
    ["a failed save", { status: "ok", saved: false, saveError: "no row" }, "no row"],
    ["a failed generation", { status: "generation_failed", reason: "busy now", busy: true }, "busy now"],
    ["an unreadable source", { status: "unreadable", reason: "too short" }, "too short"],
    [
      "unsaved questions",
      { items: [{ status: "saved" }, { status: "failed" }, { status: "invalid" }] },
      "2 of 3 questions were not saved",
    ],
  ])("is the text of %s", (_name, output, expected) => {
    expect(toolFailure(output)).toBe(expected);
  });

  it.each([
    ["a created job", { created: true }],
    ["a duplicate", { created: false, duplicateOf: {} }],
    ["no job", { status: "no_job" }],
    ["no resumes", { status: "no_resumes" }],
    ["no description", { status: "no_description" }],
    ["a picker", { status: "needs_selection" }],
    ["a held question", { items: [{ status: "similar" }] }],
    ["nothing", undefined],
    ["text", "text"],
    ["items that are not a list", { items: "x" }],
  ])("is undefined for %s", (_name, output) => {
    expect(toolFailure(output)).toBeUndefined();
  });
});
