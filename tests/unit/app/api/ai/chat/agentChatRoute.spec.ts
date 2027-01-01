vi.mock("@/lib/ai/aiConfig", () => ({ resolveAiConfig: vi.fn() }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/server", () => ({
  NextResponse: {
    json: (data: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => data,
    }),
  },
}));
vi.mock("@/lib/ai/rate-limiter", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/ai/providers", () => ({ getModel: vi.fn() }));
vi.mock("@/lib/jobs/companyBlock", () => ({ findCompanyBlock: vi.fn(async () => null) }));
vi.mock("@/actions/agentChat.actions", () => ({
  getChatConversation: vi.fn(),
  saveChatConversation: vi.fn(),
}));
vi.mock("@/lib/agent/tools", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agent/tools")>();
  return { ...actual, buildAgentTools: vi.fn(actual.buildAgentTools) };
});

const markFirstToken = vi.fn();
const finish = vi.fn();
const startAiCall = vi.fn((..._args: unknown[]) => ({ markFirstToken, finish }));
vi.mock("@/lib/aiUsage/tracker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/aiUsage/tracker")>();
  return { ...actual, startAiCall: (...args: unknown[]) => startAiCall(...args) };
});

// The route merges this into createUIMessageStream now. An immediately
// closed stream is enough — these tests assert on the streamText ARGS.
const closedStream = () =>
  new ReadableStream({
    start(controller) {
      controller.close();
    },
  });
const toUIMessageStream = vi.fn((..._args: any[]) => closedStream());
const fakeStream = closedStream();
const streamText = vi.fn((..._args: any[]) => ({ stream: fakeStream }));
const streamArgs = (): any => streamText.mock.calls[0]![0];
// The turn's write-back lives in onEnd, which only fires once the stream is
// consumed. Captured here so the abort branch can be driven directly.
let capturedOnEnd: ((arg: any) => Promise<void>) | undefined;
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (...args: unknown[]) => streamText(...(args as [])),
    toUIMessageStream: (...args: unknown[]) => toUIMessageStream(...(args as [])),
    createUIMessageStream: (options: any) => {
      capturedOnEnd = options.onEnd;
      return actual.createUIMessageStream(options);
    },
  };
});

import { readFileSync } from "node:fs";
import { numCtxFor } from "@/lib/ai/numCtx";
import { resolveAiConfig } from "@/lib/ai/aiConfig";
import { POST } from "@/app/api/ai/chat/route";
import { auth } from "@/auth";
import { checkRateLimit } from "@/lib/ai/rate-limiter";
import { getModel } from "@/lib/ai/providers";
import { getChatConversation, saveChatConversation } from "@/actions/agentChat.actions";
import { buildAgentTools } from "@/lib/agent/tools";
import { statusOf } from "@/lib/aiUsage/tracker";
import {
  AGENT_CHAT_PASTE_TURN_SYSTEM_PROMPT,
  AGENT_CHAT_SYSTEM_PROMPT,
  AGENT_PASTE_ONLY_USER_MESSAGE,
  buildPageContextMessage,
} from "@/lib/agent/prompt";
import { APP_CONSTANTS } from "@/lib/constants";
import { AGENT_CHAT_TERMINAL_TOOLS } from "@/lib/agent/registry";
import { AGENT_PASTE_PART_TYPE, quizSaveInvokeParts } from "@/models/agent.model";

// signal is not optional on a real Request — the route composes the turn's
// abort signal from it so a client disconnect stops generation.
const req = (body: unknown) =>
  ({ json: async () => body, signal: new AbortController().signal }) as any;

const pasteMessage = (text: string) => ({
  id: "m1",
  role: "user",
  parts: [
    { type: "text", text: "add this job" },
    { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text, chars: text.length, truncated: false } },
  ],
});

