import { isDeepStrictEqual } from "node:util";
import {
  asSchema, generateId, isToolUIPart, type ModelMessage, type ToolSet,
  type UIMessage, type UIMessageStreamWriter,
} from "ai";
import {
  AGENT_DIRECT_INVOKE_PART_TYPE, AGENT_TOOL_PROGRESS_PART_TYPE, HELD_CHOICE_FAILED_TEXT,
  HELD_CHOICE_STALE_TARGET_TEXT, type AgentAddJobResult, type AgentAddQuestionResult, type QuizRequest,
} from "@/models/agent.model";
import { FOREIGN_MERGE_ID } from "@/lib/questions/decide";
import { isDirectInvokeTool, type AgentToolName } from "../registry";
import type { buildAgentToolApproval } from "../tools";

type DirectCall = {
  toolName: AgentToolName;
  toolCallId: string;
  input: unknown;
  approval?: { confirmedInput: unknown };
  // A held-question click: it ends on its own result or error, never the model
  heldChoice?: { malformed: boolean };
  // A quiz button's own job, kept out of the tool's input
  quiz?: QuizRequest;
  // An add from a quiz card, which saves similar questions as new
  fromQuiz?: true;
};

// A tool that finished after cancellation, so the turn can still record it.
export type CommittedOutput = {
  toolName: AgentToolName; toolCallId: string; input: unknown; output: unknown; progress?: unknown;
};

// messages resumes the model; without them the turn is over.
export type DirectRun = { messages?: ModelMessage[]; committed?: CommittedOutput };

const HELD_CHOICE_ID = /^[A-Za-z0-9_-]{1,64}$/;

// A bad client id gets a fresh one only so its error card can render
function heldChoiceCall(data: { toolCallId?: unknown; input?: unknown; fromQuiz?: unknown }): DirectCall {
  const id = data.toolCallId;
  if (typeof id !== "string" || !HELD_CHOICE_ID.test(id)) {
    return { toolName: "add_question", toolCallId: generateId(), input: undefined, heldChoice: { malformed: true } };
  }
  const fromQuiz = data.fromQuiz === true && { fromQuiz: true as const };
  return { toolName: "add_question", toolCallId: id, input: data.input, heldChoice: { malformed: false }, ...fromQuiz };
}

// An unusable job id becomes "", which matches no job. Left out, the quiz
// would fall back to the open page's job.
function quizCall({ jobId, more }: { jobId?: unknown; more?: unknown }): DirectCall {
  const quiz: QuizRequest = {
    ...(jobId !== undefined && { jobId: typeof jobId === "string" ? jobId : "" }),
    ...(more === true && { more }),
  };
  return { toolName: "start_quiz", toolCallId: generateId(), input: {}, quiz };
}

// A well-formed click id, looked up in the stored chat before it runs again
export function heldChoiceIdOf(message?: UIMessage): string | undefined {
  // Unvalidated client input; a malformed message is left for the SDK's 400
  if (!Array.isArray(message?.parts)) return;
  const call = directCallFor(message);
  return call?.heldChoice?.malformed === false ? call.toolCallId : undefined;
}

export function directCallFor(message?: UIMessage): DirectCall | undefined {
  if (message?.role === "assistant") {
    const step = message.parts.findLastIndex(part => part.type === "step-start");
    const calls = message.parts.slice(step + 1).filter(isToolUIPart);
    const [part] = calls;
    if (calls.length === 1 && part.type === "tool-add_job" &&
        part.state === "approval-responded" && part.approval.approved === true) {
      return {
        toolName: "add_job",
        toolCallId: part.toolCallId,
        input: Object.hasOwn(part.approval, "inputSchemaInput") ? part.approval.inputSchemaInput : part.input,
        approval: { confirmedInput: part.input },
      };
    }
    return;
  }
  if (message?.role !== "user") return;
  const part = message.parts.find(p => p.type === AGENT_DIRECT_INVOKE_PART_TYPE);
  if (part?.type !== AGENT_DIRECT_INVOKE_PART_TYPE) return;
  const data = part.data as {
    toolName?: string; toolCallId?: unknown; input?: { resumeTitle?: unknown }; jobId?: unknown; more?: unknown;
    fromQuiz?: unknown;
  } | null;
  if (data?.toolName === "add_question") return heldChoiceCall(data);
  if (data?.toolName === "start_quiz") return quizCall(data);
  if (typeof data?.toolName !== "string" || !isDirectInvokeTool(data.toolName)) return;
  const title = data.input?.resumeTitle;
  if (title !== undefined && (typeof title !== "string" || !title.trim())) return;
  return { toolName: data.toolName, toolCallId: generateId(), input: data.input };
}

