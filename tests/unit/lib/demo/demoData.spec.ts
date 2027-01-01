import { addDays, endOfDay, startOfDay, subDays } from "date-fns";
import { Prisma } from "@/generated/prisma/client";
import { cleanDescription } from "@/lib/agent/steps/jobDetails";
import { BackupDataSchema, ManifestSchema, type BackupData } from "@/lib/backup/schema";
import { DEMO_QUIZ_JOB_URL, DEMO_QUIZ_QUESTIONS } from "@/lib/demo/chat/quiz";
import { DEMO_USER } from "@/lib/demo/mode";
import { daysToShift, shiftBackupData } from "@/lib/demo/shiftDates";
import { classifyDescriptionCompleteness } from "@/lib/jobs/descriptionCompleteness";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import { checkQuizQuestion } from "@/lib/quiz/validate";
import { DEMO_AI_CALLS, DEMO_NOTIFICATIONS, resolveDaysAgo } from "../../../../demo/events";
import rawData from "../../../../demo/data.json";
import manifest from "../../../../demo/manifest.json";
import meta from "../../../../demo/meta.json";

vi.hoisted(() => {
  process.env.TZ = "America/Edmonton";
});

const SETUP_MODELS = ["User", "JobStatus"];
const EVENT_ROWS: Record<string, readonly unknown[]> = {
  Notification: DEMO_NOTIFICATIONS,
  AiCall: DEMO_AI_CALLS,
};
const DEMO_EMPTY: Record<string, string> = {
  ApiKey: "the demo holds no provider keys",
  McpAccessToken: "the MCP server is closed in the demo",
  ChatConversation: "demo chats stay in the browser tab",
  File: "a visitor could delete a file on disk for everyone",
  AppSecret: "the demo's session secret comes from its environment",
  InstanceSettings: "holds setup state, which no demo page shows",
};
// Only these may be later than today
const FUTURE_KEYS = new Set(["JobStage.occurredAt", "Task.dueDate", "Job.dueDate", "LicenseOrCertification.expirationDate"]);

const NOW = new Date(2031, 2, 12, 0, 10);
const rows = rawData as unknown as Record<string, unknown[]>;
const data = BackupDataSchema.parse(rawData);
const shifted: BackupData = BackupDataSchema.parse(
  shiftBackupData(rawData, daysToShift(meta, NOW)),
);

const isDemoLink = (url: string) => /(^|\.)example\.com$/.test(new URL(url).hostname);

type FoundDate = { key: string; date: Date };

function datesIn(value: unknown, key: string): FoundDate[] {
  if (value instanceof Date) return [{ key, date: value }];
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) return [{ key, date: new Date(value) }];
    return /\.(matchData|reviewData)$/.test(key) ? datesIn(JSON.parse(value), key) : [];
  }
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([name, item]) => datesIn(item, `${key}.${name}`));
}

const allDates = (source: BackupData): FoundDate[] =>
  Object.entries(source).flatMap(([model, items]) =>
    Array.isArray(items) ? items.flatMap((item) => datesIn(item, model)) : [],
  );

