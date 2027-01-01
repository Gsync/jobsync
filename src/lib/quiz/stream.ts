import { stripThinking } from "@/lib/ai/stripThinking";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import { parseQuizBlock, takeQuizBlocks } from "@/lib/quiz/parse";
import { checkQuizQuestion } from "@/lib/quiz/validate";
import type { QuizQuestion } from "@/models/quiz.model";

type QuizCollector = {
  push(delta: string): QuizQuestion[]; // newly accepted questions
  startCall(): void; // drops an unfinished tail before the extra call
  end(): QuizQuestion[]; // the call finished: accept a last block without a newline
  readonly accepted: readonly QuizQuestion[];
  readonly dropped: readonly string[]; // reasons, for the log
};

function shuffleOptions(question: QuizQuestion, random: () => number): QuizQuestion {
  const order = question.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    ...question,
    options: order.map((i) => question.options[i]),
    correct: order.indexOf(question.correct),
  };
}

export function createQuizCollector({
  target,
  asked,
  random = Math.random,
}: {
  target: number;
  asked: readonly string[]; // question texts already used for this job
  random?: () => number; // injected in tests
}): QuizCollector {
  const seen = new Set(asked.map(normalizeQuestionText));
  const accepted: QuizQuestion[] = [];
  const dropped: string[] = [];
  let text = ""; // everything this call has sent
  let blocksRead = 0;

  function accept(block: string): QuizQuestion[] {
    if (accepted.length >= target) return [];
    const raw = parseQuizBlock(block);
    const checked = raw ? checkQuizQuestion(raw, seen) : { ok: false as const, reason: "unreadable block" };
    if (!checked.ok) {
      dropped.push(checked.reason);
      return [];
    }
    const question = shuffleOptions(checked.question, random);
    seen.add(normalizeQuestionText(question.question));
    accepted.push(question);
    return [question];
  }

  function read(finished: boolean): { added: QuizQuestion[]; rest: string } {
    const { blocks, rest } = takeQuizBlocks(stripThinking(text), finished);
    const added = blocks.slice(blocksRead).flatMap(accept);
    blocksRead = blocks.length;
    return { added, rest };
  }

  function closeCall(finished: boolean): QuizQuestion[] {
    const { added, rest } = read(finished);
    if (rest.trim() && accepted.length < target) dropped.push("unfinished block");
    text = "";
    blocksRead = 0;
    return added;
  }

  return {
    push(delta) {
      text += delta;
      // A block completes only at a line end, so skip the re-read until one
      return delta.includes("\n") ? read(false).added : [];
    },
    startCall() {
      closeCall(false);
    },
    end: () => closeCall(true),
    accepted,
    dropped,
  };
}
