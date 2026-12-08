import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WeeklyBarChartToggle from "@/components/dashboard/WeeklyBarChartToggle";
import { APP_CONSTANTS } from "@/lib/constants";

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("@nivo/bar", () => ({
  ResponsiveBar: (props: any) => (
    <div data-testid="bar-chart">
      <span data-testid="bar-count">{props.data.length}</span>
      <span data-testid="bottom-ticks">
        {(props.axisBottom.tickValues ?? props.data.map((d: any) => d.day))
          .map((day: string) => props.axisBottom.format?.(day) ?? day)
          .join("|")}
      </span>
      <span data-testid="totals">
        {[0, 1.25].map((total) => props.valueFormat(total)).join("|")}
      </span>
    </div>
  ),
}));

// jsdom has no matchMedia; the component reads it for the small-screen check
function stubScreen(small: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: small,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

const days = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    day: `Mon, Jan ${i + 1}`,
    value: i,
  }));

const charts = (count: number) => [
  {
    label: "Jobs",
    data: days(count),
    keys: ["value"],
    axisLeftLegend: "JOBS APPLIED",
  },
  {
    label: "Activities",
    data: days(count).map(({ day }) => ({ day })),
    keys: [],
    groupMode: "stacked" as const,
    axisLeftLegend: "TIME SPENT (Hours)",
    totalHours: 16.5,
  },
];

const ranges = [
  { label: "7d", title: "Weekly", charts: charts(7) },
  { label: "30d", title: "Monthly", charts: charts(30) },
];

describe("WeeklyBarChartToggle", () => {
  const user = userEvent.setup();

  beforeEach(() => {
    localStorage.clear();
    stubScreen(false);
  });

  it("shows the 7-day range by default", () => {
    render(<WeeklyBarChartToggle ranges={ranges} />);

    expect(
      screen.getByRole("heading", { name: "Weekly Jobs" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("bar-count")).toHaveTextContent("7");
  });

  it("switches to 30 days, labelling every fifth day back from today", async () => {
    render(<WeeklyBarChartToggle ranges={ranges} />);

    await user.click(screen.getByRole("button", { name: "30d" }));

    expect(
      screen.getByRole("heading", { name: "Monthly Jobs" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("bar-count")).toHaveTextContent("30");
    expect(screen.getByTestId("bottom-ticks")).toHaveTextContent(
      "Jan 5|Jan 10|Jan 15|Jan 20|Jan 25|Jan 30",
    );
  });

  it("shows the period's job count next to the title", async () => {
    render(<WeeklyBarChartToggle ranges={ranges} />);

    // days(7) holds 0..6 jobs a day
    expect(screen.getByText("21 jobs")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "30d" }));

    expect(screen.getByText("435 jobs")).toBeInTheDocument();
  });

  it("says job, not jobs, for a single job", () => {
    const single = [
      {
        label: "7d",
        title: "Weekly",
        charts: [{ ...charts(7)[0], data: [{ day: "Mon, Jan 1", value: 1 }] }],
      },
    ];

    render(<WeeklyBarChartToggle ranges={single} />);

    expect(screen.getByText("1 job")).toBeInTheDocument();
  });

  it("shows the precomputed hours total on the Activities chart", async () => {
    render(<WeeklyBarChartToggle ranges={ranges} />);

    await user.click(screen.getByRole("button", { name: "Activities" }));

    expect(screen.getByText("16.5 hrs")).toBeInTheDocument();
  });

  it("leaves an empty day's activity total blank", async () => {
    render(<WeeklyBarChartToggle ranges={ranges} />);

    await user.click(screen.getByRole("button", { name: "Activities" }));

    expect(screen.getByTestId("totals").textContent).toBe("|1.3");
  });

  it("remembers the chosen range", async () => {
    const { unmount } = render(<WeeklyBarChartToggle ranges={ranges} />);
    await user.click(screen.getByRole("button", { name: "30d" }));
    unmount();

    render(<WeeklyBarChartToggle ranges={ranges} />);

    expect(
      screen.getByRole("heading", { name: "Monthly Jobs" }),
    ).toBeInTheDocument();
  });

  it("hides the range toggle and shows 7 days on a small screen", () => {
    localStorage.setItem(
      APP_CONSTANTS.DASHBOARD_WEEKLY_CHART_RANGE_STORAGE_KEY,
      JSON.stringify("30d"),
    );
    stubScreen(true);

    render(<WeeklyBarChartToggle ranges={ranges} />);

    expect(
      screen.queryByTestId("weekly-chart-range-toggle-group"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Weekly Jobs" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("bar-count")).toHaveTextContent("7");
  });
});