describe("demo data file", () => {
  it("is a valid backup owned by the demo user", () => {
    expect(BackupDataSchema.safeParse(rawData).success).toBe(true);
    expect(ManifestSchema.parse(manifest).sourceEmail).toBe(DEMO_USER.email);
    expect(meta.timeZone).toBe(process.env.TZ);
  });

  it("has rows for every model a page can read", () => {
    const missing = Object.values(Prisma.ModelName).filter(
      (model) =>
        !SETUP_MODELS.includes(model) &&
        !(model in DEMO_EMPTY) &&
        !(rows[model] ?? EVENT_ROWS[model])?.length,
    );
    expect(
      missing,
      `No demo rows for ${missing.join(", ")}: add demo rows to demo/data.json or demo/events.ts, or list the model in DEMO_EMPTY with a reason`,
    ).toEqual([]);
  });

  it("holds no attached files and nothing unfinished", () => {
    expect(data.File).toEqual([]);
    expect(data.Activity.filter((a) => !a.endTime)).toEqual([]);
    expect(
      data.AutomationRun.filter((r) => ["running", "cancelling"].includes(r.status)),
    ).toEqual([]);
  });

  it("schedules active automations late in the evening", () => {
    const hours = data.Automation.filter((a) => a.status === "active").map((a) => a.scheduleHour);
    expect(hours.length).toBeGreaterThan(0);
    expect(hours.every((hour) => hour === 22 || hour === 23)).toBe(true);
  });

  it("names exactly one automation per notification", () => {
    for (const { automation } of DEMO_NOTIFICATIONS) {
      expect(data.Automation.filter((a) => a.name === automation), automation).toHaveLength(1);
    }
  });

  it("uses example.com for every email address and link", () => {
    const text = JSON.stringify(rawData);
    const emails = text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    const links = text.match(/https?:\/\/[^\s"'<>\\)]+/g) ?? [];
    expect(emails.length).toBeGreaterThan(0);
    expect(links.length).toBeGreaterThan(0);
    expect(emails.filter((email) => !email.endsWith("@example.com"))).toEqual([]);
    expect(links.filter((link) => !isDemoLink(link))).toEqual([]);
  });

  it("keeps each job's status in step with its current stage", () => {
    const types = new Map(data.JobStageType.map((type) => [type.id, type.statusValue]));
    const wrong = data.Job.filter((job) => {
      const current = data.JobStage.filter((s) => s.jobId === job.id && s.isCurrent);
      return current.length !== 1 || types.get(current[0].stageTypeId) !== job.statusValue;
    });
    expect(wrong.map((job) => job.id)).toEqual([]);
  });

  // Resumes sort by createdAt, then by id, and every import gives new ids
  it("lists each resume's jobs newest first", () => {
    for (const section of data.ResumeSection.filter((s) => s.sectionType === "experience")) {
      const jobs = data.WorkExperience.filter((job) => job.resumeSectionId === section.id);
      const added = jobs.map((job) => job.createdAt.getTime());
      expect(new Set(added).size, section.id).toBe(jobs.length);

      const shown = [...jobs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const newestFirst = [...jobs].sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
      expect(shown.map((job) => job.id)).toEqual(newestFirst.map((job) => job.id));
    }
  });
});

describe("demo quiz", () => {
  it("names one tracked job with a full description", () => {
    const jobs = data.Job.filter((job) => job.jobUrl === DEMO_QUIZ_JOB_URL);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].discoveryStatus).toBeNull();
    expect(classifyDescriptionCompleteness(cleanDescription(jobs[0].description))).not.toBe("title-only");
  });

  it("has ten different questions the real quiz would accept unchanged", () => {
    const seen = new Set<string>();
    for (const question of DEMO_QUIZ_QUESTIONS) {
      expect(checkQuizQuestion(question, seen)).toEqual({ ok: true, question });
      seen.add(normalizeQuestionText(question.question));
    }
    expect(seen.size).toBe(10);
  });
});

describe("demo data years later", () => {
  it.each([7, 30, 366])("has applied jobs and activities in the last %i days", (days) => {
    const from = startOfDay(subDays(NOW, days - 1));
    const inWindow = (date: Date | null) => !!date && date >= from && date <= NOW;
    expect(shifted.Job.some((job) => job.applied && inWindow(job.appliedDate))).toBe(true);
    expect(shifted.Activity.some((activity) => inWindow(activity.startTime))).toBe(true);
  });

  it("keeps all history before today", () => {
    const today = startOfDay(NOW);
    const late = allDates(shifted).filter(
      ({ key, date }) => !FUTURE_KEYS.has(key) && date >= today,
    );
    expect(late).toEqual([]);
  });

  it("has an interview still to come after today", () => {
    expect(shifted.JobStage.some((s) => s.occurredAt && s.occurredAt > endOfDay(NOW))).toBe(true);
  });
});

describe("demo events", () => {
  it("resolves days ago to a local day and time", () => {
    expect(resolveDaysAgo({ daysAgo: 1, time: "22:05" }, NOW)).toEqual(new Date(2031, 2, 11, 22, 5));
  });

  it("stays inside what the app still shows", () => {
    expect(DEMO_NOTIFICATIONS.every(({ at }) => at.daysAgo >= 1 && at.daysAgo <= 28)).toBe(true);
    expect(DEMO_AI_CALLS.every(({ at }) => at.daysAgo >= 1 && at.daysAgo <= 88)).toBe(true);
    expect(resolveDaysAgo({ daysAgo: 28, time: "00:00" }, NOW) > addDays(NOW, -30)).toBe(true);
  });
});
