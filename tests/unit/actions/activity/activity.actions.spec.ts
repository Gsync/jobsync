import {
  createActivity,
  getActivitiesList,
  startActivityById,
} from "@/actions/activity.actions";
import { getCurrentUser } from "@/utils/user.utils";
import { PrismaClient } from "@/generated/prisma/client";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = {
    activity: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
    },
    activityType: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  };
  return { PrismaClient: vi.fn(function() { return mPrismaClient; }) };
});

vi.mock("@/utils/user.utils", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("activity.actions", () => {
  const mockUser = { id: "user-id" };

  const mockActivities = [
    {
      id: "1",
      activityName: "TypeScript Learning",
      startTime: new Date("2024-06-19T09:00:00"),
      endTime: new Date("2024-06-19T10:00:00"),
      duration: 60,
      description: "Learning TypeScript advanced concepts",
      createdAt: new Date("2024-06-19"),
      activityType: { id: "1", label: "Learning", value: "learning" },
    },
    {
      id: "2",
      activityName: "Build Portfolio",
      startTime: new Date("2024-06-19T11:00:00"),
      endTime: new Date("2024-06-19T12:30:00"),
      duration: 90,
      description: "Working on portfolio website",
      createdAt: new Date("2024-06-19"),
      activityType: { id: "2", label: "Side Project", value: "side-project" },
    },
    {
      id: "3",
      activityName: "Job Search",
      startTime: new Date("2024-06-20T14:00:00"),
      endTime: new Date("2024-06-20T15:00:00"),
      duration: 60,
      description: "Applying to developer positions",
      createdAt: new Date("2024-06-20"),
      activityType: { id: "3", label: "Job Search", value: "job-search" },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getActivitiesList", () => {
    it("should retrieve activities with default parameters", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findMany as any).mockResolvedValue(mockActivities);
      (prisma.activity.count as any).mockResolvedValue(3);

      const result = await getActivitiesList();

      expect(result).toEqual({
        success: true,
        data: mockActivities,
        total: 3,
      });
      expect(prisma.activity.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.activity.count).toHaveBeenCalledTimes(1);
    });

    it("should return error when user is not authenticated", async () => {
      (getCurrentUser as any).mockResolvedValue(null);

      const result = await getActivitiesList();

      expect(result).toEqual({
        success: false,
        message: "Not authenticated",
      });
    });

    it("should return error when fetching data fails", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findMany as any).mockRejectedValue(
        new Error("Database error")
      );

      const result = await getActivitiesList();

      expect(result).toEqual({
        success: false,
        message: "Database error",
      });
    });

    describe("search functionality", () => {
      it("should build OR clause when search parameter is provided", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "TypeScript");

        expect(prisma.activity.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              userId: mockUser.id,
              endTime: { not: null },
              OR: [
                { activityName: { contains: "TypeScript", mode: "insensitive" } },
                { description: { contains: "TypeScript", mode: "insensitive" } },
                { activityType: { label: { contains: "TypeScript", mode: "insensitive" } } },
              ],
            }),
          })
        );
        expect(prisma.activity.count).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              OR: [
                { activityName: { contains: "TypeScript", mode: "insensitive" } },
                { description: { contains: "TypeScript", mode: "insensitive" } },
                { activityType: { label: { contains: "TypeScript", mode: "insensitive" } } },
              ],
            }),
          })
        );
      });

      it("should search across activity name", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "Portfolio");

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.OR).toContainEqual({
          activityName: { contains: "Portfolio", mode: "insensitive" },
        });
      });

      it("should search across description", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "developer");

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.OR).toContainEqual({
          description: { contains: "developer", mode: "insensitive" },
        });
      });

      it("should search across activity type label", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "Learning");

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.OR).toContainEqual({
          activityType: { label: { contains: "Learning", mode: "insensitive" } },
        });
      });

      it("should not include OR clause when search is undefined", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, undefined);

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.OR).toBeUndefined();
      });

      it("should not include OR clause when search is empty string", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "");

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.OR).toBeUndefined();
      });

      it("should return filtered results with correct pagination", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        const mockFilteredData = [mockActivities[0]];
        (prisma.activity.findMany as any).mockResolvedValue(
          mockFilteredData
        );
        (prisma.activity.count as any).mockResolvedValue(1);

        const result = await getActivitiesList(1, 25, "TypeScript");

        expect(result).toEqual({
          success: true,
          data: mockFilteredData,
          total: 1,
        });
      });

      it("should apply pagination with skip and take", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(2, 10, "test");

        expect(prisma.activity.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            skip: 10,
            take: 10,
          })
        );
      });

      it("should order results by createdAt descending", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "test");

        expect(prisma.activity.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          })
        );
      });

      it("should only return completed activities (with endTime)", async () => {
        (getCurrentUser as any).mockResolvedValue(mockUser);
        (prisma.activity.findMany as any).mockResolvedValue([]);
        (prisma.activity.count as any).mockResolvedValue(0);

        await getActivitiesList(1, 25, "test");

        const findManyCall = (prisma.activity.findMany as any).mock
          .calls[0][0];
        expect(findManyCall.where.endTime).toEqual({ not: null });
      });
    });
  });

  describe("createActivity", () => {
    const activityData = {
      activityName: "Portfolio",
      activityType: "foreign-type-id",
      startTime: new Date("2024-06-19T09:00:00"),
      endTime: new Date("2024-06-19T10:00:00"),
      duration: 60,
      description: "",
    };

    it("rejects an activity type owned by another user", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activityType.count as any).mockResolvedValue(0);

      const result = await createActivity(activityData as any);

      expect(result).toEqual({
        success: false,
        message: "Activity type not found",
      });
      expect(prisma.activityType.count).toHaveBeenCalledWith({
        where: { id: "foreign-type-id", createdBy: mockUser.id },
      });
      expect(prisma.activity.create).not.toHaveBeenCalled();
    });

    it("creates the activity when the caller owns the type", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activityType.count as any).mockResolvedValue(1);
      (prisma.activity.create as any).mockResolvedValue({ id: "a1" });

      const result = await createActivity(activityData as any);

      expect(result).toEqual({ activity: { id: "a1" }, success: true });
      expect(prisma.activity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          activityTypeId: "foreign-type-id",
          userId: mockUser.id,
        }),
      });
    });
  });

  describe("startActivityById", () => {
    it("rejects restarting an activity linked to another user's type", async () => {
      (getCurrentUser as any).mockResolvedValue(mockUser);
      (prisma.activity.findFirst as any)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: "old-activity-id",
          activityName: "Old",
          activityTypeId: "foreign-type-id",
          description: null,
        });
      (prisma.activityType.count as any).mockResolvedValue(0);

      const result = await startActivityById("old-activity-id");

      expect(result).toEqual({
        success: false,
        message: "Activity type not found",
      });
      expect(prisma.activityType.count).toHaveBeenCalledWith({
        where: { id: "foreign-type-id", createdBy: mockUser.id },
      });
      expect(prisma.activity.create).not.toHaveBeenCalled();
    });
  });
});
