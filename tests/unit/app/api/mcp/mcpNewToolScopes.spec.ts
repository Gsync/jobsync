import { rpc } from "./helpers/listTools";

vi.mock("@/lib/mcp/auth", () => ({
  resolveMcpToken: vi.fn(async () => ({
    ok: true,
    userId: "user-1",
    tokenName: "test",
    scopes: ["questions:write"],
  })),
}));

vi.mock("@/lib/mcp/tools/getJobDetails", () => ({
  handleGetJobDetails: vi.fn(async () => ({ content: [{ type: "text", text: "job" }] })),
}));

vi.mock("@/lib/mcp/tools/getResume", () => ({
  handleGetResume: vi.fn(async () => ({ content: [{ type: "text", text: "resume" }] })),
}));

vi.mock("@/lib/mcp/tools/saveCoverLetter", () => ({
  handleSaveCoverLetter: vi.fn(async () => ({ content: [{ type: "text", text: "saved" }] })),
}));

import { POST } from "@/app/api/mcp/route";
import { handleGetJobDetails } from "@/lib/mcp/tools/getJobDetails";
import { handleGetResume } from "@/lib/mcp/tools/getResume";
import { handleSaveCoverLetter } from "@/lib/mcp/tools/saveCoverLetter";

const HANDLERS: Record<string, unknown> = {
  get_job_details: handleGetJobDetails,
  save_cover_letter: handleSaveCoverLetter,
};

async function call(name: string, args: Record<string, unknown>) {
  const res = await POST(rpc({ id: 3, method: "tools/call", params: { name, arguments: args } }));
  return (await res.json()).result;
}

describe("MCP new tool scopes", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["get_job_details", { jobId: "job-1" }],
    ["save_cover_letter", { jobId: "job-1", coverLetterText: "Dear team, I would like to apply." }],
  ])(
    "%s refuses a token without jobs:write",
    async (name, args) => {
      const result = await call(name, args);
      expect(result.content[0].text).toBe("Insufficient scope. Required: jobs:write");
      expect(HANDLERS[name]).not.toHaveBeenCalled();
    },
  );

  it("get_resume needs no scope", async () => {
    const result = await call("get_resume", {});
    expect(result.content[0].text).toBe("resume");
    expect(handleGetResume).toHaveBeenCalledWith("user-1");
  });
});
