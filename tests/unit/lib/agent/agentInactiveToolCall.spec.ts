import { isStepCount, simulateReadableStream, streamText, tool, type ToolSet } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { buildAgentActiveTools, buildAgentStopWhen } from "@/lib/agent/tools";
import { AGENT_TOOL_NAMES } from "@/lib/agent/registry";
import { AGENT_PASTE_PART_TYPE } from "@/models/agent.model";

// The real SDK: a call to a tool the paste message does not offer comes back
// invalid, and a terminal tool's stop condition must not end the turn on it.
const usage = {
  inputTokens: { total: 10, noCache: 10 },
  outputTokens: { total: 5, text: 5 },
  totalTokens: 15,
} as any;

const finish = (unified: string) => ({ type: "finish", finishReason: { unified, raw: undefined }, usage });

function reviewThenReplyModel() {
  let calls = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      calls++;
      const chunks = calls === 1
        ? [{ type: "tool-call", toolCallId: "c1", toolName: "review_resume", input: "{}" }, finish("tool-calls")]
        : [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "I can only add the job or its questions here." },
          { type: "text-end", id: "t1" },
          finish("stop"),
        ];
      return { stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...chunks] as any }) };
    },
  });
}

const execute = vi.fn(async () => ({ status: "ok" }));
const tools: ToolSet = Object.fromEntries(
  AGENT_TOOL_NAMES.map((name) => [name, tool({ inputSchema: z.object({}), execute })]),
);

const pasteMessage = {
  id: "m1",
  role: "user" as const,
  parts: [
    { type: "text" as const, text: "Does my resume cover this?" },
    { type: AGENT_PASTE_PART_TYPE, id: "p1", data: { id: "p1", text: "posting", chars: 7, truncated: false } },
  ],
};

describe("a call to a tool the paste message does not offer", () => {
  it("is not run, and the model still replies", async () => {
    const result = streamText({
      model: reviewThenReplyModel(),
      messages: [{ role: "user", content: "Does my resume cover this?" }],
      tools,
      activeTools: buildAgentActiveTools(pasteMessage as any),
      stopWhen: [isStepCount(5), ...buildAgentStopWhen()],
    });
    await result.consumeStream();
    expect(execute).not.toHaveBeenCalled();
    expect(await result.steps).toHaveLength(2);
    expect(await result.text).toContain("only add the job");
  });
});
