import prisma from "@/lib/db";
import { getCurrentUser } from "@/utils/user.utils";

// Not a "use server" module: shared across the action directories, so it must
// stay importable without becoming a callable server-action endpoint.

export const requireUser = async () => {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Not authenticated");
  }
  return user;
};

// A foreign key proves a tag exists, not that the caller owns it
export const assertTagsOwned = async (tagIds: string[], userId: string) => {
  const ids = [...new Set(tagIds)];
  if (ids.length === 0) return;
  const owned = await prisma.tag.count({
    where: { id: { in: ids }, createdBy: userId },
  });
  if (owned !== ids.length) throw new Error("Tag not found");
};

// Same reason as assertTagsOwned; a task's type is optional
export const assertActivityTypeOwned = async (
  activityTypeId: string | null | undefined,
  userId: string,
) => {
  if (!activityTypeId) return;
  const owned = await prisma.activityType.count({
    where: { id: activityTypeId, createdBy: userId },
  });
  if (owned === 0) throw new Error("Activity type not found");
};

// isAdmin gates instance settings only; it never widens data access
export class NotAuthorizedError extends Error {
  constructor() {
    super("Not authorized");
  }
}

export const assertAdmin = async (userId: string) => {
  const admin = await prisma.user.findFirst({
    where: { id: userId, isAdmin: true },
    select: { id: true },
  });
  if (!admin) throw new NotAuthorizedError();
};
