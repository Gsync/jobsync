import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProfileContainer from "@/components/profile/ProfileContainer";
import React from "react";
import { getDefaultResumeId, getResumeList } from "@/actions/profile.actions";
import { getCoverLetterList } from "@/actions/coverLetter.actions";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/actions/userSettings.actions", () => ({
  getUserSettings: vi.fn().mockResolvedValue({ success: false }),
}));

vi.mock("@/actions/profile.actions", () => ({
  getResumeList: vi.fn(() =>
    Promise.resolve({
      data: [],
      total: 0,
      success: true,
      message: "",
    }),
  ),
  getDefaultResumeId: vi.fn(() => Promise.resolve(null)),
  getDefaultContactInfo: vi.fn(() => Promise.resolve(null)),
}));

vi.mock("@/actions/coverLetter.actions", () => ({
  getCoverLetterList: vi.fn(() =>
    Promise.resolve({
      data: [],
      total: 0,
      success: true,
      message: "",
    }),
  ),
}));

describe("ProfileContainer Component", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await act(async () => {
      render(<ProfileContainer />);
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });
  it("should render the profile container component", () => {
    expect(screen.getByText(/profile/i)).toBeInTheDocument();
  });

  it("should open the create resume dialog upon clicking create resume button", async () => {
    const user = userEvent.setup();

    const newButton = screen.getByRole("button", {
      name: /new/i,
    });
    await user.click(newButton);

    const addResumeItem = await screen.findByText(/add new resume/i);
    await user.click(addResumeItem);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /create resume/i }),
    ).toBeInTheDocument();
  });
});

describe("ProfileContainer sorting", () => {
  const row = (id: string, title: string, day: number, jobs: number) => ({
    id,
    title,
    createdAt: new Date(2026, 0, day),
    updatedAt: new Date(2026, 0, 30 - day),
    _count: { Job: jobs, ResumeSections: 3 },
  });
  const reply = (data: unknown[], total = data.length) => ({
    data,
    total,
    success: true,
    message: "",
  });
  const resumes = [row("r1", "Beta", 1, 0), row("r2", "delta", 3, 5)];
  const letters = [row("c1", "Alpha", 4, 1), row("c2", "Gamma", 2, 2)];

  const titles = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((r) => /Alpha|Beta|Gamma|delta|Older|Newer/.exec(r.textContent!)![0]);
  const header = (name: string) => screen.getByRole("button", { name });

  const renderSorted = async () => {
    const user = userEvent.setup();
    render(<ProfileContainer />);
    await screen.findByText("Default");
    return user;
  };

  beforeEach(() => {
    vi.mocked(getResumeList).mockReset().mockResolvedValue(reply(resumes));
    vi.mocked(getCoverLetterList).mockReset().mockResolvedValue(reply(letters));
    vi.mocked(getDefaultResumeId).mockReset().mockResolvedValue("r1");
  });

  it("pins the default resume only while no column is sorted", async () => {
    const user = await renderSorted();
    expect(titles()).toEqual(["Beta", "Alpha", "delta", "Gamma"]);

    await user.click(header("Title"));
    expect(titles()).toEqual(["Alpha", "Beta", "delta", "Gamma"]);

    await user.click(header("Title"));
    expect(titles()).toEqual(["Gamma", "delta", "Beta", "Alpha"]);

    await user.click(header("Title"));
    expect(titles()).toEqual(["Beta", "Alpha", "delta", "Gamma"]);
  });

  it.each([
    ["Type", ["Alpha", "Gamma", "delta", "Beta"]],
    ["Created", ["Alpha", "delta", "Gamma", "Beta"]],
    ["Updated", ["Beta", "Gamma", "delta", "Alpha"]],
    ["Jobs", ["delta", "Gamma", "Alpha", "Beta"]],
  ])("merges both lists by %s", async (name, expected) => {
    const user = await renderSorted();

    await user.click(header(name));

    expect(titles()).toEqual(expected);
  });

  it("refetches from page 1 and keeps the sort when loading more", async () => {
    vi.mocked(getResumeList).mockResolvedValue(reply(resumes, 60));
    const user = await renderSorted();
    const sort = { field: "title", dir: "asc" };

    await user.click(header("Title"));
    expect(getResumeList).toHaveBeenLastCalledWith(1, 25, sort);

    await user.click(screen.getByRole("button", { name: "Load More" }));
    expect(getResumeList).toHaveBeenLastCalledWith(2, 25, sort);
  });

  it("ignores a late reply to an earlier sort", async () => {
    const user = await renderSorted();
    let replyLate!: (value: unknown) => void;
    vi.mocked(getResumeList)
      .mockReturnValueOnce(new Promise((resolve) => (replyLate = resolve)))
      .mockResolvedValueOnce(reply([row("r3", "Newer", 1, 0)]));

    await user.click(header("Title"));
    await user.click(header("Created"));
    expect(titles()).toContain("Newer");

    await act(async () => replyLate(reply([row("r4", "Older", 1, 0)])));
    expect(titles()).toContain("Newer");
    expect(titles()).not.toContain("Older");
  });
});
