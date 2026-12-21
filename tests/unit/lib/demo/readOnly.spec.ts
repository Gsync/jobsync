import { createPrismaClient } from "@/lib/db";
import { DEMO_READ_ONLY_MESSAGE } from "@/lib/demo/mode";
import { DemoReadOnlyError, withDemoReadOnly } from "@/lib/demo/readOnly";

const client = withDemoReadOnly(createPrismaClient("postgres://x:x@127.0.0.1:1/x"));
const job = {
  userId: "user",
  jobTitleId: "title",
  companyId: "company",
  statusId: "status",
  description: "Example job",
  jobType: "Full-time",
  createdAt: new Date(),
};

afterAll(() => client.$disconnect());

it.each([
  ["job.create", () => client.job.create({ data: job })],
  ["job.upsert", () => client.job.upsert({ where: { id: "job" }, create: job, update: {} })],
  ["userSettings.update", () => client.userSettings.update({ where: { userId: "user" }, data: { settings: "{}" } })],
  ["notification.deleteMany", () => client.notification.deleteMany({ where: { userId: "user" } })],
  ["chatConversation.deleteMany", () => client.chatConversation.deleteMany({ where: { userId: "user" } })],
  ["$executeRawUnsafe", () => client.$executeRawUnsafe("DELETE FROM \"Job\"")],
  ["$queryRawUnsafe", () => client.$queryRawUnsafe("SELECT 1")],
] as const)("refuses %s before it reaches the database", async (_name, write) => {
  const result = Promise.resolve(write());
  await expect(result).rejects.toBeInstanceOf(DemoReadOnlyError);
  await expect(result).rejects.toThrow(DEMO_READ_ONLY_MESSAGE);
});

it("silently ignores marking notifications read", async () => {
  await expect(client.notification.updateMany({
    where: { userId: "user" },
    data: { readAt: new Date() },
  })).resolves.toEqual({ count: 0 });
});

it("allows reads to reach the database", async () => {
  await expect(client.job.findMany()).rejects.toMatchObject({ code: "P1001" });
});
