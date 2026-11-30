import type { UIMessage } from "ai";
import { buildModelMessages } from "@/lib/agent/memory/modelMessages";
import { AGENT_PASTE_ONLY_USER_MESSAGE, buildPageContextMessage } from "@/lib/agent/prompt";

const message = (role: UIMessage["role"], id = "m"): UIMessage => ({
  id, role, parts: [{ type: "text", text: "hello" }],
});

const toolPart = (type: `tool-${string}`, output: unknown): UIMessage["parts"][number] => ({
  type, toolCallId: type, state: "output-available", input: {}, output,
});
const outputs = async (messages: UIMessage[]) => {
  const result = await buildModelMessages({ messages });
  return result.ok && result.modelMessages.flatMap(m =>
    m.role === "tool" ? m.content.map(part => part.type === "tool-result" && part.output) : []);
};

describe("buildModelMessages", () => {
  it("reports a rejected transcript conversion", async () => {
    expect(await buildModelMessages({ messages: [message("unknown" as UIMessage["role"])] }))
      .toEqual({ ok: false });
  });

  it("keeps a chip-only user turn and appends the page block", async () => {
    const chip: UIMessage = { id: "p", role: "user", parts: [{ type: "data-paste", data: { text: "posting" } }] };
    expect(await buildModelMessages({ messages: [chip] })).toEqual({
      ok: true, historyDropped: 0, modelMessages: [
        { role: "user", content: AGENT_PASTE_ONLY_USER_MESSAGE },
        { role: "user", content: buildPageContextMessage(undefined) },
      ],
    });
  });

  it("appends pasted text after the page block", async () => {
    const result = await buildModelMessages({ messages: [message("user")], pastedText: "posting" });
    expect(result.ok && result.modelMessages.slice(1)).toEqual([
      { role: "user", content: buildPageContextMessage(undefined) },
      { role: "user", content: expect.stringContaining("\nposting\n") },
    ]);
  });

  it("says how much of a long paste the model sees", async () => {
    const result = await buildModelMessages({ messages: [message("user")], pastedText: "x".repeat(3400) });
    expect(result.ok && result.modelMessages.at(-1)?.content).toContain("first 2,000 of 3,400 characters");
  });

  it("says a short paste is shown in full", async () => {
    const result = await buildModelMessages({ messages: [message("user")], pastedText: "x".repeat(1500) });
    expect(result.ok && result.modelMessages.at(-1)?.content).toContain("shown here in full");
  });

  it("leaves the assistant last when resuming a turn", async () => {
    const result = await buildModelMessages({ messages: [message("assistant")], pastedText: "posting" });
    expect(result.ok && result.modelMessages).toEqual([expect.objectContaining({ role: "assistant" })]);
  });

  it("keeps each historical page beside its user turn and uses live context for the latest turn", async () => {
    const marked = (pageLocation: string) => ({ ...message("user"), metadata: { pageLocation } });
    const result = await buildModelMessages({
      messages: [message("user"), marked("jobs-list"), marked("__proto__"), message("assistant"), marked("elsewhere")],
      pageContext: { jobId: "current" },
    });
    const hello = { role: "user", content: [{ type: "text", text: "hello" }] };
    const hint = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
    expect(result.ok && result.modelMessages).toEqual([
      hello, hello, hint(buildPageContextMessage({ route: "/dashboard/myjobs" })),
      hello, hint(buildPageContextMessage(undefined)), expect.objectContaining({ role: "assistant" }),
      hello, hint(buildPageContextMessage({ jobId: "current" })),
    ]);
  });

  it("keeps the historical page on approval and the pasted posting after it, once", async () => {
    const user: UIMessage = {
      ...message("user"), metadata: { pageLocation: "resume" },
      parts: [{ type: "text", text: "hello" }, { type: "data-paste", data: { text: "posting" } }],
    };
    const result = await buildModelMessages({ messages: [user, message("assistant")], pastedText: "posting" });
    expect(result.ok && result.modelMessages).toEqual([
      expect.objectContaining({ role: "user" }),
      { role: "user", content: [{ type: "text", text: buildPageContextMessage({ resumeId: "resume" }) }] },
      { role: "user", content: [{ type: "text", text: expect.stringContaining("\nposting\n") }] },
      expect.objectContaining({ role: "assistant" }),
    ]);
  });

  it("omits only an older successful resume read after two newer user messages", async () => {
    const full = { status: "ok", title: "Backend", resumeText: "Backend details", chars: 15,
      resumeId: "r1", source: "page", truncated: false };
    const picker = { status: "needs_selection", resumes: [{ id: "r1", title: "Backend" }] };
    const review = { status: "ok", saved: false, body: "Review details" };
    const read: UIMessage = { ...message("assistant"), parts: [toolPart("tool-get_resume", full)] };
    const middle: UIMessage = { ...message("assistant"), parts: [
      toolPart("tool-review_resume", review), toolPart("tool-get_resume", picker),
    ] };
    const immediate = [message("user"), read, message("user")];
    expect(await outputs(immediate)).toEqual([{ type: "json", value: full }]);
    expect(await outputs([...immediate, middle, message("user"), read])).toEqual([
      { type: "json", value: { ...full, resumeText: "Earlier replies may already contain the answer. Re-read this resume by title if you need another detail." } },
      { type: "json", value: review }, { type: "json", value: picker }, { type: "json", value: full },
    ]);
    expect(full.resumeText).toBe("Backend details");
  });

  it("omits only an older successful job read's description after two newer user messages", async () => {
    const job = { status: "ok", source: "open_page", title: "Backend", company: "Northwind",
      salaryRange: "£60k", applicationStatus: "Applied", applied: true, createdAt: "2026-11-20",
      description: "<<<JOB_POSTING_N1>>>\nApply by 5 Dec\n<<<END_JOB_POSTING_N1>>>", chars: 14, truncated: false };
    const picker = { status: "needs_selection", jobs: [{ source: "open_page", title: "Backend", company: "Northwind" }] };
    const noJob = { status: "no_job" };
    const missing = { status: "ok", source: "open_page", title: "Backend", company: "Northwind",
      applicationStatus: "Draft", applied: false, createdAt: "2026-11-20", descriptionMissing: true };
    const read: UIMessage = { ...message("assistant"), parts: [
      toolPart("tool-get_job_details", job), toolPart("tool-get_job_details", picker),
      toolPart("tool-get_job_details", noJob), toolPart("tool-get_job_details", missing),
    ] };
    const oneNewer = [message("user"), read, message("user")];
    const messages = [...oneNewer, message("assistant"), message("user")];
    const snapshot = structuredClone(messages);

    expect(await outputs(oneNewer)).toEqual([job, picker, noJob, missing].map(value => ({ type: "json", value })));
    expect(await outputs(messages)).toEqual([
      { ...job, description: "Earlier replies may already contain the answer. Call get_job_details again if you need another detail from the posting." },
      picker, noJob, missing,
    ].map(value => ({ type: "json", value })));
    expect(messages).toEqual(snapshot);
  });

  it("budgets the shortened result before windowing eight ordinary turns", async () => {
    const read: UIMessage = { ...message("assistant"), parts: [{
      type: "tool-get_resume", state: "output-available", toolCallId: "read", input: {},
      output: { status: "ok", title: "Backend", resumeText: "x".repeat(24000) },
    }] };
    const turns = Array.from({ length: 8 }, () => [
      { ...message("user"), parts: [{ type: "text" as const, text: "y".repeat(1600) }] },
      message("assistant"),
    ]).flat();
    const messages = [message("user"), read, ...turns];
    expect(await buildModelMessages({ messages })).toMatchObject({ ok: true, historyDropped: 0 });
  });

  it("counts dropped transcript messages before adding context", async () => {
    const messages = Array.from({ length: 25 }, (_, i) => message("user", String(i)));
    expect(await buildModelMessages({ messages })).toMatchObject({ ok: true, historyDropped: 9 });
  });
});
