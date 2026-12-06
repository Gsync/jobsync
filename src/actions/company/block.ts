"use server";
import prisma from "@/lib/db";
import { COMPANY_BLOCK_REASON_MAX_LENGTH } from "@/lib/constants";
import { findBlockedBoards } from "@/lib/jobs/companyBlock";
import { handleError } from "@/lib/utils";
import type { JobBoard } from "@/models/automation.model";
import type { Company } from "@/models/job.model";
import { requireUser } from "../shared";

function parseBlockReason(reason: string): string {
  const trimmed = typeof reason === "string" ? reason.trim() : "";
  if (!trimmed) throw new Error("Enter a reason for blocking this company.");
  if (trimmed.length > COMPANY_BLOCK_REASON_MAX_LENGTH) {
    throw new Error(`Reason must be ${COMPANY_BLOCK_REASON_MAX_LENGTH} characters or fewer.`);
  }
  return trimmed;
}

export async function blockCompany(
  companyId: string,
  reason: string,
): Promise<{ success: boolean; message?: string; data?: Company }> {
  try {
    const user = await requireUser();
    const company = await prisma.company.update({
      where: { id: companyId, createdBy: user.id },
      data: {
        blockedAt: new Date(),
        blockReason: parseBlockReason(reason),
        watched: false,
        watchedAt: null,
      },
    });
    return { success: true, data: company as unknown as Company };
  } catch (error) {
    return handleError(error, "Failed to block company.");
  }
}

export async function editCompanyBlockReason(
  companyId: string,
  reason: string,
): Promise<{ success: boolean; message?: string; data?: Company }> {
  try {
    const user = await requireUser();
    const company = await prisma.company.update({
      where: { id: companyId, createdBy: user.id, blockedAt: { not: null } },
      data: { blockReason: parseBlockReason(reason) },
    });
    return { success: true, data: company as unknown as Company };
  } catch (error) {
    return handleError(error, "Failed to update the company block reason.");
  }
}

export async function unblockCompany(
  companyId: string,
): Promise<{ success: boolean; message?: string; data?: Company }> {
  try {
    const user = await requireUser();
    const company = await prisma.company.update({
      where: { id: companyId, createdBy: user.id },
      data: { blockedAt: null, blockReason: null },
    });
    return { success: true, data: company as unknown as Company };
  } catch (error) {
    return handleError(error, "Failed to unblock company.");
  }
}

export async function getBlockedBoardTokens(
  provider: JobBoard,
  boards: { name: string; token: string }[],
): Promise<{ success: true; data: Record<string, string> } | { success: false; message: string }> {
  try {
    const user = await requireUser();
    const { boards: blocked } = await findBlockedBoards(user.id, provider, boards);
    return {
      success: true,
      data: Object.fromEntries(Array.from(blocked, ([token, block]) => [token, block.reason])),
    };
  } catch (error) {
    const { message } = handleError(error, "Failed to find blocked boards.");
    return { success: false, message };
  }
}
