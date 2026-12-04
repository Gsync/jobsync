import type { UIMessage } from "ai";

function textOf(parts: UIMessage["parts"]): string | undefined {
  const text = parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
  return text || undefined;
}

// A Confirm resumes on the assistant's message, so it has no user text
export function turnInputText(messages: UIMessage[]): string | undefined {
  const last = messages.at(-1);
  return last?.role === "user" ? textOf(last.parts) : undefined;
}

// A resumed message keeps its earlier parts, which an earlier trace holds
export function turnOutputText(messages: UIMessage[], response: UIMessage): string | undefined {
  const last = messages.at(-1);
  const earlier = last?.role === "assistant" ? last.parts.length : 0;
  return textOf(response.parts.slice(earlier));
}
