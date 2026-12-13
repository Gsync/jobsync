import prisma from "@/lib/db";
import { findCompany } from "@/lib/jobs/resolve";
import { getCompanyHistory } from "@/lib/jobs/companyHistory";

vi.mock("@/lib/db", () => ({
  default: { job: { findMany: vi.fn(), count: vi.fn() } },
}));

vi.mock("@/lib/jobs/resolve", () => ({ findCompany: vi.fn() }));

const findMany = prisma.job.findMany as unknown as ReturnType<typeof vi.fn>;
const count = prisma.job.count as unknown as ReturnType<typeof vi.fn>;

function jobRow(over: Partial<{ id: string; applied: boolean; appliedDate: Date | null }> = {}) {
  return {
    id: over.id ?? "j1",
    applied: over.applied ?? false,
    createdAt: new Date("2026-11-03T14:02:11Z"),
    appliedDate: over.appliedDate ?? null,
    JobTitle: { label: "Frontend Engineer" },
    Status: { value: "applied" },
  };
}

// count's second call is the applied-only one
function mockCounts(total: number, applied: number) {
  count.mockImplementation(async (args: any) => (args.where.applied ? applied : total));
}

describe("getCompanyHistory", () => {
  beforeEach(() => {
    vi.mocked(findCompany).mockReset().mockResolvedValue({
      id: "c1",
      label: "Acme",
      created: false,
    });
    findMany.mockReset().mockResolvedValue([jobRow()]);
    mockCounts(1, 0);
  });

  it("is null for a company not in the Library", async () => {
    vi.mocked(findCompany).mockResolvedValue(null);

    expect(await getCompanyHistory("user-1", "Nowhere", {})).toBeNull();
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  it("is null when the only job is the excluded one", async () => {
    findMany.mockResolvedValue([]);
    mockCounts(0, 0);

    expect(
      await getCompanyHistory("user-1", "Acme", { excludeJobId: "saved-1" }),
    ).toBeNull();
  });

  it("excludes the saved job from the list and both counts", async () => {
    await getCompanyHistory("user-1", "Acme", { excludeJobId: "saved-1" });

    const wheres = [...findMany.mock.calls, ...count.mock.calls].map((c) => c[0].where);
    expect(wheres).toHaveLength(3);
    for (const where of wheres) {
      expect(where).toMatchObject({
        userId: "user-1",
        companyId: "c1",
        id: { not: "saved-1" },
      });
    }
  });

  it("lists the five newest with the full total and applied count", async () => {
    findMany.mockResolvedValue(["a", "b", "c", "d", "e"].map((id) => jobRow({ id })));
    mockCounts(9, 3);

    const history = await getCompanyHistory("user-1", "Acme", {});

    const args = findMany.mock.calls[0][0];
    expect(args.take).toBe(5);
    expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(history).toMatchObject({ company: "Acme", total: 9, appliedCount: 3 });
    expect(history!.jobs.map((j) => j.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("reports applied from the flag even without a date", async () => {
    findMany.mockResolvedValue([jobRow({ id: "j1", applied: true, appliedDate: null })]);
    mockCounts(1, 1);

    const history = await getCompanyHistory("user-1", "Acme", {});

    expect(history!.jobs[0]).toEqual({
      id: "j1",
      title: "Frontend Engineer",
      status: "applied",
      applied: true,
      savedAt: new Date("2026-11-03T14:02:11Z"),
      appliedDate: null,
    });
  });

  it("matches the company through legal-suffix stripping", async () => {
    await getCompanyHistory("user-1", "Acme Inc.", {});

    expect(findCompany).toHaveBeenCalledWith("Acme Inc.", "user-1");
  });
});