describe("POST /api/ai/chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auth as any).mockResolvedValue({ user: { id: "user-1" } });
    (checkRateLimit as any).mockReturnValue({ allowed: true, remaining: 29, resetIn: 60000 });
    vi.mocked(resolveAiConfig).mockResolvedValue({
      ok: true,
      config: { provider: "ollama", modelName: "qwen3.5:9b", numCtx: numCtxFor("chat") },
    });
    (getModel as any).mockResolvedValue({ id: "fake-model" });
    (saveChatConversation as any).mockResolvedValue({ success: true, conversationId: "conv-1" });
    vi.mocked(getChatConversation).mockResolvedValue({ success: true, data: [] });
  });

  it("returns 401 without a session", async () => {
    (auth as any).mockResolvedValue(null);
    expect((await POST(req({ messages: [] }))).status).toBe(401);
  });

  it("returns 429 using the chat bucket, not the shared one", async () => {
    (checkRateLimit as any).mockReturnValue({ allowed: false, remaining: 0, resetIn: 30000 });
    expect((await POST(req({ messages: [] }))).status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith("user-1", "chat");
  });

  it("returns 400 for a malformed body", async () => {
    expect((await POST(req({ nope: true }))).status).toBe(400);
  });

  it("returns 400, not a 500, for messages the SDK cannot convert", async () => {
    // z.array(z.any()) lets this through; convertToModelMessages rejects on
    // the unknown role (correction #5), and that is a bad request.
    const res = await POST(req({ messages: [{ id: "m1", role: "wizard", parts: [{ type: "text", text: "hi" }] }] }));
    expect(res.status).toBe(400);
    expect(streamText).not.toHaveBeenCalled();
  });

  it("returns 503 when the provider credential is missing", async () => {
    (getModel as any).mockRejectedValue(new Error("Ollama credential not configured"));
    const res = await POST(req({ messages: [pasteMessage("posting")] }));
    expect(res.status).toBe(503);
  });

  it("persists the incoming messages BEFORE calling the model", async () => {
    const messages = [pasteMessage("the 6kb posting")];
    await POST(req({ messages }));
    expect(saveChatConversation).toHaveBeenCalled();
    const saveOrder = (saveChatConversation as any).mock.invocationCallOrder[0];
    const streamOrder = streamText.mock.invocationCallOrder[0];
    expect(saveOrder).toBeLessThan(streamOrder);
  });

  it("saves and runs the incoming messages when the stored copy cannot load", async () => {
    vi.mocked(getChatConversation).mockResolvedValue({ success: false, message: "Failed to load the conversation." });
    const messages = [pasteMessage("the 6kb posting")];
    const res = await POST(req({ messages }));
    expect(res.status).toBe(200);
    expect(saveChatConversation).toHaveBeenCalledWith(messages);
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("still answers when saving the conversation fails", async () => {
    (saveChatConversation as any).mockResolvedValueOnce({ success: false, message: "x" });
    const res = await POST(req({ messages: [pasteMessage("posting")] }));
    expect(res.status).toBe(200);
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  // Clear deletes the conversation row and the cancelled turn's onEnd fires
  // afterwards — writing there would restore exactly what was just deleted.
  it("does not write the turn back when it was cancelled", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const afterReceipt = (saveChatConversation as any).mock.calls.length;

    await capturedOnEnd!({
      messages: [pasteMessage("posting")],
      responseMessage: undefined,
      isAborted: true,
    });
    expect((saveChatConversation as any).mock.calls.length).toBe(afterReceipt);
  });

  it("does not write the turn back when a disconnect ends it before isAborted is set", async () => {
    const controller = new AbortController();
    await POST({ json: async () => ({ messages: [pasteMessage("posting")] }), signal: controller.signal } as any);
    const afterReceipt = (saveChatConversation as any).mock.calls.length;
    controller.abort();

    await capturedOnEnd!({ messages: [pasteMessage("posting")], responseMessage: undefined, isAborted: false });
    expect((saveChatConversation as any).mock.calls.length).toBe(afterReceipt);
  });

  it("still writes the turn back when it finished normally", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const afterReceipt = (saveChatConversation as any).mock.calls.length;

    await capturedOnEnd!({
      messages: [pasteMessage("posting")],
      responseMessage: undefined,
      isAborted: false,
    });
    expect((saveChatConversation as any).mock.calls.length).toBe(
      afterReceipt + 1,
    );
  });

  // The log line discriminates on result shape, not on a tool-name allowlist.
  // An allowlist logged get_resume as "duplicate" once; a fourth tool would
  // have re-run that bug with a successful write logged as a rejected one.
  it("logs a status-carrying result from an unrecognised tool by its status", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await POST(req({ messages: [pasteMessage("posting")] }));
    await capturedOnEnd!({
      messages: [],
      responseMessage: {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-match_job",
            toolCallId: "c1",
            state: "output-available",
            output: { status: "ok", score: 78 },
          },
        ],
      },
      isAborted: false,
    });
    const logged = info.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(logged).toMatchObject({ tool: "match_job", outcome: "ok" });
    expect(logged.sharedPrefixChars).toEqual(expect.any(Number));
    info.mockRestore();
  });

  it("still logs add_job's create/duplicate outcome, which carries no status", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await POST(req({ messages: [pasteMessage("posting")] }));
    await capturedOnEnd!({
      messages: [],
      responseMessage: {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-add_job",
            toolCallId: "c1",
            state: "output-available",
            output: { created: false, duplicateOf: { id: "j" } },
          },
        ],
      },
      isAborted: false,
    });
    const logged = info.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(logged).toMatchObject({ tool: "add_job", outcome: "duplicate" });
    info.mockRestore();
  });

  // Pasting and hitting Send without typing produces a message whose only
  // part is the chip. convertToModelMessages drops that custom data part, so
  // the message converts to empty content — and ollama-ai-provider-v2
  // serializes empty user content as [], which Ollama 400s on because its
  // content field is a string. The paste context message carries the posting,
  // so the empty shell has nothing left to say.
  it("never sends a contentless message when the user pastes without typing", async () => {
    const chipOnly = {
      id: "m1",
      role: "user",
      parts: [
        { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: "MARKER posting", chars: 14, truncated: false } },
      ],
    };
    await POST(req({ messages: [chipOnly] }));
    expect(streamText).toHaveBeenCalled();
    const sent = streamArgs().messages;
    const contentless = sent.filter(
      (m: any) => Array.isArray(m.content) && m.content.length === 0,
    );
    expect(contentless).toEqual([]);
    // The posting still has to reach the model, or we fixed it by muting it.
    expect(JSON.stringify(sent)).toContain("MARKER posting");
  });

  // The chip-only message is given a body rather than dropped. Dropping it
  // deleted a user turn that really happened, which moved the last-user
  // boundary back over an older assistant reply — and DeepSeek's thinking
  // mode requires reasoning_content on every assistant message after that
  // boundary, so a reasoning-free reply from two turns ago 400'd the request.
  it("keeps a chip-only user message in place so the turn boundary survives", async () => {
    const chipOnly = {
      id: "m3",
      role: "user",
      parts: [
        { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: "MARKER posting", chars: 14, truncated: false } },
      ],
    };
    await POST(
      req({
        messages: [
          { id: "m1", role: "user", parts: [{ type: "text", text: "hello" }] },
          { id: "m2", role: "assistant", parts: [{ type: "text", text: "I can add jobs." }] },
          chipOnly,
        ],
      }),
    );
    const sent = streamArgs().messages;
    const roles = sent.map((m: any) => m.role);
    // No assistant may sit after the last user message.
    expect(roles.lastIndexOf("user")).toBeGreaterThan(roles.lastIndexOf("assistant"));
    expect(sent[2]).toEqual({ role: "user", content: AGENT_PASTE_ONLY_USER_MESSAGE });
  });

  it("sends only the truncated head to the model, never the full paste", async () => {
    const posting = "HEAD_MARKER " + "x".repeat(APP_CONSTANTS.AGENT_CHAT_PASTE_HEAD_CHARS) + " TAIL_MARKER";
    await POST(req({ messages: [pasteMessage(posting)] }));
    const sent = JSON.stringify(streamArgs().messages);
    expect(sent).toContain("HEAD_MARKER");
    expect(sent).not.toContain("TAIL_MARKER");
  });

  it("hands the FULL pasted text to the tool factory", async () => {
    const posting = "HEAD_MARKER " + "x".repeat(APP_CONSTANTS.AGENT_CHAT_PASTE_HEAD_CHARS) + " TAIL_MARKER";
    await POST(req({ messages: [pasteMessage(posting)] }));
    // The factory is spied (partial module mock above) so the closure's text
    // is asserted directly — with the previous test, this pins the split:
    // head to the model, full text to the tool.
    expect(buildAgentTools).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", pastedText: posting }),
    );
    expect(Object.keys(streamArgs().tools)).toEqual([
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

  it("configures the loop bounds the design specifies", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const args = streamArgs();
    // isStepCount plus one stop condition per terminal tool.
    expect(args.stopWhen).toHaveLength(AGENT_CHAT_TERMINAL_TOOLS.length + 1);
    expect(args.temperature).toBe(0.1);
    expect(args.abortSignal).toBeDefined();
    expect(args.providerOptions.ollama.options.num_ctx).toBe(APP_CONSTANTS.AGENT_CHAT_NUM_CTX);
    // Ollama ignores the top-level temperature the provider sends
    expect(args.providerOptions.ollama.options.temperature).toBe(0.1);
    // qwen3.5 deliberates in the content channel when thinking is off, and
    // content and a tool call are mutually exclusive. Measured 1/7 vs 7/7.
    expect(args.providerOptions.ollama.think).toBe(true);
  });

  it("drops add_job's jobDescription rule and field together on a turn with a paste", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const args = streamArgs();
    expect(args.instructions).toBe(AGENT_CHAT_PASTE_TURN_SYSTEM_PROMPT);
    expect(args.tools.add_job.inputSchema.shape).not.toHaveProperty("jobDescription");
  });

  // qwen3.5 saves a pasted question list instead of asking what to do with it
  it("offers only the paste tools on the message that brings the paste", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    expect(streamArgs().activeTools).toEqual(["add_job", "add_question"]);
  });

  // Narrowed, qwen3.5 answered a reasoned Cancel by claiming the job was saved
  it("offers every tool when a reasoned Cancel resumes the paste turn", async () => {
    const messages = [
      pasteMessage("posting"),
      {
        id: "m2",
        role: "assistant",
        parts: [{ type: "tool-add_job", toolCallId: "c1", state: "approval-responded", input: { company: "Acme", jobTitle: "Eng" }, approval: { id: "a1", approved: false, reason: "Use the posting's salary" } }],
      },
    ];
    await POST(req({ messages }));
    expect(streamArgs().activeTools).toBeUndefined();
  });

  it("offers every tool on a later message while the paste is still live", async () => {
    const messages = [
      pasteMessage("posting"),
      { id: "m2", role: "assistant", parts: [{ type: "text", text: "Save these?" }] },
      { id: "m3", role: "user", parts: [{ type: "text", text: "Review my resume instead" }] },
    ];
    await POST(req({ messages }));
    const args = streamArgs();
    expect(args.instructions).toBe(AGENT_CHAT_PASTE_TURN_SYSTEM_PROMPT);
    expect(args.activeTools).toBeUndefined();
  });

  it("keeps add_job's jobDescription rule and field on a turn without a paste", async () => {
    await POST(req({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }] }));
    const args = streamArgs();
    expect(args.instructions).toBe(AGENT_CHAT_SYSTEM_PROMPT);
    expect(args.tools.add_job.inputSchema.shape).toHaveProperty("jobDescription");
  });

  // v7 runs only onEnd when both are set, and that is where usage is recorded.
  it("passes only the current AI SDK option names", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const args = streamArgs();
    expect(args.instructions).toEqual(expect.any(String));
    expect(args.onEnd).toEqual(expect.any(Function));
    expect(args).not.toHaveProperty("system");
    expect(args).not.toHaveProperty("onFinish");
    expect(args.include).toEqual({ rawChunks: true });
    expect(args.onStepEnd).toEqual(expect.any(Function));
    expect(args).not.toHaveProperty("includeRawChunks");
    expect(args).not.toHaveProperty("onStepFinish");
  });

  it("logs summed Ollama timings and independent per-step token maxima", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await POST(req({ messages: [pasteMessage("posting")] }));
    const { onChunk, onStepEnd } = streamArgs();
    const chunk = { type: "raw", rawValue: {
      done: true, prompt_eval_count: 3000,
      load_duration: 2_000_000, prompt_eval_duration: 3_000_000, eval_duration: 4_000_000,
    } };
    onChunk({ chunk });
    onChunk({ chunk });
    onStepEnd({ usage: { inputTokens: 5000, outputTokens: 900 } });
    onStepEnd({ usage: { inputTokens: 7000, outputTokens: 400 } });
    await capturedOnEnd!({ messages: [], isAborted: false });
    expect(info.mock.calls.at(-1)?.[1]).toMatchObject({
      loadMs: 4, promptEvalMs: 6, promptEvalTokens: 6000,
      evalMs: 8, maxStepPromptTokens: 7000, maxStepOutputTokens: 900,
    });
    info.mockRestore();
  });

  it("omits unavailable timing and usage fields", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await POST(req({ messages: [pasteMessage("posting")] }));
    await capturedOnEnd!({ messages: [], isAborted: false });
    const fields = info.mock.calls.at(-1)?.[1];
    expect(fields).not.toHaveProperty("loadMs");
    expect(fields).not.toHaveProperty("maxStepPromptTokens");
    expect(fields).not.toHaveProperty("maxStepOutputTokens");
    info.mockRestore();
  });

  // add_job is the only approval-gated tool; a bare boolean status would
  // normalize to none and let it run unasked.
  it("gates only add_job, by status, through toolApproval", async () => {
    await POST(req({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }] }));
    const { toolApproval } = streamArgs();
    expect(Object.keys(toolApproval)).toEqual(["add_job"]);
    await expect(toolApproval.add_job({ company: "Acme", jobTitle: "Engineer", jobDescription: "d" })).resolves.toBe("user-approval");
    await expect(toolApproval.add_job({ company: "Acme", jobTitle: "Engineer" })).resolves.toBe("not-applicable");
  });

  // ai@7 still falls back to a tool's deprecated needsApproval when
  // toolApproval has no entry, so a stray one would gate a tool unseen.
  it("leaves the gate to toolApproval: no built tool sets needsApproval", async () => {
    await POST(req({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }] }));
    const tools = (buildAgentTools as any).mock.results[0].value;
    const gated = Object.keys(tools).filter((name) => tools[name].needsApproval != null);
    expect(gated).toEqual([]);
  });

  it("gates a pasted posting even when the model sent no description", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    await expect(streamArgs().toolApproval.add_job({ company: "Acme", jobTitle: "Engineer" })).resolves.toBe("user-approval");
  });

  it("streams the UI from result.stream with the turn's tools", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    const [options] = toUIMessageStream.mock.calls[0]!;
    expect(options.stream).toBe(fakeStream);
    expect(options.tools).toBe(streamArgs().tools);
    expect(options.onError).toEqual(expect.any(Function));
  });

  // Without this the client aborting its fetch — stop(), Clear, closing the
  // panel — was invisible to the server and generation ran to the deadline.
  it("aborts the generation when the client disconnects", async () => {
    const controller = new AbortController();
    await POST({
      json: async () => ({ messages: [pasteMessage("posting")] }),
      signal: controller.signal,
    } as any);
    const { abortSignal } = streamArgs();
    expect(abortSignal.aborted).toBe(false);
    controller.abort();
    expect(abortSignal.aborted).toBe(true);
  });

  describe("adding from a quiz", () => {
    const questions = [{ question: "Why Postgres?", answer: "Joins and constraints." }];
    const click = { id: "k1", role: "user", parts: quizSaveInvokeParts("Add 1", questions, "click_1") };
    const stored = {
      id: "a1",
      role: "assistant" as const,
      parts: [{
        type: "tool-add_question" as const,
        toolCallId: "click_1",
        state: "output-available" as const,
        input: { questions },
        output: { items: [{ index: 1, question: "Why Postgres?", status: "saved" }] },
      }],
    };

    it("tells the tools the click came from a quiz", async () => {
      await (await POST(req({ messages: [click] }))).text().catch(() => {});
      expect(buildAgentTools).toHaveBeenCalledWith(expect.objectContaining({ fromQuiz: true }));
    });

    // Continue after Stop sends the same click again
    it("writes nothing when the click's result is already stored", async () => {
      vi.mocked(getChatConversation).mockResolvedValue({ success: true, data: [click as any, stored] });
      const body = await (await POST(req({ messages: [click] }))).text();
      expect(body).toContain('"status":"saved"');
      expect(buildAgentTools).not.toHaveBeenCalled();
      expect(saveChatConversation).not.toHaveBeenCalled();
    });
  });

  describe("turn deadline", () => {
    // A merged stream the test closes itself, so the turn stays open while the
    // deadline signal is driven.
    function holdTurnOpen() {
      let close!: () => void;
      toUIMessageStream.mockReturnValueOnce(
        new ReadableStream({ start: (c) => { close = () => c.close(); } }),
      );
      return () => close();
    }
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const timeoutParts = (body: string) =>
      body.split("data-turn-timeout").length - 1;

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("tells the client when the turn deadline fires", async () => {
      const deadline = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
      const close = holdTurnOpen();
      const response = await POST(req({ messages: [pasteMessage("posting")] }));
      const body = response.text();
      await tick();
      deadline.abort();
      close();
      const text = await body;
      expect(timeoutParts(text)).toBe(1);
      expect(text).not.toContain('"transient":false');
    });

    it("does not report a timeout on a client disconnect", async () => {
      const deadline = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
      const close = holdTurnOpen();
      const disconnect = new AbortController();
      const response = await POST({
        json: async () => ({ messages: [pasteMessage("posting")] }),
        signal: disconnect.signal,
      } as any);
      const body = response.text();
      await tick();
      disconnect.abort();
      deadline.abort();
      close();
      expect(timeoutParts(await body)).toBe(0);
    });

    it("detaches the timeout listener when the turn ends", async () => {
      const deadline = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
      const add = vi.spyOn(deadline.signal, "addEventListener");
      const remove = vi.spyOn(deadline.signal, "removeEventListener");
      const close = holdTurnOpen();
      const response = await POST(req({ messages: [pasteMessage("posting")] }));
      const body = response.text();
      await tick();
      close();
      await body;
      const listener = add.mock.calls.find(([type]) => type === "abort")![1];
      expect(remove).toHaveBeenCalledWith("abort", listener);
    });
  });

  it("returns 503 naming Settings when no model is configured, and never guesses one", async () => {
    vi.mocked(resolveAiConfig).mockResolvedValue({
      ok: false, reason: "no_model",
    });
    const res = await POST(req({ messages: [pasteMessage("posting")] }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/settings/i);
    expect(getModel).not.toHaveBeenCalled();
    expect(streamText).not.toHaveBeenCalled();
  });

  it("answers a retryable 503, not the Settings advice, when the AI settings cannot be read", async () => {
    vi.mocked(resolveAiConfig).mockRejectedValueOnce(new SyntaxError("Unexpected token"));
    const res = await POST(req({ messages: [pasteMessage("posting")] }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Couldn't load your AI settings. Try again in a moment.",
    });
    expect(streamText).not.toHaveBeenCalled();
  });

  it("uses the configured model exactly as configured", async () => {
    await POST(req({ messages: [pasteMessage("posting")] }));
    expect(resolveAiConfig).toHaveBeenCalledWith("user-1", "chat", { requireConfigured: true });
    expect(getModel).toHaveBeenCalledWith("ollama", "qwen3.5:9b", "user-1");
  });

  it("sends at most AGENT_CHAT_HISTORY_MESSAGES to the model", async () => {
    const many = Array.from({ length: APP_CONSTANTS.AGENT_CHAT_HISTORY_MESSAGES + 10 }, (_, i) => ({
      id: `m${i}`,
      role: "user",
      parts: [{ type: "text", text: `hello ${i}` }],
    }));
    await POST(req({ messages: many }));
    // windowMessages bounds the HISTORY. The route then injects the page line
    // on every user turn (and the paste head on a paste turn) on top of it.
    expect(streamArgs().messages.length).toBeLessThanOrEqual(
      APP_CONSTANTS.AGENT_CHAT_HISTORY_MESSAGES + 1,
    );
  });

  // The paste turn sends no jobDescription copy, so the retry reads it here
  it("puts the paste head back beside its own turn when a reasoned Cancel resumes the model", async () => {
    const messages = [
      pasteMessage("HEAD_MARKER posting body"),
      {
        id: "m2",
        role: "assistant",
        parts: [{ type: "tool-add_job", toolCallId: "c1", state: "approval-responded", input: { company: "Acme", jobTitle: "Eng" }, approval: { id: "a1", approved: false, reason: "Wrong company" } }],
      },
    ];
    await POST(req({ messages }));
    expect(streamText).toHaveBeenCalledTimes(1);
    const sent: { role: string }[] = streamArgs().messages;
    const pasted = sent.flatMap((m, i) => JSON.stringify(m).includes("<<<PASTED_") ? [i] : []);
    expect(pasted).toHaveLength(1);
    expect(JSON.stringify(sent[pasted[0]!])).toContain("HEAD_MARKER");
    expect(pasted[0]).toBeLessThan(sent.findIndex((m) => m.role === "assistant"));
  });

  it("ends a Cancel with no reason before loading AI settings, saving it as denied", async () => {
    vi.mocked(resolveAiConfig).mockResolvedValue({ ok: false, reason: "no_model" } as any);
    const messages = [
      { id: "m1", role: "user", parts: [{ type: "text", text: "add a job" }] },
      { id: "m2", role: "assistant", parts: [
        { type: "step-start" },
        { type: "tool-add_job", toolCallId: "c1", state: "approval-responded",
          input: { company: "Acme", jobTitle: "Eng", jobDescription: "d" }, approval: { id: "a1", approved: false } },
      ] },
    ];
    const res = await POST(req({ messages }));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('"type":"tool-output-denied"');
    expect(body).toContain('"toolCallId":"c1"');
    expect(resolveAiConfig).not.toHaveBeenCalled();
    expect(streamText).not.toHaveBeenCalled();
    expect(startAiCall).not.toHaveBeenCalled();
    // The first save already holds the terminal state, so a reload never shows "Waiting…".
    expect(saveChatConversation).toHaveBeenCalledTimes(1);
    const saved = (saveChatConversation as any).mock.calls[0][0];
    expect(saved.at(-1).parts.find((p: any) => p.toolCallId === "c1").state).toBe("output-denied");
  });

  // Defect A: the model replayed turn 1's no_job on turns 2 and 3 because
  // nothing in the later requests said the page had changed.
  it("tells the model which page the user is on, and sends no ids", async () => {
    await POST(
      req({
        messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "match this" }] }],
        pageContext: { route: "/dashboard/myjobs/job-9", jobId: "job-9" },
      }),
    );
    const sent = streamArgs().messages;
    expect(sent.at(-1).role).toBe("user");
    expect(sent.at(-1).content).toBe(
      buildPageContextMessage({ route: "/dashboard/myjobs/job-9", jobId: "job-9" }),
    );
    // The whole point of the fixed table: no client-supplied value travels.
    expect(JSON.stringify(sent)).not.toContain("job-9");
  });

  it("hands the chat-added job id to the tools, not to the model", async () => {
    await POST(
      req({
        messages: [
          { id: "m1", role: "user", parts: [{ type: "text", text: "add this job" }] },
          {
            id: "m2",
            role: "assistant",
            parts: [{
              type: "tool-add_job",
              toolCallId: "c1",
              state: "output-available",
              input: {},
              output: { created: true, jobId: "job-7", resolutions: [] },
            }],
          },
          { id: "m3", role: "user", parts: [{ type: "text", text: "what's the salary?" }] },
        ],
      }),
    );
    expect(buildAgentTools).toHaveBeenCalledWith(
      expect.objectContaining({ addedJobId: "job-7" }),
    );
    expect(String(streamArgs().instructions ?? streamArgs().system)).not.toContain("job-7");
  });

  it("keeps the pasted posting after the page line", async () => {
    await POST(
      req({
        messages: [pasteMessage("MARKER posting")],
        pageContext: { route: "/dashboard/myjobs" },
      }),
    );
    const contents = streamArgs().messages.map((m: any) =>
      typeof m.content === "string" ? m.content : JSON.stringify(m.content),
    );
    const pageIndex = contents.findIndex((c: string) =>
      c.includes("<page-context>"),
    );
    const pasteIndex = contents.findIndex((c: string) => c.includes("MARKER posting"));
    expect(pageIndex).toBeGreaterThan(-1);
    expect(pasteIndex).toBeGreaterThan(pageIndex);
  });

  // The approval-resume POST finishes a turn the user already spoke for.
  it("does not re-announce the page when the last message is the assistant's", async () => {
    await POST(
      req({
        messages: [
          { id: "m1", role: "user", parts: [{ type: "text", text: "add this job" }] },
          { id: "m2", role: "assistant", parts: [{ type: "text", text: "on it" }] },
        ],
        pageContext: { route: "/dashboard/myjobs/job-9", jobId: "job-9" },
      }),
    );
    const sent = JSON.stringify(streamArgs().messages);
    expect(sent).not.toContain("<page-context>");
  });

  describe("usage", () => {
    const finishTurn = (isAborted = false) =>
      capturedOnEnd!({ messages: [pasteMessage("posting")], responseMessage: undefined, isAborted });

    it("starts one agent_chat call with the chat num_ctx", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      expect(startAiCall).toHaveBeenCalledWith({
        userId: "user-1",
        feature: "agent_chat",
        provider: "ollama",
        model: "qwen3.5:9b",
        numCtx: APP_CONSTANTS.AGENT_CHAT_NUM_CTX,
      });
    });

    it("marks the first token on text or a tool call, not on reasoning", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      const { onChunk } = streamArgs();
      onChunk({ chunk: { type: "reasoning-delta", text: "hmm" } });
      // Ollama with think:true sends content "" beside every thinking chunk.
      onChunk({ chunk: { type: "text-delta", text: "" } });
      expect(markFirstToken).not.toHaveBeenCalled();
      onChunk({ chunk: { type: "tool-input-start" } });
      expect(markFirstToken).toHaveBeenCalledTimes(1);
      onChunk({ chunk: { type: "text-delta", text: "Hi" } });
      expect(markFirstToken).toHaveBeenCalledTimes(2);
    });

    it("records a finished turn with its total usage", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      streamArgs().onEnd({ usage: { inputTokens: 5000, outputTokens: 200 }, finishReason: "stop" });
      await finishTurn();
      const arg = finish.mock.calls[0][0];
      expect(arg).toMatchObject({
        usage: { inputTokens: 5000, outputTokens: 200 },
        finishReason: "stop",
        excludeMs: 0,
      });
      expect(statusOf(arg)).toBe("ok");
    });

    it("records a stopped turn with finished-step usage", async () => {
      const controller = new AbortController();
      await POST({ json: async () => ({ messages: [pasteMessage("posting")] }), signal: controller.signal } as any);
      streamArgs().onAbort({ steps: [{ usage: { inputTokens: 4000, outputTokens: 50 } }] });
      controller.abort();
      await finishTurn(true);
      const arg = finish.mock.calls[0][0];
      expect(arg.usage).toEqual({ inputTokens: 4000, outputTokens: 50 });
      expect(arg.abortedBy.aborted).toBe(true);
      expect(arg.abortedBy.reason.name).not.toBe("TimeoutError");
    });

    it("subtracts nested time from the turn", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      const { nestedGuard } = (buildAgentTools as any).mock.calls[0][0];
      nestedGuard.elapsedMs = 90_000;
      streamArgs().onEnd({ usage: {}, finishReason: "stop" });
      await finishTurn();
      expect(finish.mock.calls[0][0].excludeMs).toBe(90_000);
    });

    // A doStream throw (Ollama down, bad key) skips streamText's onEnd and
    // reaches the route only as an error part through toUIMessageStream.
    const streamError = (error: unknown) =>
      (toUIMessageStream.mock.calls as any)[0][0].onError(error);

    it("records a provider error before any step as error", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      streamError(new Error("connect ECONNREFUSED 127.0.0.1:11434"));
      await finishTurn();
      expect(statusOf(finish.mock.calls[0][0])).toBe("error");
    });

    it("records an error after a finished tool step as error, not ok", async () => {
      await POST(req({ messages: [pasteMessage("posting")] }));
      streamArgs().onEnd({ usage: { inputTokens: 900, outputTokens: 30 }, finishReason: "tool-calls" });
      streamError(new Error("connect ECONNREFUSED 127.0.0.1:11434"));
      await finishTurn();
      expect(statusOf(finish.mock.calls[0][0])).toBe("error");
    });

    it("records a disconnect as stopped before isAborted is set", async () => {
      const controller = new AbortController();
      await POST({ json: async () => ({ messages: [pasteMessage("posting")] }), signal: controller.signal } as any);
      streamArgs().onAbort({ steps: [{ usage: { inputTokens: 4000, outputTokens: 50 } }] });
      controller.abort();
      await finishTurn(false);
      const arg = finish.mock.calls[0][0];
      expect(statusOf(arg)).toBe("stopped");
      expect(arg.usage).toEqual({ inputTokens: 4000, outputTokens: 50 });
    });
  });
});

it("the route never calls the model itself", () => {
  expect(readFileSync("src/app/api/ai/chat/route.ts", "utf8")).not.toContain("streamText");
});
