import type { QuizQuestion } from "@/models/quiz.model";

// Inline code keeps its meaning; everything else must survive markdown as typed
export function literalMarkdown(text: string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[!-/:-@[-`{-~]/g, "\\$&")))
    .join("");
}

export function fencedCode({ text, language = "" }: NonNullable<QuizQuestion["code"]>): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}

// What the question bank stores for a missed question
export function buildQuizAnswer(
  q: Pick<QuizQuestion, "code" | "options" | "correct" | "explanation">,
): string {
  const answer = `**Answer:** ${literalMarkdown(q.options[q.correct])}`;
  return [...(q.code ? [fencedCode(q.code)] : []), answer, q.explanation].join("\n\n");
}
