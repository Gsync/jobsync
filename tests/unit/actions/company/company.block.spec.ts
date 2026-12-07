import {
  blockCompany,
  editCompanyBlockReason,
  getBlockedBoardTokens,
  unblockCompany,
} from "@/actions/company.actions";
import prisma from "@/lib/db";
import { findBlockedBoards } from "@/lib/jobs/companyBlock";
import { getCurrentUser } from "@/utils/user.utils";

vi.mock("@/lib/db", () => ({
  default: { company: { update: vi.fn() } },
}));
vi.mock("@/lib/jobs/companyBlock", () => ({ findBlockedBoards: vi.fn() }));
vi.mock("@/utils/user.utils", () => ({ getCurrentUser: vi.fn() }));

const update = vi.mocked(prisma.company.update);
const owner = { id: "c1", createdBy: "user-id" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue({ id: owner.createdBy } as never);
});

it("blocks with a trimmed reason and unwatches", async () => {
  await expect(blockCompany("c1", "  Rejected 3 times ")).resolves.toMatchObject({
    success: true,
  });
  expect(update).toHaveBeenCalledWith({
    where: owner,
    data: {
      blockReason: "Rejected 3 times",
      blockedAt: expect.any(Date),
      watched: false,
      watchedAt: null,
    },
  });
});

it("refuses a whitespace-only reason without writing", async () => {
  await expect(blockCompany("c1", "   ")).resolves.toEqual({
    success: false,
    message: "Enter a reason for blocking this company.",
  });
  expect(update).not.toHaveBeenCalled();
});

it("refuses a reason over the cap", async () => {
  await expect(blockCompany("c1", "x".repeat(501))).resolves.toEqual({
    success: false,
    message: "Reason must be 500 characters or fewer.",
  });
  expect(update).not.toHaveBeenCalled();
});

it("edits the reason of a blocked company only", async () => {
  await expect(editCompanyBlockReason("c1", " New ")).resolves.toMatchObject({
    success: true,
  });
  expect(update).toHaveBeenCalledWith({
    where: { ...owner, blockedAt: { not: null } },
    data: { blockReason: "New" },
  });
});

it("unblock clears both fields", async () => {
  await expect(unblockCompany("c1")).resolves.toMatchObject({ success: true });
  expect(update).toHaveBeenCalledWith({
    where: owner,
    data: { blockedAt: null, blockReason: null },
  });
});

it("maps blocked boards to their reasons", async () => {
  const boards = [{ name: "Acme", token: "acme" }];
  vi.mocked(findBlockedBoards).mockResolvedValue({
    boards: new Map([["acme", { company: "Acme", reason: "Rejected 3 times" }]]),
    byName: new Map(),
  });

  await expect(getBlockedBoardTokens("greenhouse", boards)).resolves.toEqual({
    success: true,
    data: { acme: "Rejected 3 times" },
  });
  expect(findBlockedBoards).toHaveBeenCalledWith("user-id", "greenhouse", boards);
});
