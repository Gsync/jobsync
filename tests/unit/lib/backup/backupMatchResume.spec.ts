import { IdMap } from "@/lib/backup/idmap";
import { insertRows } from "@/lib/backup/importRows";
import { BackupDataSchema } from "@/lib/backup/schema";

async function importJob(matchData: string | null) {
  const now = new Date();
  const data = BackupDataSchema.parse({
    Resume: ["attached", "other"].map((id) => ({
      id, profileId: "profile", title: id, createdAt: now, updatedAt: now,
      FileId: null, reviewData: null,
    })),
    Job: [{
      id: "job", jobUrl: null, description: "Role", jobType: "Full-time",
      workplaceType: null, createdAt: now, applied: false, appliedDate: null,
      dueDate: null, statusValue: "new", jobTitleId: "title", companyId: "company",
      jobSourceId: null, salaryRange: null, locationId: null, resumeId: "attached",
      coverLetterId: null, automationId: null, matchScore: 82, matchData,
      discoveryStatus: null, discoveredAt: null, createdVia: null, descriptionCompleteness: null,
    }],
  });
  const ids = new IdMap();
  for (const id of ["profile", "attached", "other", "job", "title", "company"]) {
    ids.set(id, `new-${id}`);
  }
  const tx = { resume: { create: vi.fn() }, job: { create: vi.fn() } };
  await insertRows(tx, data, ids, "user", new Map([["new", "status"]]), new Map(), new Map());
  return tx.job.create.mock.calls[0][0].data;
}

describe("job match resume links on import", () => {
  const match = { resumeTitle: "CV", matchScore: 82, body: "Good fit", summary: "Legacy text" };

  it.each(["attached", "other"])("links to the restored %s resume used for the match", async (resumeId) => {
    const job = await importJob(JSON.stringify({ ...match, resumeId }));
    expect(job.resumeId).toBe("new-attached");
    expect(JSON.parse(job.matchData)).toEqual({ ...match, resumeId: `new-${resumeId}` });
  });

  it.each(["missing", "company"])("keeps the title without a link when %s is not a resume", async (resumeId) => {
    const job = await importJob(JSON.stringify({ ...match, resumeId }));
    expect(JSON.parse(job.matchData)).toEqual(match);
  });

  it.each([null, "", "{broken", '{ "analyzed": false }'])("leaves match data without a resume ID unchanged (%j)", async (raw) => {
    expect((await importJob(raw)).matchData).toBe(raw);
  });
});