// A blank Cancel is a stop; the model only retries when it has a reason.
export function reasonlessCancelFor(message?: UIMessage): string | undefined {
  if (message?.role !== "assistant") return;
  const step = message.parts.findLastIndex(part => part.type === "step-start");
  const calls = message.parts.slice(step + 1).filter(isToolUIPart);
  const [part] = calls;
  if (calls.length !== 1 || part.type !== "tool-add_job") return;
  if (part.state !== "approval-responded" || part.approval.approved !== false) return;
  const { reason } = part.approval;
  if (reason !== undefined && (typeof reason !== "string" || reason.trim())) return;
  return part.toolCallId;
}

// Tools hold this writer, so a committed result can keep its last steps.
export function recordToolProgress(writer: UIMessageStreamWriter) {
  const last = new Map<string, unknown>();
  const recording: UIMessageStreamWriter = {
    ...writer,
    write: (chunk) => {
      if (chunk.type === AGENT_TOOL_PROGRESS_PART_TYPE && chunk.id) last.set(chunk.id, chunk.data);
      writer.write(chunk);
    },
  };
  return { writer: recording, lastProgress: (toolCallId: string) => last.get(toolCallId) };
}

// Only a finished write is worth saving; a cut-off generation is not.
function completedWrite(toolName: AgentToolName, output: unknown): boolean {
  if (toolName === "add_job") {
    const result = output as AgentAddJobResult | undefined;
    return result?.created === true || result?.duplicateOf !== undefined;
  }
  // A partial batch counts: its saved items must not be written twice
  if (toolName === "add_question") {
    return (output as AgentAddQuestionResult).items.some(item => item.status === "saved" || item.status === "merged");
  }
  const result = output as { status?: string; saved?: boolean } | undefined;
  return result?.status === "ok" && result.saved === true;
}

function endFailedChoice(writer: UIMessageStreamWriter, toolCallId: string): DirectRun {
  writer.write({ type: "start" });
  writer.write({
    type: "tool-input-error", toolCallId, toolName: "add_question", input: {}, errorText: HELD_CHOICE_FAILED_TEXT,
  });
  writer.write({ type: "finish", finishReason: "error" });
  return {};
}

// The click offered only current matches, so a foreign id means the bank moved
function withStaleTargets(output: AgentAddQuestionResult): AgentAddQuestionResult {
  const items = output.items.map((item) => item.status === "invalid" && item.error === FOREIGN_MERGE_ID
    ? { ...item, error: HELD_CHOICE_STALE_TARGET_TEXT, userFacing: true as const }
    : item);
  return { ...output, items };
}

// A completed tool result beside the approval tells the SDK it already ran.
export async function runToolDirect({
  call, tools, toolApproval, writer, lastProgress, messages, abortSignal, onError,
}: {
  call: DirectCall;
  tools: ToolSet;
  toolApproval: ReturnType<typeof buildAgentToolApproval>;
  writer: UIMessageStreamWriter;
  lastProgress: (toolCallId: string) => unknown;
  messages: ModelMessage[];
  abortSignal: AbortSignal;
  onError: (error: unknown) => string;
}): Promise<DirectRun> {
  const { toolName, toolCallId, approval, heldChoice } = call;
  const tool = tools[toolName];
  const parsed = heldChoice?.malformed ? undefined : await asSchema(tool.inputSchema).validate?.(call.input);
  if (!parsed?.success) return heldChoice ? endFailedChoice(writer, toolCallId) : { messages };
  // Schema transforms must reproduce the exact operation the user approved.
  if (approval && !isDeepStrictEqual(structuredClone(parsed.value), structuredClone(approval.confirmedInput))) {
    return { messages };
  }
  if (!approval && (await toolApproval[toolName]?.(parsed.value)) === "user-approval") return { messages };
  abortSignal.throwIfAborted();
  if (!approval) {
    writer.write({ type: "start" });
    writer.write({ type: "tool-input-available", toolCallId, toolName, input: parsed.value });
  }
  let output;
  try {
    output = await tool.execute!(parsed.value, { toolCallId, messages, abortSignal, context: {} });
    if (heldChoice) output = withStaleTargets(output);
  } catch (error) {
    if (abortSignal.aborted) {
      writer.write({ type: "abort" });
      return {};
    }
    writer.write({ type: "tool-output-error", toolCallId, errorText: onError(error) });
    writer.write({ type: "finish", finishReason: "error" });
    return {};
  }
  writer.write({ type: "tool-output-available", toolCallId, output });
  // A finished write already happened, so cancellation must not discard it.
  // Carried uncancelled too: a disconnect can still land before onEnd.
  const run: DirectRun = completedWrite(toolName, output)
    ? { committed: { toolName, toolCallId, input: parsed.value, output, progress: lastProgress(toolCallId) } }
    : {};
  if (abortSignal.aborted) {
    writer.write({ type: "abort" });
    return run;
  }
  if (approval && output?.validationError) {
    const last = messages.at(-1);
    if (last?.role !== "tool") throw new Error("Missing approval response");
    return { messages: [...messages.slice(0, -1), { ...last, content: [...last.content, {
      type: "tool-result", toolName, toolCallId, output: { type: "json", value: output },
    }] }] };
  }
  writer.write({ type: "finish", finishReason: "stop" });
  return run;
}
