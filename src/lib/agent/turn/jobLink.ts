import "server-only";

import { generateId, type UIMessage, type UIMessageStreamWriter } from "ai";
import { importPosting, type PostingSelection } from "@/lib/jobs/import/posting";

const LINKS = /https?:\/\/[^\s<>\]"']+/gi;
const ADD = /^(?:please\s+)?(?:add|save|track|import)\b/i;
const REFER = /^(?:please\s+)?(?:(?:use|open|read|check|try)\s+(?:(?:the|this|that)\s+)?(?:job\s+)?(?:link|url)\b|(?:retry|try again)[.!?\s]*$)/i;

function userText(message?: UIMessage) {
  return message?.role === "user"
    ? message.parts.flatMap(part => part.type === "text" ? [part.text] : []).join("\n").trim()
    : "";
}

function linksIn(text: string) {
  return [...text.matchAll(LINKS)].map(([match]) => {
    const url = match.replace(/[.,;!?]+$/, "");
    // A closing Markdown delimiter is not part of the URL. Keep balanced parens.
    return url.endsWith(")") && !url.includes("(") ? url.slice(0, -1) : url;
  });
}

function requestedLink(messages: UIMessage[]) {
  const text = userText(messages.at(-1));
  const links = linksIn(text);
  if (links.length === 1) {
    const link = links[0]!;
    if (text === link || text === `<${link}>` || ADD.test(text) || REFER.test(text)) return link;
  }
  if (links.length === 0 && REFER.test(text)) {
    const previous = messages.findLast((message, index) => index < messages.length - 1 && message.role === "user");
    const recent = linksIn(userText(previous));
    if (recent.length === 1) return recent[0];
  }
}

export async function offerJobFromLink(
  messages: UIMessage[], writer: UIMessageStreamWriter, signal: AbortSignal, select: PostingSelection,
): Promise<boolean> {
  const link = requestedLink(messages);
  if (!link) return false;
  const result = await importPosting(link, AbortSignal.any([signal, AbortSignal.timeout(20_000)]), select);
  if (signal.aborted) return true;

  writer.write({ type: "start" });
  writer.write({ type: "start-step" });
  const say = (delta: string) => {
    const id = generateId();
    writer.write({ type: "text-start", id });
    writer.write({ type: "text-delta", id, delta });
    writer.write({ type: "text-end", id });
  };
  if (result.kind === "draft") {
    if (result.closed) say("This posting appears to be closed. You can still review it and save it if you want to track it.");
    const toolCallId = generateId();
    writer.write({ type: "tool-input-available", toolCallId, toolName: "add_job", input: result.draft });
    writer.write({ type: "tool-approval-request", toolCallId, approvalId: generateId() });
  } else {
    const paste = "Paste the job posting here and I’ll use it with the link you already sent.";
    const fallback = {
      multiple: "This page lists multiple vacancies. Send the link to the individual posting you want to add.",
      restricted: "I can only read public job posting links. Send a public link or paste the posting text.",
      blocked: `The site didn’t allow me to read this posting. ${paste}`,
      closed: `This posting appears to be closed and its details aren’t available. ${paste}`,
      unreadable: `I couldn’t read a complete job posting from that page. ${paste}`,
    };
    say(fallback[result.kind]);
  }
  writer.write({ type: "finish-step" });
  writer.write({ type: "finish", finishReason: result.kind === "draft" ? "tool-calls" : "stop" });
  return true;
}
