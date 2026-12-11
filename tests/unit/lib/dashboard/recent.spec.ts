import {
  activityDetail,
  countPipeline,
  dayLabel,
  formatMinutes,
  groupByDay,
  summarizeWeek,
} from "@/lib/dashboard/recent";

const today = new Date("2026-12-10T12:00:00");
const base = {
  id: "a",
  activityName: "x",
  startTime: today,
  duration: 60,
  breakMinutes: 0,
  description: null,
  activityType: null,
  task: null,
};

describe("dashboard recent helpers", () => {
  it("formats minutes", () => {
    expect([0, 40, 90, 125, 245].map(formatMinutes)).toEqual([
      "0m",
      "40m",
      "1h 30m",
      "2h 05m",
      "4h 05m",
    ]);
  });

  it("labels days", () => {
    expect(dayLabel(new Date("2026-12-10T01:00"), today)).toBe("Today, Thu Dec 10");
    expect(dayLabel(new Date("2026-12-09T23:00"), today)).toBe("Yesterday, Wed Dec 9");
    expect(dayLabel(new Date("2026-12-08T09:00"), today)).toBe("Tue, Dec 8");
    expect(dayLabel(new Date("2025-12-08T09:00"), today)).toBe("Mon, Dec 8, 2025");
  });

  it("groups by day in input order, with undated items under No date", () => {
    const dates = [today, today, null];
    expect(groupByDay(dates, (date) => date, today)).toEqual([
      { label: "Today, Thu Dec 10", items: [today, today] },
      { label: "No date", items: [null] },
    ]);
  });

  it("summarizes an empty week", () => {
    expect(summarizeWeek([], [])).toEqual({
      totalMinutes: 0,
      priorMinutes: 0,
      sessions: 0,
      breakMinutes: 0,
      byType: [],
      longestActivityId: null,
    });
  });

  it("summarizes sessions, types and the longest session", () => {
    const row = (id: string, duration: number, label: string, breakMinutes = 0) => ({
      id,
      duration,
      breakMinutes,
      activityType: { label },
    });
    const summary = summarizeWeek(
      [row("1", 30, "A", 10), row("2", 90, "B"), row("3", 90, "A")],
      [{ duration: 50 }],
    );
    expect(summary).toMatchObject({
      totalMinutes: 210,
      priorMinutes: 50,
      sessions: 3,
      breakMinutes: 10,
      longestActivityId: "2",
    });
    expect(summary.byType).toEqual([
      { label: "A", minutes: 120 },
      { label: "B", minutes: 90 },
    ]);
  });

  it("builds the row detail", () => {
    expect(
      activityDetail(
        { ...base, task: { title: "Prep" }, description: "<p>n</p>", breakMinutes: 10 },
        "a",
      ),
    ).toBe("Task: Prep · 10m break");
    expect(activityDetail({ ...base, description: "<p>team is hiring</p>" }, "a")).toBe(
      "Note: team is hiring",
    );
    expect(activityDetail(base, "a")).toBe("Longest session this week");
    expect(
      activityDetail({ ...base, description: "<p></p>", breakMinutes: 10 }, null),
    ).toBe("10m break");
    expect(activityDetail(base, null)).toBe("");
  });

  it("shows no note for one holding only a non-breaking space", () => {
    expect(activityDetail({ ...base, description: "<p>&nbsp;</p>" }, null)).toBe("");
  });

  it("counts the pipeline", () => {
    expect(
      countPipeline([
        "applied",
        "interview",
        "offer",
        "offer-accepted",
        "offer-declined",
        "rejected",
        "withdrawn",
      ]),
    ).toEqual({ applied: 1, interview: 1, offer: 3, rejected: 1 });
  });
});
