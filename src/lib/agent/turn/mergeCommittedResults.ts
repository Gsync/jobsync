import { createUIMessageStream, createUIMessageStreamResponse, isToolUIPart, type UIMessage } from "ai";

type Part = UIMessage["parts"][number];

// After Stop the browser still holds a call the server already finished.
export function mergeCommittedResults(incoming: UIMessage[], stored: UIMessage[]): UIMessage[] {
  const finished = new Map<string, Part>();
  for (const part of stored.flatMap(message => message.parts ?? [])) {
    if (isToolUIPart(part) && part.state === "output-available") finished.set(part.toolCallId, part);
  }
  if (finished.size === 0) return incoming;
  // Unvalidated client input; a malformed message is left for the SDK's 400.
  return incoming.map(message => Array.isArray(message?.parts)
    ? { ...message, parts: message.parts.map(part => committedOr(part, finished)) }
    : message);
}

// A direct run streams its input before execute, so Stop leaves input-available
const STALE_STATES = new Set(["approval-responded", "input-available"]);

function committedOr(part: Part, finished: Map<string, Part>): Part {
  if (!isToolUIPart(part) || !STALE_STATES.has(part.state)) return part;
  const stored = finished.get(part.toolCallId);
  return stored?.type === part.type ? stored : part;
}

type StoredChoice = { messageId: string; toolCallId: string; input: unknown; output: unknown };

// Only the stored chat counts; a result the browser sends proves nothing
export function committedChoice(stored: UIMessage[], toolCallId: string): StoredChoice | undefined {
  for (const message of stored) {
    for (const part of message.parts) {
      if (!isToolUIPart(part) || part.type !== "tool-add_question" || part.toolCallId !== toolCallId) continue;
      if (part.state !== "output-available") continue;
      return { messageId: message.id, toolCallId, input: part.input, output: part.output };
    }
  }
  return undefined;
}

// The click already ran, so its stored result streams instead of a second run
export function replayCommittedChoice({ messageId, toolCallId, input, output }: StoredChoice): Response {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: "start", messageId });
        writer.write({ type: "tool-input-available", toolCallId, toolName: "add_question", input });
        writer.write({ type: "tool-output-available", toolCallId, output });
        writer.write({ type: "finish", finishReason: "stop" });
      },
    }),
  });
}
