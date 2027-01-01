import React from "react";
import JobDetails from "@/components/myjobs/JobDetails";
import { JobResponse, Tag } from "@/models/job.model";
import { render, screen, act, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// The active tab lives in the URL, so a click only calls router.replace —
// what the user sees next comes from the re-render with the new params.
const router = {
  back: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
};
let searchParams = new URLSearchParams();
const onTab = (tab: string) => {
  searchParams = new URLSearchParams(`tab=${tab}`);
};

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
  usePathname: () => "/dashboard/myjobs/job-1",
}));

const chat = {
  open: vi.fn(),
  clear: vi.fn().mockResolvedValue(undefined),
  sendMessage: vi.fn(),
  approvalPending: false,
  quiz: { atRisk: false },
};

vi.mock("@/components/agent/AgentChatProvider", () => ({
  useAgentChat: () => chat,
}));

vi.mock("@/components/myjobs/NotesSection", () => ({
  NotesSection: () => <div data-testid="notes-section" />,
}));

vi.mock("@/components/TipTapContentViewer", () => ({
  TipTapContentViewer: () => null,
}));

vi.mock("@/components/automations/MatchDetails", () => ({
  MatchDetails: () => <div data-testid="match-details" />,
}));

vi.mock("@/components/profile/DownloadFileButton", () => ({
  DownloadFileButton: () => null,
}));

vi.mock("@/actions/contact.actions", () => ({
  getAllContacts: vi.fn().mockResolvedValue([]),
  getJobContacts: vi.fn().mockResolvedValue([]),
  addJobContact: vi.fn(),
  removeJobContact: vi.fn(),
  createContact: vi.fn(),
  updateContact: vi.fn(),
}));

vi.mock("@/actions/contactRole.actions", () => ({
  getAllContactRoles: vi.fn().mockResolvedValue([]),
  createContactRole: vi.fn(),
}));

vi.mock("@/components/CircularScore", () => ({
  CircularScore: ({ score }: { score: number }) => (
    <div data-testid="circular-score">{score}%</div>
  ),
}));

vi.mock("@/actions/jobStage.actions", () => ({
  getJobStages: vi.fn().mockResolvedValue([]),
  setPrepQuestionAsked: vi.fn(),
  removeStagePrepQuestion: vi.fn(),
  unlinkStageInterviewer: vi.fn(),
  setStageNotes: vi.fn(),
  addJobStage: vi.fn(),
  updateJobStage: vi.fn(),
}));

const makeStage = (id: string, label: string, over: any = {}) => ({
  id,
  jobId: "job-1",
  stageTypeId: `t-${id}`,
  occurredAt: new Date(2026, 8, 3),
  isCurrent: false,
  outcome: null,
  notes: null,
  durationMins: null,
  format: null,
  location: null,
  createdAt: new Date(2026, 8, 1),
  updatedAt: new Date(2026, 8, 1),
  StageType: {
    id: `t-${id}`,
    label,
    value: label.toLowerCase(),
    statusId: "s1",
    sortOrder: 0,
    Status: { id: "s1", label, value: "applied" },
  },
  interviewers: [],
  prepQuestions: [],
  ...over,
});

const stageA = makeStage("stage-a", "Applied", {
  occurredAt: new Date(2026, 8, 1),
});
const stageB = makeStage("stage-b", "Interview", { isCurrent: true });

const baseProps = {
  jobStatuses: [],
  companies: [],
  titles: [],
  locations: [],
  sources: [],
  tags: [],
  stageTypes: [],
};

const makeJob = (overrides: Partial<JobResponse> = {}): JobResponse => ({
  id: "job-1",
  userId: "user-1",
  JobTitle: {
    id: "t1",
    label: "Frontend Developer",
    value: "frontend developer",
    createdBy: "user-1",
  },
  Company: {
    id: "c1",
    label: "Acme Corp",
    value: "acme corp",
    createdBy: "user-1",
  },
  Status: { id: "s1", label: "Applied", value: "applied" },
  Location: { id: "l1", label: "Remote", value: "remote", createdBy: "user-1" },
  JobSource: {
    id: "src1",
    label: "LinkedIn",
    value: "linkedin",
    createdBy: "user-1",
  },
  jobType: "FT",
  createdAt: new Date("2025-01-01"),
  appliedDate: new Date("2025-01-15"),
  dueDate: new Date("2099-12-31"), // far future — not expired
  salaryRange: "100,000 - 110,000",
  description: "<p>Job description</p>",
  jobUrl: "",
  applied: true,
  tags: [],
  ...overrides,
});

