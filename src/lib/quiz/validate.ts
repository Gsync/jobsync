import { APP_CONSTANTS } from "@/lib/constants";
import { sanitizeString } from "@/lib/postgresText";
import { buildAnswerHtml } from "@/lib/questions/renderAnswer";
import { normalizeQuestionText } from "@/lib/questions/similarity";
import type { RawQuizQuestion } from "@/lib/quiz/parse";
import { buildQuizAnswer } from "@/lib/quiz/savedAnswer";
import { QUIZ_DIFFICULTIES, type QuizQuestion } from "@/models/quiz.model";

const {
  MIN_QUESTION_LENGTH,
  MAX_QUESTION_LENGTH,
  MIN_QUESTION_ANSWER_LENGTH,
  MAX_QUESTION_ANSWER_LENGTH,
  QUIZ_MAX_SKILLS,
} = APP_CONSTANTS;

// Shuffling moves the options, so an explanation that says "option B" is wrong
const NAMES_LETTER =
  /\b(?:[Oo]ption|[Aa]nswer|[Cc]hoice)s?\s+[("'*`]*[A-D]\b|\b[A-D]\)?(?:,? (?:and |or )?\(?[A-D]\)?)* (?:is|are) (?:the |both |all )?(?:correct|right|wrong|incorrect)\b/;
// "The answer is B", "Answer: B". A is also a word, so it needs an end after it
const GIVES_LETTER =
  /\b(?:[Oo]ption|[Aa]nswer|[Cc]hoice)s?(?:\s+is:?|:)\s+[("'*`]*(?:[B-D]\b(?![-+#])|A(?=[)"'*`.,;:]|\s*$))/;
// "Both A and B", "A and C", "Option B", "All of the above"
const REFERS_BY_LETTER =
  /\b(?:[Bb]oth|[Ee]ither|[Nn]either|[Oo]nly|[Oo]ptions?) [A-D]\b|^[A-D](?:,? (?:and |or |& )?[A-D])+\.?$/;
const REFERS_TO_ALL = /\b(?:all|both|any|none|neither) of (?:the above\b|(?:these|the others?)\.?$)/i;

const clean = (text: string) => sanitizeString(text).trim();
const within = (text: string, min: number, max: number) => text.length >= min && text.length <= max;

// Formatting around a lone letter would hide it from the checks above
const plainLetters = (text: string) => text.replace(/([*_`]+)([A-D])\1/g, "$2");

function namesOptionLetter(explanation: string): boolean {
  return [explanation, plainLetters(explanation)].some((text) => NAMES_LETTER.test(text) || GIVES_LETTER.test(text));
}

function refersToOption(option: string): boolean {
  return REFERS_BY_LETTER.test(plainLetters(option)) || REFERS_TO_ALL.test(option);
}

function optionsProblem(options: string[]): string | null {
  if (options.length !== 4) return "not four options";
  if (options.some((option) => !option)) return "empty option";
  if (new Set(options).size !== options.length) return "same option twice";
  if (options.some(refersToOption)) return "refers to another option";
  return null;
}

// The bank limits both the markdown it is sent and the HTML it stores
function savedAnswerFits(question: QuizQuestion): boolean {
  const markdown = buildQuizAnswer(question);
  return [markdown, buildAnswerHtml([markdown])].every((text) =>
    within(text, MIN_QUESTION_ANSWER_LENGTH, MAX_QUESTION_ANSWER_LENGTH),
  );
}

export function checkQuizQuestion(
  raw: RawQuizQuestion,
  seen: ReadonlySet<string>,
): { ok: true; question: QuizQuestion } | { ok: false; reason: string } {
  const drop = (reason: string) => ({ ok: false, reason }) as const;

  const text = clean(raw.question);
  if (!within(text, MIN_QUESTION_LENGTH, MAX_QUESTION_LENGTH)) return drop("question length");
  if (seen.has(normalizeQuestionText(text))) return drop("repeat");

  const options = raw.options.map(clean);
  const problem = optionsProblem(options);
  if (problem) return drop(problem);

  const difficulty = QUIZ_DIFFICULTIES.find((d) => d.toLowerCase() === clean(raw.difficulty).toLowerCase());
  if (!difficulty) return drop("unknown difficulty");
  const topic = clean(raw.topic);
  if (!topic) return drop("no topic");
  const skills = raw.skills.map(clean).filter(Boolean).slice(0, QUIZ_MAX_SKILLS);
  if (skills.length === 0) return drop("no skills");

  const explanation = clean(raw.explanation);
  if (!explanation) return drop("no explanation");
  if (namesOptionLetter(explanation)) return drop("explanation names an option letter");

  const question: QuizQuestion = {
    question: text,
    ...(raw.code && { code: { ...raw.code, text: sanitizeString(raw.code.text) } }),
    options,
    correct: raw.correct,
    explanation,
    topic,
    difficulty,
    skills,
  };
  if (!savedAnswerFits(question)) return drop("saved answer length");
  return { ok: true, question };
}
