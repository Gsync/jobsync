import prisma from "@/lib/db";
import {
  companyBlockMessage,
  findBlockedBoards,
  findCompanyBlock,
  findCompanyBlockById,
} from "@/lib/jobs/companyBlock";

vi.mock("@/lib/db", () => ({
  default: { company: { findFirst: vi.fn(), findMany: vi.fn() } },
}));

const findFirst = vi.mocked(prisma.company.findFirst);
const findMany = vi.mocked(prisma.company.findMany);
const acme = {
  label: "Acme",
  value: "acme",
  atsProvider: "greenhouse",
  atsToken: "acme",
  blockReason: "Rejected 3 times",
};
const globex = {
  label: "Globex",
  value: "globex",
  atsProvider: null,
  atsToken: null,
  blockReason: "Poor culture fit",
};

beforeEach(() => {
  vi.resetAllMocks();
});

it("finds a block under the resolver's folded name", async () => {
  findFirst.mockResolvedValue(acme as never);

  await expect(findCompanyBlock("  ACME, Inc. ", "u1")).resolves.toEqual({
    company: "Acme",
    reason: "Rejected 3 times",
  });
  expect(findFirst).toHaveBeenCalledWith({
    where: { value: "acme", createdBy: "u1", blockedAt: { not: null } },
    select: { label: true, blockReason: true },
  });
});

it("is null when no blocked row matches", async () => {
  findFirst.mockResolvedValue(null);
  await expect(findCompanyBlock("Acme", "u1")).resolves.toBeNull();
  expect(findFirst.mock.calls[0][0]?.where).toMatchObject({ createdBy: "u1" });
});

it("skips the query for a name that folds to nothing", async () => {
  await expect(findCompanyBlock("   ", "u1")).resolves.toBeNull();
  expect(findFirst).not.toHaveBeenCalled();
});

it("finds a block by id for the current owner", async () => {
  findFirst.mockResolvedValue({ ...acme, blockReason: null } as never);
  await expect(findCompanyBlockById("c1", "u1")).resolves.toEqual({
    company: "Acme",
    reason: "",
  });
  expect(findFirst.mock.calls[0][0]?.where).toEqual({
    id: "c1",
    createdBy: "u1",
    blockedAt: { not: null },
  });
});

it("matches a board by stored board coordinates", async () => {
  findMany.mockResolvedValue([acme] as never);
  const { boards } = await findBlockedBoards("u1", "greenhouse", [
    { name: "Acme Labs", token: "acme" },
  ]);
  expect(boards.get("acme")).toEqual({ company: "Acme", reason: "Rejected 3 times" });
  expect(findMany.mock.calls[0][0]?.where).toEqual({
    createdBy: "u1",
    blockedAt: { not: null },
  });
});

it("does not match the same token on another provider", async () => {
  findMany.mockResolvedValue([acme] as never);
  const { boards } = await findBlockedBoards("u1", "lever", [
    { name: "Other Co", token: "acme" },
  ]);
  expect(boards.size).toBe(0);
});

it("matches a board by folded name", async () => {
  findMany.mockResolvedValue([globex] as never);
  const { boards } = await findBlockedBoards("u1", "greenhouse", [
    { name: "Globex Inc.", token: "globex-careers" },
  ]);
  expect(boards.get("globex-careers")).toEqual({ company: "Globex", reason: "Poor culture fit" });
});

it("lists every blocked row by its match key", async () => {
  findMany.mockResolvedValue([acme, globex] as never);
  const { byName } = await findBlockedBoards("u1", "greenhouse", [
    { name: "Other Co", token: "other" },
  ]);
  expect(byName).toEqual(new Map([
    ["acme", { company: "Acme", reason: "Rejected 3 times" }],
    ["globex", { company: "Globex", reason: "Poor culture fit" }],
  ]));
});

it("skips the query when there are no boards", async () => {
  await expect(findBlockedBoards("u1", "lever", [])).resolves.toEqual({
    boards: new Map(),
    byName: new Map(),
  });
  expect(findMany).not.toHaveBeenCalled();
});

it("builds the refusal text", () => {
  expect(companyBlockMessage({
    company: "Acme",
    reason: "Rejected 3 times, poor culture fit",
  })).toBe("Not added: Acme is on your block list (Rejected 3 times, poor culture fit). Unblock it on the Companies page to add jobs from it.");
});