describe("JobDetails – skill badges", () => {
  it("renders skill badges for all tags on the job", () => {
    const tags: Tag[] = [
      { id: "tag-1", label: "React", value: "react", createdBy: "user-1" },
      {
        id: "tag-2",
        label: "TypeScript",
        value: "typescript",
        createdBy: "user-1",
      },
      { id: "tag-3", label: "Node.js", value: "node.js", createdBy: "user-1" },
    ];
    render(<JobDetails {...baseProps} job={makeJob({ tags })} />);

    expect(screen.getByText("React")).toBeInTheDocument();
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.getByText("Node.js")).toBeInTheDocument();
  });

  it("renders no tag badges when the job has no tags", () => {
    render(<JobDetails {...baseProps} job={makeJob({ tags: [] })} />);

    // Verify tag area is simply absent; badges for these labels shouldn't exist
    expect(screen.queryByText("React")).not.toBeInTheDocument();
    expect(screen.queryByText("TypeScript")).not.toBeInTheDocument();
  });

  it("renders no tag badges when tags property is undefined", () => {
    const job = makeJob();
    delete job.tags;
    render(<JobDetails {...baseProps} job={job} />);

    // Should render without crashing and show no skill badges
    expect(screen.getByText("Frontend Developer")).toBeInTheDocument();
  });

  it("renders a single skill badge correctly", () => {
    const tags: Tag[] = [
      { id: "tag-1", label: "GraphQL", value: "graphql", createdBy: "user-1" },
    ];
    render(<JobDetails {...baseProps} job={makeJob({ tags })} />);

    expect(screen.getByText("GraphQL")).toBeInTheDocument();
  });

  it("renders each tag label exactly once", () => {
    const tags: Tag[] = [
      { id: "tag-1", label: "React", value: "react", createdBy: "user-1" },
      { id: "tag-2", label: "Vue", value: "vue", createdBy: "user-1" },
    ];
    render(<JobDetails {...baseProps} job={makeJob({ tags })} />);

    // getAllByText returns an array; each label should appear exactly once in the badge area
    expect(screen.getAllByText("React")).toHaveLength(1);
    expect(screen.getAllByText("Vue")).toHaveLength(1);
  });
});

describe("JobDetails – salary range", () => {
  it("renders the salary range in the summary card", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByText(/100,000 - 110,000/)).toBeInTheDocument();
  });

  it("renders a free-text salary verbatim", () => {
    render(
      <JobDetails {...baseProps} job={makeJob({ salaryRange: "$190k – $220k" })} />
    );

    expect(screen.getByText(/\$190k – \$220k/)).toBeInTheDocument();
  });

  it("renders no salary segment when the job has none", () => {
    const { container } = render(
      <JobDetails {...baseProps} job={makeJob({ salaryRange: null })} />
    );

    expect(container.textContent).not.toContain("100,000 - 110,000");
    expect(screen.getByText("Frontend Developer")).toBeInTheDocument();
  });
});

describe("JobDetails – linked resume", () => {
  it("links to a built resume that has no uploaded file", () => {
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({
          resumeId: "resume-1",
          Resume: { id: "resume-1", title: "Senior Engineer Resume" },
        })}
      />
    );

    expect(
      screen.getByRole("link", { name: /Senior Engineer Resume/ })
    ).toHaveAttribute("href", "/dashboard/profile/resume/resume-1");
  });
});

