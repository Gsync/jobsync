import type { QuizQuestion } from "@/models/quiz.model";

// Read from the model's text; checkQuizQuestion decides whether it is usable
export type RawQuizQuestion = Omit<QuizQuestion, "difficulty"> & { difficulty: string };

type FieldName = "topic" | "difficulty" | "skills" | "question" | "options" | "explanation" | "correct";
type Fields = Partial<Record<FieldName, string[]>>;

const HEADING = /^#{2,4}\s+Question(?:\s+\d+)?\s*:?\s*$/i;
const NAMES = "Topic|Difficulty|Skills|Question|Options|Explanation|Correct";
const FIELD = new RegExp(`^\\s*(?:\\*\\*(${NAMES})(?::\\*\\*|\\*\\*:)|(${NAMES}):)\\s*(.*)$`, "i");
const OPTION = /^\s*(?:[-*]\s+)?(?:\*\*([A-Z])[).]\*\*|([A-Z])[).])\s*(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})([^`]*)$/;
const LETTERS = "ABCD";

// The fence still open after this line, or null
function fenceAfter(line: string, open: string | null): string | null {
  const match = line.match(FENCE);
  if (!match) return open;
  const [, marks, info] = match;
  if (!open) return marks;
  const closes = marks[0] === open[0] && marks.length >= open.length && !info.trim();
  return closes ? null : open;
}

function readField(line: string, current?: FieldName): { name: FieldName; value: string } | null {
  const match = line.match(FIELD);
  if (!match) return null;
  const name = (match[1] ?? match[2]).toLowerCase() as FieldName;
  // An explanation may hold a line that looks like another field
  if (current === "explanation" && name !== "correct") return null;
  return { name, value: match[3] };
}

/**
 * Splits streamed text into complete question blocks and the unfinished tail.
 * Only whole lines count, so chunk boundaries never change the result.
 */
export function takeQuizBlocks(text: string, finished: boolean): { blocks: string[]; rest: string } {
  const lines = text.split("\n");
  const partial = finished ? "" : lines.pop()!;
  const blocks: string[] = [];
  let open: string[] | null = null;
  let fence: string | null = null;

  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    if (!fence && HEADING.test(line)) {
      if (open) blocks.push(open.join("\n"));
      open = [line];
      continue;
    }
    if (!open) continue;
    open.push(line);
    if (!fence && readField(line)?.name === "correct") {
      blocks.push(open.join("\n"));
      open = null;
      continue;
    }
    fence = fenceAfter(line, fence);
  }

  return { blocks, rest: open ? [...open, partial].join("\n") : partial };
}

function splitFields(block: string): { fields: Fields; codeBlocks: string[][] } {
  const fields: Fields = {};
  const codeBlocks: string[][] = [];
  let current: FieldName | undefined;
  let fence: string | null = null;

  for (const line of block.split(/\r?\n/)) {
    const wasOpen = fence !== null;
    fence = fenceAfter(line, fence);
    const fenced = wasOpen || fence !== null;
    if (fenced && current === "question") {
      if (!wasOpen) codeBlocks.push([]);
      if (fence) codeBlocks.at(-1)!.push(line);
      continue;
    }
    const field = fenced ? null : readField(line, current);
    if (field) {
      current = field.name;
      fields[current] = [field.value];
    } else if (current) {
      fields[current]!.push(line);
    }
  }
  return { fields, codeBlocks };
}

// The first line is the opening fence, whose info string names the language
function readCode([opening, ...lines]: string[]): QuizQuestion["code"] {
  const text = lines.join("\n");
  if (!text.trim()) return undefined;
  const language = opening.match(FENCE)![2].trim().split(/\s+/)[0];
  return language ? { text, language } : { text };
}

function readOptions(lines: string[]): string[] | null {
  const matches = lines.filter((line) => line.trim()).map((line) => line.match(OPTION));
  const letters = matches.map((match) => match?.[1] ?? match?.[2] ?? "?").join("");
  if (letters !== LETTERS) return null;
  return matches.map((match) => match![3].trim());
}

function readCorrect(lines: string[]): number {
  const letter = lines.join(" ").replace(/\*/g, "").trim().match(/^([A-D])[).]?$/i);
  return letter ? LETTERS.indexOf(letter[1].toUpperCase()) : -1;
}

export function parseQuizBlock(block: string): RawQuizQuestion | null {
  const { fields, codeBlocks } = splitFields(block);
  const { topic, difficulty, skills, question, options, explanation, correct } = fields;
  if (!topic || !difficulty || !skills || !question || !options || !explanation || !correct) return null;
  if (codeBlocks.length > 1) return null;

  const optionTexts = readOptions(options);
  const correctIndex = readCorrect(correct);
  if (!optionTexts || correctIndex === -1) return null;

  const code = codeBlocks.length ? readCode(codeBlocks[0]) : undefined;
  const inline = (lines: string[]) => lines.join(" ").trim();
  return {
    question: inline(question),
    ...(code && { code }),
    options: optionTexts,
    correct: correctIndex,
    explanation: explanation.join("\n").trim(),
    topic: inline(topic),
    difficulty: inline(difficulty),
    skills: inline(skills).split(",").map((skill) => skill.trim()).filter(Boolean),
  };
}
