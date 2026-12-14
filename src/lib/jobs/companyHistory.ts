import prisma from "@/lib/db";
import { APP_CONSTANTS } from "@/lib/constants";
import { findCompany } from "@/lib/jobs/resolve";

export type CompanyHistoryJob = {
  id: string;
  title: string;
  status: string;
  applied: boolean;
  savedAt: Date;
  appliedDate: Date | null;
};

export type CompanyHistory = {
  company: string;
  total: number;
  appliedCount: number;
  jobs: CompanyHistoryJob[];
};

// The user's other jobs at a company. The excluded job is left out of the
// list and both counts alike, so the panel never shows it twice.
export async function getCompanyHistory(
  userId: string,
  company: string,
  opts: { excludeJobId?: string },
): Promise<CompanyHistory | null> {
  const found = await findCompany(company, userId);
  if (!found) return null;

  const where = {
    userId,
    companyId: found.id,
    ...(opts.excludeJobId && { id: { not: opts.excludeJobId } }),
  };
  const [rows, total, appliedCount] = await Promise.all([
    prisma.job.findMany({
      where,
      select: {
        id: true,
        applied: true,
        createdAt: true,
        appliedDate: true,
        JobTitle: { select: { label: true } },
        Status: { select: { value: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: APP_CONSTANTS.API_LOOKUP_HISTORY_LIMIT,
    }),
    prisma.job.count({ where }),
    prisma.job.count({ where: { ...where, applied: true } }),
  ]);
  if (total === 0) return null;

  return {
    company: found.label,
    total,
    appliedCount,
    jobs: rows.map((row) => ({
      id: row.id,
      title: row.JobTitle.label,
      status: row.Status.value,
      applied: row.applied,
      savedAt: row.createdAt,
      appliedDate: row.appliedDate,
    })),
  };
}