describe("JobDetails – match data display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.clear.mockResolvedValue(undefined);
    searchParams = new URLSearchParams();
  });

  // The score sits in the summary card, the analysis behind the AI Match tab.
  it("shows the match analysis on the AI Match tab when the job has matchData", () => {
    onTab("match");
    const matchData = JSON.stringify({
      matchScore: 85,
      summary: "Good match",
    });
    render(<JobDetails {...baseProps} job={makeJob({ matchScore: 85, matchData })} />);

    expect(screen.getByText("85%")).toBeInTheDocument();
    expect(screen.getByTestId("match-details")).toBeInTheDocument();
  });

  it("shows the empty state on the AI Match tab when the job has no matchData", () => {
    onTab("match");
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByText(/no match analysis yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId("match-details")).not.toBeInTheDocument();
  });

  it("shows the saved match score from the job prop", () => {
    onTab("match");
    render(
      <JobDetails
        job={makeJob({
          matchScore: 72,
          matchData: JSON.stringify({
            matchScore: 72,
            recommendation: "good match",
            body: "## Summary",
          }),
        })}
        {...baseProps}
      />,
    );
    expect(screen.getByTestId("circular-score")).toHaveTextContent("72%");
    expect(screen.getByTestId("match-details")).toBeInTheDocument();
  });

  // Automation saves outside the LLM top-K hold only a keyword pre-rank.
  it("treats an un-analyzed automation job as not matched", () => {
    onTab("match");
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({
          matchScore: 28,
          matchData: JSON.stringify({ prerankScore: 0.29, analyzed: false }),
        })}
      />,
    );

    expect(screen.queryByTestId("circular-score")).not.toBeInTheDocument();
    expect(screen.getByText("Not matched")).toBeInTheDocument();
    expect(screen.getByText(/no match analysis yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId("match-details")).not.toBeInTheDocument();
  });
});

// The status is derived from the current stage, so it must be read from the
// stage list the timeline already refetches — a mirrored copy went stale on
// every stage add, edit and delete, and seeded Edit Job with the old status.
describe("JobDetails – status from the current stage", () => {
  const statusBadge = () =>
    within(screen.getByText("Status").parentElement!).getAllByText(
      /Applied|Interview/,
    )[0];

  it("shows the current stage's status, not the one on the job prop", () => {
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({ stages: [stageA, stageB] })}
      />,
    );

    expect(statusBadge()).toHaveTextContent("Interview");
  });

  it("keeps the job's own status when the job has no stages", () => {
    render(<JobDetails {...baseProps} job={makeJob({ stages: [] })} />);

    expect(statusBadge()).toHaveTextContent("Applied");
  });
});

describe("JobDetails – tabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.approvalPending = false;
    searchParams = new URLSearchParams();
  });

  // The bar must not shift between jobs, so all six are always present.
  it("renders all six tabs regardless of what the job has", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByRole("tab", { name: /description/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /ai match/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /timeline/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /cover letter/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /notes/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Contacts" })).toBeInTheDocument();
  });

  it("renders a Timeline tab right after Description, with a stage count", () => {
    render(
      <JobDetails {...baseProps} job={makeJob({ stages: [stageA, stageB] })} />,
    );

    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    const descriptionAt = tabs.findIndex((t) => t?.startsWith("Description"));
    const timelineAt = tabs.findIndex((t) => t?.startsWith("Timeline"));

    expect(timelineAt).toBe(descriptionAt + 1);
    expect(screen.getByRole("tab", { name: /Timeline/ })).toHaveTextContent("2");
  });

  it("shows an empty state for a job with no stages, keeping its status visible", () => {
    onTab("timeline");
    render(<JobDetails {...baseProps} job={makeJob({ stages: [] })} />);

    expect(screen.getByText(/No stages recorded/i)).toBeInTheDocument();
    expect(screen.getByTestId("timeline-add-stage-btn")).toBeInTheDocument();
  });

  // Escape first: an open Radix menu is modal, so the second trigger would
  // sit under a pointer-events:none layer.
  it("keeps only one status control, in the Update Status menu", async () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    await userEvent.click(screen.getByTestId("job-details-actions-menu-btn"));
    expect(screen.queryByRole("menuitem", { name: /Change status/ })).toBeNull();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(screen.getByTestId("update-status-menu-btn"));
    expect(
      screen.getByRole("menuitem", { name: /Change status/ }),
    ).toBeInTheDocument();
  });

  it("opens on the Description tab", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByRole("tab", { name: /description/i })).toHaveAttribute(
      "data-state",
      "active",
    );
  });

  it("puts the picked tab in the URL so a refresh lands on it", async () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    await userEvent.click(screen.getByRole("tab", { name: /ai match/i }));
    expect(router.replace).toHaveBeenCalledWith("?tab=match", { scroll: false });
  });

  // It stays mounted on every tab so the ⋮ → Add a Note trigger and the count
  // badge keep working; the panel's own inactive state is what hides it.
  it("keeps the notes section mounted while another tab is showing", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByTestId("notes-section")).toBeInTheDocument();
    expect(
      screen.getByTestId("notes-section").closest("[data-state]"),
    ).toHaveAttribute("data-state", "inactive");
  });

  it("shows the cover letter empty state when the job has no letter", () => {
    onTab("letter");
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByText(/no cover letter yet/i)).toBeInTheDocument();
  });

  it("renders the linked letter on the Cover Letter tab", () => {
    onTab("letter");
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({
          coverLetterId: "cl-1",
          CoverLetter: {
            id: "cl-1",
            title: "Frontend Developer – Acme Corp",
            content: "<p>Dear Hiring Team,</p>",
          },
        })}
      />,
    );

    expect(
      screen.getByText("Frontend Developer – Acme Corp", { exact: false }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no cover letter yet/i)).not.toBeInTheDocument();
  });
});

