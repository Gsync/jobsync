import { useRef, useState } from "react";
import { generateId } from "ai";
import { Button } from "@/components/ui/button";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { heldQuestionInvokeParts } from "@/models/agent.model";
import { buildHeldSubmission, type HeldPick } from "./heldQuestionPicks";
import { SAVE_AS_NEW, SKIP } from "@/lib/questions/choices";
import {
  hasCapabilities,
  targetChoices,
  type HeldItem,
  type HeldOutcome,
  type HeldSource,
} from "@/components/agent/agent-chat-messages/heldQuestions";

const quoted = (text: string) => `“${text}”`;

function HeldEntry({ held, changed }: { held: HeldItem; changed: ReadonlySet<string> }) {
  const question = quoted(held.question);
  if (!hasCapabilities(held)) {
    return <li>{question}</li>;
  }
  if (held.status === "exists") {
    const choices = [...targetChoices(held.existing, changed), SKIP];
    return <li>{`${question} is already in your bank: ${choices.join(", ")}.`}</li>;
  }
  if (!held.hasIncomingAnswer) {
    const matches = held.candidates.map((c) => quoted(c.question)).join(", ");
    return <li>{`${question} looks like ${matches}: ${SAVE_AS_NEW} or ${SKIP}.`}</li>;
  }
  return (
    <li>
      {`${question} looks like a saved question:`}
      <ul className="ml-3 mt-0.5 space-y-0.5">
        {held.candidates.map((c) => (
          <li key={c.id}>{`${quoted(c.question)}: ${targetChoices(c, changed).join(", ")}`}</li>
        ))}
      </ul>
      {`Or ${SAVE_AS_NEW}, or ${SKIP}.`}
    </li>
  );
}

export function HeldQuestionFallback({ outcome }: { outcome: HeldOutcome }) {
  return (
    <div
      role="note"
      aria-label="Questions waiting on your reply"
      className="rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
    >
      <p>Not saved yet. Reply with what you&apos;d like to do:</p>
      <ul className="mt-1 space-y-1">
        {outcome.waiting.map((held) => (
          <HeldEntry key={held.question} held={held} changed={outcome.changed} />
        ))}
      </ul>
    </div>
  );
}

type Selection = { entry: HeldSource; pick: HeldPick };

function samePick(current: HeldPick | undefined, choice: HeldPick) {
  if (choice.kind === "merge") {
    return current?.kind === "merge" && current.mode === choice.mode && current.questionId === choice.questionId;
  }
  return current?.kind === choice.kind;
}

function targetsOwnedByOthers(selections: Selection[], question: string, changed: ReadonlySet<string>) {
  const owners = new Map<string, string>();
  for (const { entry, pick } of selections) {
    if (pick.kind === "merge" && !owners.has(pick.questionId)) owners.set(pick.questionId, entry.held.question);
  }
  const restricted = new Set(changed);
  for (const [id, owner] of owners) {
    if (owner !== question) restricted.add(id);
  }
  return restricted;
}

function ChoiceRow({ held, restricted, selected, batch, disabled, onPick }: {
  held: HeldItem;
  restricted: ReadonlySet<string>;
  selected?: HeldPick;
  batch: boolean;
  disabled: boolean;
  onPick: (pick: HeldPick) => void;
}) {
  const button = (label: string, pick: HeldPick) => {
    const pressed = samePick(selected, pick);
    return <Button key={label} type="button" variant={pressed ? "default" : "outline"} size="sm"
      disabled={disabled} aria-pressed={batch ? pressed : undefined} onClick={() => onPick(pick)}>
      {label}
    </Button>;
  };
  const targets = held.status === "exists" ? [held.existing] : held.candidates;
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">{held.question}</legend>
      {targets.map(target => (
        <fieldset key={target.id} className="ml-2">
          <legend className="text-muted-foreground">{target.question}</legend>
          <div className="flex flex-wrap gap-1">
            {(held.status === "exists" || held.hasIncomingAnswer) && targetChoices(target, restricted).map((label, i) =>
              button(label, { kind: "merge", questionId: target.id, mode: i === 0 ? "append" : "replace" }))}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-1">
        {held.status === "similar" && button(SAVE_AS_NEW, { kind: "new" })}
        {button(SKIP, { kind: "skip" })}
      </div>
    </fieldset>
  );
}

export function HeldQuestionChoices({ waiting, changed }: { waiting: HeldSource[]; changed: ReadonlySet<string> }) {
  const { sendMessage, seedExchange, preflight } = useAgentChat();
  const [selections, setSelections] = useState<Selection[]>([]);
  const sent = useRef(false);
  const batch = waiting.length > 1;

  function submit(choices: Selection[]) {
    if (sent.current || !preflight.ok || choices.length !== waiting.length) return;
    sent.current = true;
    const { text, questions, skipped } = buildHeldSubmission(choices);
    if (questions.length === 0) {
      seedExchange(text, `Skipped ${skipped.map(quoted).join(", ")}.`);
      return;
    }
    sendMessage({ parts: heldQuestionInvokeParts(text, questions, generateId()) });
  }

  function select(entry: HeldSource, pick: HeldPick) {
    const next = { entry, pick };
    if (!batch) return submit([next]);
    setSelections(previous => {
      const matches = (item: Selection) => item.entry.held.question === entry.held.question;
      const current = previous.find(matches)?.pick;
      // Editing the same target keeps its ownership and execution position.
      if (current?.kind === "merge" && pick.kind === "merge" && current.questionId === pick.questionId) {
        return previous.map(item => matches(item) ? next : item);
      }
      return [...previous.filter(item => !matches(item)), next];
    });
  }

  return (
    <div role="note" aria-label="Questions waiting on your reply" className="space-y-3 rounded-md border p-3 text-sm">
      {waiting.map(entry => (
        <ChoiceRow key={entry.held.question} held={entry.held} batch={batch} disabled={!preflight.ok}
          restricted={targetsOwnedByOthers(selections, entry.held.question, changed)}
          selected={selections.find(item => item.entry.held.question === entry.held.question)?.pick}
          onPick={pick => select(entry, pick)} />
      ))}
      {batch && <Button type="button" size="sm" disabled={!preflight.ok || selections.length !== waiting.length}
        onClick={() => submit(selections)}>Save choices</Button>}
    </div>
  );
}
