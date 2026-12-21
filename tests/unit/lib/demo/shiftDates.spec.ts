import { daysToShift, shiftBackupData, type DemoMeta } from "@/lib/demo/shiftDates";

vi.hoisted(() => {
  process.env.TZ = "America/New_York";
});

const meta: DemoMeta = { anchorDay: "2026-12-19", timeZone: "America/New_York" };
const DAYS = 177;

describe("daysToShift", () => {
  it("counts calendar days from the anchor day to yesterday", () => {
    expect(daysToShift(meta, new Date(2027, 5, 15, 10, 0))).toBe(DAYS);
  });
});

describe("shiftBackupData", () => {
  it("keeps the clock time across a clock change", () => {
    const data = {
      Activity: [{ startTime: "2026-12-20T04:30:00.000Z" }],
      Job: [{ dueDate: "2026-12-19T05:00:00.000Z" }],
    };
    expect(shiftBackupData(data, DAYS)).toEqual({
      Activity: [{ startTime: "2027-06-15T03:30:00.000Z" }],
      Job: [{ dueDate: "2027-06-14T04:00:00.000Z" }],
    });
  });

  it("shifts dates inside saved match and review JSON", () => {
    const saved = (key: string) => JSON.stringify({ [key]: "2026-12-19T19:00:00.000Z", body: "ok" });
    const shifted = shiftBackupData(
      {
        Job: [{ matchData: saved("matchedAt") }, { matchData: null }],
        Resume: [{ reviewData: saved("reviewedAt") }],
      },
      DAYS,
    );
    expect(JSON.parse(shifted.Job[0].matchData!)).toEqual({
      matchedAt: "2027-06-14T18:00:00.000Z",
      body: "ok",
    });
    expect(shifted.Job[1].matchData).toBeNull();
    expect(JSON.parse(shifted.Resume[0].reviewData)).toEqual({
      reviewedAt: "2027-06-14T18:00:00.000Z",
      body: "ok",
    });
  });

  it("leaves goal months, settings and dates inside sentences alone", () => {
    const data = {
      UserSettings: [
        { settings: JSON.stringify({ goals: { targets: { "2026-11": { jobs: 2, hours: 2 } } } }) },
      ],
      Note: [{ content: "Call back after 2026-12-19T19:00:00.000Z please" }],
    };
    expect(shiftBackupData(data, DAYS)).toEqual(data);
  });

  it("does not change its input", () => {
    const data = { Task: [{ dueDate: "2026-12-19T07:00:00.000Z" }] };
    const before = structuredClone(data);
    shiftBackupData(data, DAYS);
    expect(data).toEqual(before);
  });
});
