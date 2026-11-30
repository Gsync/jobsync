import { toJobDetailsResult } from "@/lib/agent/steps/jobDetails";
import { APP_CONSTANTS } from "@/lib/constants";
import type { JobResponse } from "@/models/job.model";

const baseJob = {
  id: "job-1",
  userId: "user-1",
  JobTitle: { label: "Senior Backend Engineer" },
  Company: { label: "Northwind Cloud" },
  Location: null,
  Status: { label: "Applied" },
  jobType: "FT",
  workplaceType: "REMOTE",
  salaryRange: null,
  jobUrl: "",
  applied: true,
  appliedDate: new Date("2026-11-21T09:00:00Z"),
  createdAt: new Date("2026-11-20T15:00:00Z"),
  dueDate: new Date("2026-11-23T15:00:00Z"),
  matchScore: 81,
  description: "<p>Remote, £60k, apply by 5 Dec</p>",
};

const build = (overrides: Record<string, unknown> = {}, nonce = "N1") =>
  toJobDetailsResult(
    { ...baseJob, ...overrides } as unknown as JobResponse,
    "open_page",
    nonce,
  );

describe("toJobDetailsResult", () => {
  it("returns labelled fields and the wrapped description, passing a short posting through", () => {
    expect(build()).toEqual({
      status: "ok",
      source: "open_page",
      title: "Senior Backend Engineer",
      company: "Northwind Cloud",
      jobType: "Full-time",
      workplaceType: "Remote",
      applicationStatus: "Applied",
      applied: true,
      appliedDate: "2026-11-21",
      createdAt: "2026-11-20",
      description:
        "<<<JOB_POSTING_N1>>>\nRemote, £60k, apply by 5 Dec\n<<<END_JOB_POSTING_N1>>>",
      chars: 28,
      truncated: false,
    });
  });

  it("never returns dueDate, matchScore, ids or empty values", () => {
    const result = build() as Record<string, unknown>;
    for (const key of ["dueDate", "matchScore", "id", "jobId", "salaryRange", "jobUrl", "location"]) {
      expect(result).not.toHaveProperty(key);
    }
    for (const value of Object.values(result)) {
      expect([null, undefined, ""]).not.toContain(value);
    }
  });

  it("includes salary, url and location when they are set", () => {
    const result = build({
      salaryRange: "£60k",
      jobUrl: "https://example.com/j",
      Location: { label: "London" },
    });
    expect(result).toMatchObject({
      salaryRange: "£60k",
      jobUrl: "https://example.com/j",
      location: "London",
    });
  });

  it("passes an unknown stored type through unchanged", () => {
    expect(build({ jobType: "Full-time", workplaceType: "remote" })).toMatchObject({
      jobType: "Full-time",
      workplaceType: "remote",
    });
  });

  it.each(["N/A", " n/a ", "<p></p>", ""])(
    "flags description %j as missing",
    (description) => {
      const result = build({ description });
      expect(result).toMatchObject({ descriptionMissing: true });
      for (const key of ["description", "chars", "truncated"]) {
        expect(result).not.toHaveProperty(key);
      }
    },
  );

  it("cuts a description longer than the cap and says so", () => {
    const cap = APP_CONSTANTS.AGENT_CHAT_JOB_DESCRIPTION_MAX_CHARS;
    const result = build({ description: "a".repeat(cap + 500) });
    expect(result).toMatchObject({ chars: cap, truncated: true });
    expect(result.description).toBe(
      `<<<JOB_POSTING_N1>>>\n${"a".repeat(cap)}\n<<<END_JOB_POSTING_N1>>>`,
    );
  });

  it("cleans list markup into bullet lines", () => {
    const result = build({ description: "<ul><li>One</li><li>Two</li></ul>" });
    expect(result.description).toContain("• One");
    expect(result.description).toContain("• Two");
  });
});
