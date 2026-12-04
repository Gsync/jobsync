import type { UIMessage } from "ai";
import { turnInputText, turnOutputText } from "@/lib/agent/turn/turnContent";

const text = (value: string) => ({ type: "text" as const, text: value });
const message = (role: "user" | "assistant", parts: UIMessage["parts"], id = `${role}-1`): UIMessage => ({ id, role, parts });

describe("turnInputText", () => {
  it("is the user's text, without other parts", () => {
    const parts = [text("first"), { type: "data-paste", data: { text: "posting" } }, text("second")] as UIMessage["parts"];
    expect(turnInputText([message("user", parts)])).toBe("first\nsecond");
  });

  it.each([
    ["a Confirm", [message("user", [text("add it")]), message("assistant", [text("Confirm?")])]],
    ["a user message without text", [message("user", [])]],
  ])("is undefined for %s", (_name, messages) => {
    expect(turnInputText(messages)).toBeUndefined();
  });
});

describe("turnOutputText", () => {
  const question = message("user", [text("add it")]);

  it("is the reply's text", () => {
    const reply = message("assistant", [{ type: "step-start" }, text("Hello"), { type: "step-start" }, text("again")]);
    expect(turnOutputText([question], reply)).toBe("Hello\nagain");
  });

  it("leaves out text a resumed message already had", () => {
    const resumed = message("assistant", [text("Adding it now.")]);
    const reply = message("assistant", [...resumed.parts, text("Added.")]);
    expect(turnOutputText([question, resumed], reply)).toBe("Added.");
  });

  it("is undefined when the turn added no text", () => {
    const resumed = message("assistant", [text("Adding it now.")]);
    expect(turnOutputText([question, resumed], resumed)).toBeUndefined();
  });
});
