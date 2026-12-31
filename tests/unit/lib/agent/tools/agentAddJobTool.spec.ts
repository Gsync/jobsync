import { addJobNeedsApproval, buildAddJobTool } from "@/lib/agent/tools/addJob";
import { buildAgentTools } from "@/lib/agent/tools";
import { createJobFromNames } from "@/lib/jobs/createJobFromNames";
import { JobResolutionError } from "@/lib/jobs/resolve";
import { addJobSettled } from "@/models/agent.model";
import { AGENT_TOOL_META } from "@/lib/agent/registry";

vi.mock("@/lib/jobs/createJobFromNames", () => ({ createJobFromNames: vi.fn() }));

const created = {
  created: true,
  jobId: "job-1",
  resolutions: [{ id: "c1", label: "Acme", created: true }],
  descriptionCompleteness: "full",
  message: 'Created Acme; Matched Engineer. Job created (id: job-1).',
};

const writer = { write: vi.fn(), merge: vi.fn(), onError: undefined } as any;
const progressSteps = (): string[] =>
  writer.write.mock.calls
    .map(([part]: any[]) => part)
    .filter((part: any) => part.type === "data-tool-progress")
    .at(-1)?.data.steps ?? [];

const longDescription = Array.from({ length: 200 }, () => "word").join(" ");
const execute = (tool: any, input: any) => tool.execute(input, { toolCallId: "c", messages: [] });

// review_resume needs the resolved model and the stream writer, so the
// registry's context object is wider than a read tool's own arguments.
const toolCtx = {
  userId: "user-1",
  model: {} as any,
  provider: "ollama",
  modelName: "qwen3.5:9b",
  writer: { write: () => {}, merge: () => {}, onError: undefined } as any,
  nestedGuard: { running: false, elapsedMs: 0 },
  quizAsked: () => [],
};