describe("JobDetails – AI Match", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.clear.mockResolvedValue(undefined);
    searchParams = new URLSearchParams();
  });

  it("opens the chat and asks for a match when AI Match is clicked", async () => {
    chat.approvalPending = false;
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await userEvent.click(screen.getByRole("button", { name: /ai match/i }));
    await act(async () => {});
    expect(chat.open).toHaveBeenCalled();
    expect(chat.clear).toHaveBeenCalled();
    const sent = chat.sendMessage.mock.calls[0][0];
    expect(sent.parts[0].text).toMatch(/match/i);
    expect(sent.parts[1].data.toolName).toBe("match_job");
  });

  it("sends the held match once a pending approval is cleared", async () => {
    chat.approvalPending = true;
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await userEvent.click(screen.getByRole("button", { name: /ai match/i }));
    await userEvent.click(screen.getByRole("button", { name: /clear and continue/i }));
    await act(async () => {});
    const sent = chat.sendMessage.mock.calls[0][0];
    expect(sent.parts[1].data.toolName).toBe("match_job");
  });

  // The panel opens first so a failed clear cannot leave the button dead, and
  // the match still goes out.
  it("still asks for the match when clearing the conversation fails", async () => {
    chat.approvalPending = false;
    chat.clear.mockRejectedValueOnce(new Error("offline"));
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await userEvent.click(screen.getByRole("button", { name: /ai match/i }));
    await act(async () => {});
    expect(chat.open).toHaveBeenCalled();
    expect(chat.sendMessage).toHaveBeenCalled();
  });

  it("asks before clearing a conversation with a pending approval", async () => {
    chat.approvalPending = true;
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await userEvent.click(screen.getByRole("button", { name: /ai match/i }));
    expect(
      screen.getByText(/clear the assistant conversation/i),
    ).toBeInTheDocument();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });
});

describe("JobDetails – unfinished quiz", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.clear.mockResolvedValue(undefined);
    chat.approvalPending = false;
    chat.quiz = { atRisk: true };
    searchParams = new URLSearchParams();
  });
  afterEach(() => {
    chat.quiz = { atRisk: false };
  });

  const warning = /unfinished or has missed questions/i;
  const press = async (name: RegExp) => {
    await userEvent.click(screen.getByRole("button", { name }));
    await act(async () => {});
  };

  it.each([/ai match/i, /cover letter/i])("warns before %s clears it", async (name) => {
    render(<JobDetails job={makeJob({ descriptionCompleteness: "full" })} {...baseProps} />);
    await userEvent.click(screen.getAllByRole("button", { name })[0]);
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(chat.clear).not.toHaveBeenCalled();
    await press(/clear and continue/i);
    expect(chat.sendMessage).toHaveBeenCalled();
  });

  it("sends and clears nothing on cancel", async () => {
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await press(/ai match/i);
    await press(/^cancel$/i);
    expect(chat.clear).not.toHaveBeenCalled();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it("keeps the approval wording when a job is waiting", async () => {
    chat.approvalPending = true;
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await press(/ai match/i);
    expect(screen.getByText(/waiting for your approval/i)).toBeInTheDocument();
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });

  it("does not warn with nothing to lose", async () => {
    chat.quiz = { atRisk: false };
    render(<JobDetails job={makeJob()} {...baseProps} />);
    await press(/ai match/i);
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(chat.sendMessage).toHaveBeenCalled();
  });
});

