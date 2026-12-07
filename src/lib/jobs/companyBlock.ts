import prisma from "@/lib/db";
import type { JobBoard } from "@/models/automation.model";
import type { CompanyBlock } from "@/models/job.model";
import { companyMatchValue } from "./resolve";

function toCompanyBlock(row: { label: string; blockReason: string | null }): CompanyBlock {
  return { company: row.label, reason: row.blockReason ?? "" };
}

async function findBlock(
  userId: string,
  key: { id: string } | { value: string },
): Promise<CompanyBlock | null> {
  const row = await prisma.company.findFirst({
    where: { ...key, createdBy: userId, blockedAt: { not: null } },
    select: { label: true, blockReason: true },
  });
  return row ? toCompanyBlock(row) : null;
}

export async function findCompanyBlock(
  companyName: string,
  userId: string,
): Promise<CompanyBlock | null> {
  const value = companyMatchValue(companyName);
  return value ? findBlock(userId, { value }) : null;
}

export function findCompanyBlockById(
  companyId: string,
  userId: string,
): Promise<CompanyBlock | null> {
  return findBlock(userId, { id: companyId });
}

export async function findBlockedBoards(
  userId: string,
  provider: JobBoard,
  boards: { name: string; token: string }[],
): Promise<{ boards: Map<string, CompanyBlock>; byName: Map<string, CompanyBlock> }> {
  const matches = new Map<string, CompanyBlock>();
  const byName = new Map<string, CompanyBlock>();
  if (boards.length === 0) return { boards: matches, byName };

  const rows = await prisma.company.findMany({
    where: { createdBy: userId, blockedAt: { not: null } },
    select: { label: true, value: true, atsProvider: true, atsToken: true, blockReason: true },
  });

  for (const row of rows) {
    byName.set(row.value, toCompanyBlock(row));
  }

  for (const board of boards) {
    const linked = rows.find(
      (row) => row.atsProvider === provider && row.atsToken === board.token,
    );
    const block = linked ? toCompanyBlock(linked) : byName.get(companyMatchValue(board.name));
    if (block) matches.set(board.token, block);
  }

  return { boards: matches, byName };
}

export function companyBlockMessage({ company, reason }: CompanyBlock): string {
  return `Not added: ${company} is on your block list (${reason}). Unblock it on the Companies page to add jobs from it.`;
}
