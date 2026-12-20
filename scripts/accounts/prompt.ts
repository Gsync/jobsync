import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export function requireTty(isTTY: boolean | undefined): void {
  if (!isTTY) throw new Error("This command needs an interactive terminal: run it with docker exec -it.");
}

function ask(question: string, hidden: boolean): Promise<string> {
  requireTty(process.stdin.isTTY);
  const output = hidden ? new Writable({ write(_chunk, _encoding, done) { done(); } }) : process.stderr;
  const reader = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve, reject) => {
    reader.once("close", () => reject(new Error("Input cancelled.")));
    reader.once("SIGINT", () => reader.close());
    if (hidden) process.stderr.write(question);
    reader.question(hidden ? "" : question, answer => {
      resolve(answer);
      reader.close();
      if (hidden) process.stderr.write("\n");
    });
  });
}

export function promptHidden(question: string): Promise<string> {
  return ask(question, true);
}

export function promptText(question: string): Promise<string> {
  return ask(question, false);
}