describe("JobDetails cover letter action", () => {
  beforeEach(() => {
    chat.approvalPending = false;
    vi.clearAllMocks();
    searchParams = new URLSearchParams();
  });

  it("stays enabled when no resume is linked", () => {
    render(<JobDetails {...baseProps} job={makeJob({ resumeId: undefined })} />);
    expect(screen.getByTestId("generate-cover-letter-btn")).toBeEnabled();
  });

  it("disables the action for a title-only description", () => {
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({
          resumeId: "resume-1",
          descriptionCompleteness: "title-only",
        })}
      />,
    );
    expect(screen.getByTestId("generate-cover-letter-btn")).toBeDisabled();
  });

  it("enables the action for a real description", () => {
    render(
      <JobDetails {...baseProps} job={makeJob({ resumeId: "resume-1" })} />,
    );
    expect(screen.getByTestId("generate-cover-letter-btn")).toBeEnabled();
  });

  it("opens the chat and asks for a letter naming the job", async () => {
    render(
      <JobDetails {...baseProps} job={makeJob({ resumeId: "resume-1" })} />,
    );
    await userEvent.click(screen.getByTestId("generate-cover-letter-btn"));
    expect(chat.open).toHaveBeenCalled();
    await waitFor(() => expect(chat.sendMessage).toHaveBeenCalled());
    const sent = chat.sendMessage.mock.calls[0][0];
    expect(sent.parts[0].text).toMatch(/cover letter/i);
    expect(sent.parts[0].text).toContain("Frontend Developer");
    expect(sent.parts[0].text).toContain("Acme Corp");
    expect(sent.parts[1].data.toolName).toBe("generate_cover_letter");
  });

  it("asks before clearing a conversation with a pending approval", async () => {
    chat.approvalPending = true;
    render(
      <JobDetails {...baseProps} job={makeJob({ resumeId: "resume-1" })} />,
    );
    await userEvent.click(screen.getByTestId("generate-cover-letter-btn"));
    expect(
      screen.getByText(/clear the assistant conversation/i),
    ).toBeInTheDocument();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  // Derived from the server prop, not local state: the chat saves the letter
  // server-side and fires router.refresh().
  it("labels the action Regenerate when a letter is already linked", () => {
    render(
      <JobDetails
        {...baseProps}
        job={makeJob({ resumeId: "resume-1", coverLetterId: "cl-1" })}
      />,
    );
    expect(screen.getByTestId("generate-cover-letter-btn")).toHaveTextContent(
      /regenerate/i,
    );
  });
});

describe("JobDetails – auto-match from the jobs list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.approvalPending = false;
    chat.clear.mockResolvedValue(undefined);
    searchParams = new URLSearchParams();
  });

  it("runs the match and drops the flag when arriving with ?match=1", async () => {
    searchParams = new URLSearchParams("tab=match&match=1");
    render(<JobDetails {...baseProps} job={makeJob()} />);
    await act(async () => {});

    expect(chat.open).toHaveBeenCalled();
    const sent = chat.sendMessage.mock.calls[0][0];
    expect(sent.parts[0].text).toMatch(/match/i);
    expect(sent.parts[1].data.toolName).toBe("match_job");
    expect(router.replace).toHaveBeenCalledWith("?tab=match", { scroll: false });
  });

  it("runs no match when the flag is absent", async () => {
    searchParams = new URLSearchParams("tab=match");
    render(<JobDetails {...baseProps} job={makeJob()} />);
    await act(async () => {});

    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  // The chat refreshes the route once the match is saved; a second run would
  // burn another LLM call and overwrite the result.
  it("runs the match only once across re-renders", async () => {
    searchParams = new URLSearchParams("tab=match&match=1");
    const { rerender } = render(<JobDetails {...baseProps} job={makeJob()} />);
    await act(async () => {});
    rerender(<JobDetails {...baseProps} job={makeJob({ matchScore: 80 })} />);
    await act(async () => {});

    expect(chat.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("asks before clearing a conversation with a pending approval", async () => {
    chat.approvalPending = true;
    searchParams = new URLSearchParams("tab=match&match=1");
    render(<JobDetails {...baseProps} job={makeJob()} />);
    await act(async () => {});

    expect(
      screen.getByText(/clear the assistant conversation/i),
    ).toBeInTheDocument();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });
});

describe("JobDetails – company link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.approvalPending = false;
    searchParams = new URLSearchParams();
  });

  it("links the company in the header to its details page", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(screen.getByRole("link", { name: "Acme Corp" })).toHaveAttribute(
      "href",
      "/dashboard/admin/companies/c1",
    );
  });

  it("keeps the dot-separated subtitle reading the same", () => {
    render(<JobDetails {...baseProps} job={makeJob()} />);

    expect(
      screen.getByRole("link", { name: "Acme Corp" }).parentElement,
    ).toHaveTextContent("Acme Corp · Remote · Full-time");
  });
});
