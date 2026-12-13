import { handleGetResume } from "@/lib/mcp/tools/getResume";
import { getDefaultResumeForUser } from "@/lib/jobs/getDefaultResumeForUser";
import { preprocessResume } from "@/lib/ai/tools/preprocessing";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";

vi.mock("@/lib/jobs/getDefaultResumeForUser", () => ({
  getDefaultResumeForUser: vi.fn(),
}));

vi.mock("@/lib/ai/tools/preprocessing", () => ({
  preprocessResume: vi.fn(),
}));

vi.mock("@/lib/mcp/rate-limit", () => ({
  checkMcpRateLimit: vi.fn(() => ({ allowed: true, resetIn: 0 })),
}));

const RESUME_TEXT = "Jane Doe — Engineer…";

describe("handleGetResume", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (checkMcpRateLimit as any).mockReturnValue({ allowed: true, resetIn: 0 });
    (getDefaultResumeForUser as any).mockResolvedValue({ id: "r1", title: "Main" });
    (preprocessResume as any).mockResolvedValue({
      success: true,
      data: { normalizedText: RESUME_TEXT, metadata: {}, isValid: true },
    });
  });

  it("returns the default resume as plain text", async () => {
    const result = await handleGetResume("user-1");
    expect(result.structuredContent).toEqual({
      resumeId: "r1",
      title: "Main",
      text: RESUME_TEXT,
    });
    expect(result.content[0].text).toContain("resumeId");
    expect(result.content[0].text).toContain(RESUME_TEXT);
  });

  it("carries no instructions", async () => {
    const text = (await handleGetResume("user-1")).content[0].text;
    expect(text).not.toContain("SCORES");
    expect(text).not.toContain("save_resume_review");
  });

  it("notes a missing default resume", async () => {
    (getDefaultResumeForUser as any).mockResolvedValue(null);
    const result = await handleGetResume("user-1");
    expect(result.content[0].text).toBe(
      "No default resume set — set one in Profile → Resumes.",
    );
    expect(result.structuredContent).toBeUndefined();
  });

  it("notes an unusable resume", async () => {
    (preprocessResume as any).mockResolvedValue({ success: false });
    const result = await handleGetResume("user-1");
    expect(result.content[0].text.startsWith("Default resume couldn't be used")).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it("looks the resume up for the session user", async () => {
    await handleGetResume("user-1");
    expect(getDefaultResumeForUser).toHaveBeenCalledWith("user-1");
  });

  it("short-circuits when rate limited", async () => {
    (checkMcpRateLimit as any).mockReturnValue({ allowed: false, resetIn: 5000 });
    const result = await handleGetResume("user-1");
    expect(result.content[0].text).toContain("Rate limit exceeded");
    expect(getDefaultResumeForUser).not.toHaveBeenCalled();
  });
});
