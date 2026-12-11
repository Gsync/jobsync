import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RecentActivitiesCard } from "@/components/dashboard/RecentActivitiesCard";
import { useActivity } from "@/context/ActivityContext";

vi.mock("@/context/ActivityContext", () => ({
  useActivity: vi.fn(),
}));

describe("RecentActivitiesCard - Start Activity", () => {
  const user = userEvent.setup();
  const mockStartActivity = vi.fn();
  const mockStopActivity = vi.fn();

  const activities = [
    {
      id: "activity-1",
      activityName: "Resume Review",
      startTime: new Date("2026-07-01T09:30:00"),
      duration: 30,
      breakMinutes: 0,
      description: null,
      activityType: { label: "Job Search" },
      task: null,
    },
  ];

  const emptySummary = {
    totalMinutes: 0,
    priorMinutes: 0,
    sessions: 0,
    breakMinutes: 0,
    byType: [],
    longestActivityId: null,
  };

  const renderComponent = () => {
    render(
      <RecentActivitiesCard
        activities={activities}
        summary={emptySummary}
        today="2026-07-01"
      />,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts the activity directly when nothing is currently in progress", async () => {
    (useActivity as any).mockReturnValue({
      currentActivity: undefined,
      startActivity: mockStartActivity,
      stopActivity: mockStopActivity,
    });

    renderComponent();

    await user.click(screen.getByRole("button", { name: "Resume Resume Review" }));

    expect(mockStartActivity).toHaveBeenCalledWith("activity-1");
    expect(mockStopActivity).not.toHaveBeenCalled();
  });

  it("shows a confirm dialog naming the running activity instead of starting immediately", async () => {
    (useActivity as any).mockReturnValue({
      currentActivity: { id: "current-1", activityName: "Deep Work" },
      startActivity: mockStartActivity,
      stopActivity: mockStopActivity,
    });

    renderComponent();

    await user.click(screen.getByRole("button", { name: "Resume Resume Review" }));

    expect(mockStartActivity).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/"Deep Work" is currently in progress/i)
    ).toBeInTheDocument();
  });

  it("stops the running activity then starts the new one on confirm", async () => {
    (useActivity as any).mockReturnValue({
      currentActivity: { id: "current-1", activityName: "Deep Work" },
      startActivity: mockStartActivity,
      stopActivity: mockStopActivity,
    });

    renderComponent();

    await user.click(screen.getByRole("button", { name: "Resume Resume Review" }));

    const confirmButton = await screen.findByRole("button", {
      name: "Stop & Start",
    });
    await user.click(confirmButton);

    await waitFor(() => {
      expect(mockStopActivity).toHaveBeenCalledTimes(1);
      expect(mockStartActivity).toHaveBeenCalledWith("activity-1");
    });
  });
});

describe("RecentActivitiesCard - summary and timeline", () => {
  const summary = {
    totalMinutes: 860,
    priorMinutes: 700,
    sessions: 11,
    breakMinutes: 40,
    byType: [
      { label: "Interview Prep", minutes: 280 },
      { label: "Job Search", minutes: 250 },
      { label: "Learning", minutes: 205 },
      { label: "Networking", minutes: 100 },
      { label: "Admin", minutes: 25 },
    ],
    longestActivityId: null,
  };
  const activity = {
    id: "a1",
    activityName: "Inbox",
    startTime: new Date("2026-12-10T09:05:00"),
    duration: 25,
    breakMinutes: 0,
    description: null,
    activityType: { label: "Admin" },
    task: null,
  };

  beforeEach(() => {
    (useActivity as any).mockReturnValue({ startActivity: vi.fn() });
  });

  it("shows the week tiles and merges types past the top four into Other", () => {
    render(
      <RecentActivitiesCard activities={[]} summary={summary} today="2026-12-10" />,
    );

    for (const text of [
      "14h 20m",
      "+2h 40m vs last week",
      "11",
      "Avg 1h 18m · 40m on breaks",
      "Interview Prep",
      "4h 40m · 33% of the week",
      "Other 25m",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText(/Admin/)).not.toBeInTheDocument();
  });

  it("handles a week with no minutes", () => {
    const { container } = render(
      <RecentActivitiesCard
        activities={[]}
        summary={{
          totalMinutes: 0,
          priorMinutes: 0,
          sessions: 0,
          breakMinutes: 0,
          byType: [],
          longestActivityId: null,
        }}
        today="2026-12-10"
      />,
    );

    expect(screen.getByText("0m")).toBeInTheDocument();
    expect(screen.getByText("No recent activities")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Week split/ })).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("NaN");
  });

  it("names no top type when every session logged zero minutes", () => {
    const { container } = render(
      <RecentActivitiesCard
        activities={[]}
        summary={{
          ...summary,
          totalMinutes: 0,
          sessions: 2,
          byType: [{ label: "Job Search", minutes: 0 }],
        }}
        today="2026-12-10"
      />,
    );

    expect(screen.getByText("–")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Week split/ })).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("NaN");
  });

  it("groups by start day and greys a type outside the top four", () => {
    render(
      <RecentActivitiesCard
        activities={[activity]}
        summary={summary}
        today="2026-12-10"
      />,
    );

    expect(screen.getByText("Today, Thu Dec 10")).toBeInTheDocument();
    expect(screen.getByText("1 session · 25m")).toBeInTheDocument();
    expect(screen.getByText("9:05 AM")).toBeInTheDocument();
    expect(screen.getByText("Admin")).toHaveClass("bg-slate-100", "dark:bg-slate-800");
  });

  it("links to the activities list and the add form", () => {
    render(
      <RecentActivitiesCard activities={[]} summary={summary} today="2026-12-10" />,
    );

    expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute(
      "href",
      "/dashboard/activities",
    );
    expect(screen.getByRole("link", { name: "Log an activity" })).toHaveAttribute(
      "href",
      "/dashboard/activities?add-activity=true",
    );
  });
});
