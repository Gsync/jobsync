import { encodePhoenixSpan } from "@/lib/telemetry/openInference";
import { APP_CONSTANTS } from "@/lib/constants";

const MAX = APP_CONSTANTS.TELEMETRY_MAX_ATTR_CHARS;
const HALF_EMOJI = "x😀".slice(0, 2);

function span(overrides: Record<string, unknown> = {}) {
  return {
    name: "agent.chat.turn",
    traceId: "5b8aa5a2d2c872e8321cf37308d69df2",
    spanId: "051581bf3cb55c13",
    startedAt: 1_756_500_000_000,
    endedAt: 1_756_500_001_000,
    attrs: {},
    ...overrides,
  } as any;
}

const LLM = { name: "agent.nested.match_job", model: { "gen_ai.request.model": "qwen3.5:9b" } };

function llmSpan(attrs: Record<string, unknown>) {
  return span({ name: LLM.name, attrs: { ...LLM.model, ...attrs } });
}

describe("encodePhoenixSpan", () => {
  it("maps ids, times and parent", () => {
    const encoded = encodePhoenixSpan(span({ parentSpanId: "1111111111111111" }));
    expect(encoded.name).toBe("agent.chat.turn");
    expect(encoded.context).toEqual({
      trace_id: "5b8aa5a2d2c872e8321cf37308d69df2",
      span_id: "051581bf3cb55c13",
    });
    expect(encoded.parent_id).toBe("1111111111111111");
    expect(encoded.start_time).toBe("2025-08-29T20:40:00.000Z");
    expect(encoded.end_time).toBe("2025-08-29T20:40:01.000Z");
  });

  it("omits parent_id on a root span", () => {
    expect(encodePhoenixSpan(span())).not.toHaveProperty("parent_id");
  });

  it("reports an error", () => {
    const failed = encodePhoenixSpan(span({ error: true, errorMessage: "boom" }));
    expect(failed.status_code).toBe("ERROR");
    expect(failed.status_message).toBe("boom");

    const fine = encodePhoenixSpan(span());
    expect(fine.status_code).toBe("OK");
    expect(fine.status_message).toBe("");
  });

  it.each([
    ["agent.chat.turn", { "gen_ai.request.model": "m" }, "AGENT"],
    ["agent.tool.add_job", {}, "TOOL"],
    ["scraper.match", { "gen_ai.request.model": "m" }, "LLM"],
    ["automation.run", {}, "CHAIN"],
  ])("picks the kind of %s", (name, attrs, kind) => {
    expect(encodePhoenixSpan(span({ name, attrs })).span_kind).toBe(kind);
  });

  it("does not show a refused generation as a model call", () => {
    const encoded = encodePhoenixSpan(llmSpan({ "jobsync.nested.status": "busy" }));
    expect(encoded.span_kind).toBe("CHAIN");
    expect(encoded.attributes["jobsync.nested.status"]).toBe("busy");
  });

  it("puts token counts on LLM spans only", () => {
    const usage = {
      "gen_ai.usage.input_tokens": 10,
      "gen_ai.usage.output_tokens": 5,
      "gen_ai.usage.total_tokens": 15,
    };
    const nested = encodePhoenixSpan(llmSpan(usage)).attributes;
    expect(nested["llm.token_count.prompt"]).toBe(10);
    expect(nested["llm.token_count.completion"]).toBe(5);
    expect(nested["llm.token_count.total"]).toBe(15);

    const turn = encodePhoenixSpan(span({ attrs: { ...LLM.model, ...usage } })).attributes;
    expect(
      Object.keys(turn).filter((key) => /^(llm\.token_count|gen_ai\.usage)/.test(key)),
    ).toEqual([]);
  });

  it("maps provider, model and settings on every kind", () => {
    const { attributes } = encodePhoenixSpan(
      span({
        attrs: {
          ...LLM.model,
          "gen_ai.system": "ollama",
          "gen_ai.request.temperature": 0.1,
          "jobsync.ollama.num_ctx": 8192,
        },
      }),
    );
    expect(attributes).toEqual({
      "llm.provider": "ollama",
      "llm.model_name": "qwen3.5:9b",
      "llm.invocation_parameters": '{"temperature":0.1,"num_ctx":8192}',
    });
  });

  it("drops prompt content from non-LLM spans", () => {
    const { attributes } = encodePhoenixSpan(
      span({
        attrs: {
          "gen_ai.prompt": { system: "S", prompt: "secret prompt" },
          "gen_ai.completion": "secret answer",
          "gen_ai.response.tool_calls": [{ toolName: "secret_tool", input: {} }],
        },
      }),
    );
    expect(JSON.stringify(attributes)).not.toContain("secret");
  });

  it("sends one attribute set per message", () => {
    const { attributes } = encodePhoenixSpan(
      llmSpan({
        "gen_ai.prompt": {
          system: "S",
          prompt: [
            { role: "user", content: [{ type: "text", text: "hi" }] },
            {
              role: "assistant",
              content: [
                { type: "reasoning", text: "thinking" },
                { type: "text", text: "looking" },
                { type: "tool-call", toolCallId: "c1", toolName: "get_resume", input: { a: 1 } },
              ],
            },
            {
              role: "tool",
              content: [
                {
                  type: "tool-result",
                  toolCallId: "c1",
                  toolName: "get_resume",
                  output: { type: "json", value: { title: "CV" } },
                },
              ],
            },
          ],
        },
      }),
    );
    const at = (n: number, key: string) => attributes[`llm.input_messages.${n}.message.${key}`];

    expect(at(0, "role")).toBe("system");
    expect(at(0, "content")).toBe("S");
    expect(at(1, "role")).toBe("user");
    expect(at(1, "content")).toBe("hi");
    expect(at(2, "role")).toBe("assistant");
    expect(at(2, "content")).toBe("looking");
    expect(at(2, "tool_calls.0.tool_call.function.name")).toBe("get_resume");
    expect(at(2, "tool_calls.0.tool_call.function.arguments")).toBe('{"a":1}');
    expect(at(3, "role")).toBe("tool");
    expect(at(3, "content")).toContain('"title":"CV"');
    expect(attributes["input.value"]).toBe(at(3, "content"));
    expect(JSON.stringify(attributes)).not.toContain("thinking");
  });

  it("sends a plain prompt string as a user message", () => {
    const { attributes } = encodePhoenixSpan(
      llmSpan({ "gen_ai.prompt": { system: "S", prompt: "text" } }),
    );
    expect(attributes["llm.input_messages.0.message.role"]).toBe("system");
    expect(attributes["llm.input_messages.1.message.role"]).toBe("user");
    expect(attributes["llm.input_messages.1.message.content"]).toBe("text");
    expect(attributes["input.value"]).toBe("text");
  });

  it("sends the answer and its tool calls as one output message", () => {
    const { attributes } = encodePhoenixSpan(
      llmSpan({
        "gen_ai.completion": "done",
        "gen_ai.response.tool_calls": [{ toolName: "get_resume", input: { a: 1 } }],
      }),
    );
    const message = "llm.output_messages.0.message";
    expect(attributes[`${message}.role`]).toBe("assistant");
    expect(attributes[`${message}.content`]).toBe("done");
    expect(attributes["output.value"]).toBe("done");
    expect(attributes[`${message}.tool_calls.0.tool_call.function.name`]).toBe("get_resume");
    expect(attributes[`${message}.tool_calls.0.tool_call.function.arguments`]).toBe('{"a":1}');
  });

  it("gives an answer made only of tool calls its role", () => {
    const { attributes } = encodePhoenixSpan(
      llmSpan({ "gen_ai.response.tool_calls": [{ toolName: "get_resume", input: {} }] }),
    );
    expect(attributes["llm.output_messages.0.message.role"]).toBe("assistant");
  });

  it("keeps decimals as numbers", () => {
    expect(encodePhoenixSpan(span({ attrs: { "jobsync.x": 0.1 } })).attributes["jobsync.x"]).toBe(0.1);
  });

  it("turns objects into JSON text", () => {
    const { attributes } = encodePhoenixSpan(span({ attrs: { "output.value": { a: 1 } } }));
    expect(attributes["output.value"]).toBe('{"a":1}');
  });

  it("skips empty values", () => {
    const { attributes } = encodePhoenixSpan(span({ attrs: { a: undefined, b: null, c: false } }));
    expect(attributes).toEqual({ c: false });
  });

  it("cuts long text without leaving half an emoji", () => {
    const { attributes } = encodePhoenixSpan(
      span({ attrs: { "output.value": "x".repeat(MAX - 1) + "😀" } }),
    );
    const value = String(attributes["output.value"]);
    expect(value).toHaveLength(MAX);
    expect(value.endsWith("�")).toBe(true);
    expect(attributes["jobsync.telemetry.capped_attrs"]).toBe("output.value");
  });

  it("cleans half an emoji in short text", () => {
    const encoded = encodePhoenixSpan(
      llmSpan({
        "jobsync.x": HALF_EMOJI,
        "jobsync.y": { nested: HALF_EMOJI },
        "gen_ai.prompt": { prompt: [{ role: "user", content: HALF_EMOJI }] },
      }),
    );
    expect(encoded.attributes["jobsync.x"]).toBe("x�");
    expect(encoded.attributes["jobsync.y"]).toBe('{"nested":"x�"}');
    expect(encoded.attributes["llm.input_messages.0.message.content"]).toBe("x�");

    const failed = encodePhoenixSpan(
      span({ name: HALF_EMOJI, error: true, errorMessage: HALF_EMOJI }),
    );
    expect(failed.name).toBe("x�");
    expect(failed.status_message).toBe("x�");
  });
});