describe("add_job agent tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (createJobFromNames as any).mockResolvedValue(created);
  });

  it("reports resolve, duplicate and save on a created job, each while its work runs", async () => {
    const registrySteps = AGENT_TOOL_META.add_job.steps.map((step) => step.id);
    (createJobFromNames as any).mockImplementation(async (_input: unknown, _user: string, onStep: (s: string) => void) => {
      const seen: string[][] = [];
      for (const step of registrySteps) {
        onStep(step);
        seen.push(progressSteps());
      }
      expect(seen).toEqual([["resolve"], ["resolve", "duplicate"], registrySteps]);
      return created;
    });
    await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(progressSteps()).toEqual(registrySteps);
    const part = writer.write.mock.calls[0][0];
    expect(part).toMatchObject({ type: "data-tool-progress", id: "c" });
    expect("transient" in part).toBe(false);
  });

  it("stops at duplicate on an existing job", async () => {
    (createJobFromNames as any).mockImplementation(async (_input: unknown, _user: string, onStep: (s: string) => void) => {
      onStep("resolve");
      onStep("duplicate");
      return { created: false, duplicateOf: { id: "job-9", title: "Engineer", company: "Acme" }, resolutions: [], message: "dup" };
    });
    await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(progressSteps()).toEqual(["resolve", "duplicate"]);
  });

  it("passes the block through to the card", async () => {
    const companyBlock = { company: "Acme", reason: "Rejected 3 times" };
    vi.mocked(createJobFromNames).mockResolvedValue({
      created: false, resolutions: [], companyBlock, message: "Acme is on your block list",
    });
    const output = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer }), {
      company: "Acme", jobTitle: "Engineer",
    });

    expect(output.companyBlock).toEqual(companyBlock);
    expect(output).not.toHaveProperty("validationError");
  });

  it("reports no step when no description came through", async () => {
    await execute(buildAddJobTool({ userId: "user-1", writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(writer.write).not.toHaveBeenCalled();
  });

  it("requires approval — a mutating tool can never execute unapproved", () => {
    expect(addJobNeedsApproval({ jobDescription: longDescription })).toBe(true);
    expect(addJobNeedsApproval({}, "posting")).toBe(true);
  });

  // The card renders before execute runs, so asking for a call execute is
  // already certain to reject spends a Confirm, and the retry spends a second
  // one — the user confirms the same job twice.
  it("skips approval only for a call that cannot write", () => {
    expect(addJobNeedsApproval({})).toBe(false);
  });

  it("passes the SESSION userId, never one supplied by the model", async () => {
    const tool = buildAddJobTool({ userId: "session-user", writer: writer });
    await execute(tool, { company: "Acme", jobTitle: "Engineer", jobDescription: longDescription, userId: "attacker-user" });
    const [, userId] = (createJobFromNames as any).mock.calls[0];
    expect(userId).toBe("session-user");
    expect((createJobFromNames as any).mock.calls[0][0].userId).toBeUndefined();
  });

  it("splices the closure's pasted text over anything the model sent", async () => {
    const tool = buildAddJobTool({ userId: "user-1", pastedText: "THE REAL PASTED POSTING", writer: writer });
    await execute(tool, { company: "Acme", jobTitle: "Engineer", jobDescription: "a paraphrase the model wrote" });
    expect((createJobFromNames as any).mock.calls[0][0].jobDescription).toBe("THE REAL PASTED POSTING");
  });

  it("falls back to the model's description when nothing was pasted", async () => {
    const tool = buildAddJobTool({ userId: "user-1", writer: writer });
    await execute(tool, { company: "Acme", jobTitle: "Engineer", jobDescription: longDescription });
    expect((createJobFromNames as any).mock.calls[0][0].jobDescription).toBe(longDescription);
  });

  // An omitted dueDate must arrive as undefined so createJobFromNames'
  // 3-day default applies; a supplied one arrives parsed.
  it("passes dueDate through, parsed, and leaves an omitted one to the default", async () => {
    const tool = buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer });
    await execute(tool, { company: "Acme", jobTitle: "Engineer", dueDate: "2030-02-01T00:00:00Z" });
    await execute(tool, { company: "Acme", jobTitle: "Engineer" });
    const calls = (createJobFromNames as any).mock.calls;
    expect(calls[0][0].dueDate).toEqual(new Date("2030-02-01T00:00:00Z"));
    expect(calls[1][0].dueDate).toBeUndefined();
  });

  it('sets createdVia to "chat"', async () => {
    await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect((createJobFromNames as any).mock.calls[0][0].createdVia).toBe("chat");
  });

  it("never forwards allowDuplicate, even if the model invents it", async () => {
    await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer", allowDuplicate: true, upsert: true });
    const passed = (createJobFromNames as any).mock.calls[0][0];
    expect(passed.allowDuplicate).toBeUndefined();
    expect(passed.upsert).toBeUndefined();
  });

  it("returns structured fields and not the helper's agent-facing message", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result).toMatchObject({
      created: true,
      jobId: "job-1",
      descriptionSource: "pasted",
      descriptionCompleteness: "full",
    });
    expect(result.message).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("update_job");
    expect(JSON.stringify(result)).not.toContain("allowDuplicate");
  });

  it("reports a duplicate without creating a second job", async () => {
    (createJobFromNames as any).mockResolvedValue({
      created: false,
      duplicateOf: { id: "job-9", title: "Engineer", company: "Acme" },
      resolutions: [],
      message: 'Duplicate detected — call update_job with jobId "job-9". Pass allowDuplicate: true ...',
    });
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.created).toBe(false);
    expect(result.duplicateOf.id).toBe("job-9");
    expect(JSON.stringify(result)).not.toContain("update_job");
  });

  it("returns a validation message rather than throwing when no description exists", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.validationError).toMatch(/description/i);
    expect(createJobFromNames).not.toHaveBeenCalled();
  });

  // The model reaches here having omitted jobDescription because the posting
  // looked pasted to it, so the recovery it needs is "copy it from the
  // message", not "ask again". Asking again is what produced a paraphrase.
  it("tells the model to copy an unchipped posting verbatim rather than summarise it", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.validationError).toMatch(/verbatim/i);
    expect(result.validationError).toMatch(/summar|shorten|condense/i);
  });

  // The card renders displayError when there is one, so that text is the
  // user's whole view of this failure — it must not carry the model's
  // instructions to itself.
  it("gives the card its own copy, free of the model's retry instructions", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.displayError).toMatch(/description/i);
    expect(result.displayError).not.toMatch(/verbatim|jobDescription|add_job|call it again/i);
  });

  // Zod's messages name the field and its accepted values, so they read fine
  // on the card as they are and deliberately set no displayError.
  it("leaves a schema message unaltered for the card", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer", dueDate: "next friday" });
    expect(result.displayError).toBeUndefined();
  });

  it("returns a ZodError from the in-execute parse as a tool result, not a throw", async () => {
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer", dueDate: "next friday" });
    expect(result.validationError).toMatch(/dueDate/);
    expect(createJobFromNames).not.toHaveBeenCalled();
  });

  it("returns a tool result rather than throwing when the helper fails", async () => {
    (createJobFromNames as any).mockRejectedValue(new Error("db is down"));
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.validationError).toBeTruthy();
    expect(result.validationError).not.toContain("db is down");
  });

  // An unusable enum value is the model's mistake to fix, so it has to see
  // which field and which values. Without this it guessed, and its guess was
  // to drop the field — losing a value the posting actually stated.
  it("surfaces a resolver's validation message so the model can retry", async () => {
    (createJobFromNames as any).mockRejectedValue(
      new JobResolutionError('Invalid workplaceType "Moon Base". Valid values: Remote, Hybrid, Onsite'),
    );
    const result: any = await execute(buildAddJobTool({ userId: "user-1", pastedText: "posting", writer: writer }), { company: "Acme", jobTitle: "Engineer" });
    expect(result.created).toBe(false);
    expect(result.validationError).toContain("workplaceType");
    expect(result.validationError).toContain("Onsite");
  });

  // Skipping approval moves the failure into the step that made the call, so
  // the terminal-tool stop condition has to let that one step be retried.
  describe("addJobSettled", () => {
    const call = [{ toolName: "add_job" }];

    it("does not end the turn on a validation failure", () => {
      expect(addJobSettled({ toolCalls: call, toolResults: [{ toolName: "add_job", output: { created: false, validationError: "no description" } }] })).toBe(false);
    });

    // An input-schema failure produces a tool-call marked invalid and no tool
    // result, which is indistinguishable from a pending approval without it.
    it("does not end the turn on a schema-invalid call", () => {
      expect(addJobSettled({ toolCalls: [{ toolName: "add_job", invalid: true }], toolResults: [] })).toBe(false);
    });

    it("ends the turn on a write, a duplicate, or a pending approval", () => {
      expect(addJobSettled({ toolCalls: call, toolResults: [{ toolName: "add_job", output: { created: true, jobId: "job-1" } }] })).toBe(true);
      expect(addJobSettled({ toolCalls: call, toolResults: [{ toolName: "add_job", output: { created: false, duplicateOf: { id: "job-9" } } }] })).toBe(true);
      expect(addJobSettled({ toolCalls: call, toolResults: [] })).toBe(true);
    });

    it("ignores a step that did not call add_job", () => {
      expect(addJobSettled({ toolCalls: [{ toolName: "get_resume" }], toolResults: [] })).toBe(false);
      expect(addJobSettled({})).toBe(false);
    });
  });

  it("registers exactly the tools the chat exposes", () => {
    expect(Object.keys(buildAgentTools(toolCtx))).toEqual([
      "add_job",
      "get_resume",
      "get_job_details",
      "review_resume",
      "match_job",
      "generate_cover_letter",
      "add_question",
      "start_quiz",
    ]);
  });
});
