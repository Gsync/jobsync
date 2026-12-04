import { APP_CONSTANTS } from "@/lib/constants";
import type { Attrs, QueuedSpan } from "./otlp";

export type PhoenixSpan = {
  name: string;
  context: { trace_id: string; span_id: string };
  span_kind: "AGENT" | "TOOL" | "LLM" | "CHAIN";
  parent_id?: string;
  start_time: string;
  end_time: string;
  status_code: "OK" | "ERROR";
  status_message: string;
  attributes: Record<string, string | number | boolean>;
};

type ToolCall = { toolName: string; input?: unknown };

type MessagePart = {
  type: string;
  text?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
};

type Message = { role: string; content: string | MessagePart[] };

type Prompt = { system?: string; prompt?: string | Message[] };

// Read here, replaced by OpenInference keys, so never sent under these names.
const MAPPED_KEYS = new Set([
  "gen_ai.system",
  "gen_ai.request.model",
  "gen_ai.request.temperature",
  "jobsync.ollama.num_ctx",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.total_tokens",
  "gen_ai.prompt",
  "gen_ai.completion",
  "gen_ai.response.tool_calls",
]);

function spanKind({ name, attrs }: QueuedSpan): PhoenixSpan["span_kind"] {
  if (attrs["jobsync.nested.status"] === "busy") return "CHAIN";
  if (name === "agent.chat.turn") return "AGENT";
  if (name.startsWith("agent.tool.")) return "TOOL";
  return attrs["gen_ai.request.model"] === undefined ? "CHAIN" : "LLM";
}

// JSON.stringify would turn half an emoji into a \ud83d escape.
function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    typeof item === "string" ? item.toWellFormed() : item,
  );
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : toJson(value);
}

function partsOf(message: Message): MessagePart[] {
  return typeof message.content === "string"
    ? [{ type: "text", text: message.content }]
    : message.content;
}

function messageText(message: Message): string {
  const parts = partsOf(message);
  if (message.role === "tool") {
    return toJson(
      parts.filter((part) => part.type === "tool-result").map((part) => part.output),
    );
  }
  return parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function toolCallAttrs(prefix: string, calls: ToolCall[]): Attrs {
  return Object.fromEntries(
    calls.flatMap((call, n) => {
      const key = `${prefix}.tool_calls.${n}.tool_call.function`;
      return [
        [`${key}.name`, call.toolName],
        [`${key}.arguments`, asText(call.input)],
      ];
    }),
  );
}

function messageAttrs(message: Message, index: number): Attrs {
  const key = `llm.input_messages.${index}.message`;
  const calls = partsOf(message).filter((part) => part.type === "tool-call");
  return {
    [`${key}.role`]: message.role,
    [`${key}.content`]: messageText(message),
    ...toolCallAttrs(key, calls as ToolCall[]),
  };
}

function inputAttrs(value: unknown): Attrs {
  const { system, prompt } = (value ?? {}) as Prompt;
  const history: Message[] =
    typeof prompt === "string" ? [{ role: "user", content: prompt }] : (prompt ?? []);
  const messages: Message[] =
    system === undefined ? history : [{ role: "system", content: system }, ...history];
  const last = messages.at(-1);
  return {
    ...Object.assign({}, ...messages.map(messageAttrs)),
    "input.value": last && messageText(last),
  };
}

function outputAttrs(attrs: Attrs): Attrs {
  const text = attrs["gen_ai.completion"];
  const calls = attrs["gen_ai.response.tool_calls"];
  if (text === undefined && calls === undefined) return {};
  const key = "llm.output_messages.0.message";
  return {
    [`${key}.role`]: "assistant",
    [`${key}.content`]: text,
    ...toolCallAttrs(key, (calls ?? []) as ToolCall[]),
    "output.value": text,
  };
}

function modelAttrs(attrs: Attrs): Attrs {
  const temperature = attrs["gen_ai.request.temperature"];
  const num_ctx = attrs["jobsync.ollama.num_ctx"];
  const hasParameters = temperature !== undefined || num_ctx !== undefined;
  return {
    "llm.provider": attrs["gen_ai.system"],
    "llm.model_name": attrs["gen_ai.request.model"],
    "llm.invocation_parameters": hasParameters ? { temperature, num_ctx } : undefined,
  };
}

// Phoenix adds tokens across a trace, so only the model call may carry them.
function llmAttrs(attrs: Attrs): Attrs {
  return {
    "llm.token_count.prompt": attrs["gen_ai.usage.input_tokens"],
    "llm.token_count.completion": attrs["gen_ai.usage.output_tokens"],
    "llm.token_count.total": attrs["gen_ai.usage.total_tokens"],
    ...inputAttrs(attrs["gen_ai.prompt"]),
    ...outputAttrs(attrs),
  };
}

function encodeAttrs(attrs: Attrs): PhoenixSpan["attributes"] {
  const out: PhoenixSpan["attributes"] = {};
  const capped: string[] = [];
  for (const [key, raw] of Object.entries(attrs)) {
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "number" || typeof raw === "boolean") {
      out[key] = raw;
      continue;
    }
    const text = asText(raw);
    if (text.length > APP_CONSTANTS.TELEMETRY_MAX_ATTR_CHARS) capped.push(key);
    out[key] = text.slice(0, APP_CONSTANTS.TELEMETRY_MAX_ATTR_CHARS).toWellFormed();
  }
  if (capped.length) out["jobsync.telemetry.capped_attrs"] = capped.join(",");
  return out;
}

export function encodePhoenixSpan(span: QueuedSpan): PhoenixSpan {
  const kind = spanKind(span);
  const unmapped = Object.fromEntries(
    Object.entries(span.attrs).filter(([key]) => !MAPPED_KEYS.has(key)),
  );
  return {
    name: span.name.toWellFormed(),
    context: { trace_id: span.traceId, span_id: span.spanId },
    span_kind: kind,
    ...(span.parentSpanId ? { parent_id: span.parentSpanId } : {}),
    start_time: new Date(span.startedAt).toISOString(),
    end_time: new Date(span.endedAt).toISOString(),
    status_code: span.error ? "ERROR" : "OK",
    status_message: span.error ? (span.errorMessage ?? "").toWellFormed() : "",
    attributes: encodeAttrs({
      ...unmapped,
      ...modelAttrs(span.attrs),
      ...(kind === "LLM" ? llmAttrs(span.attrs) : {}),
    }),
  };
}
