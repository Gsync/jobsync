import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wrapJobPostingForModel } from '../../src/lib/agent/memory/paste.server';
import { TECHNICAL_QUIZ_SYSTEM_PROMPT } from '../../src/lib/ai/prompts/technical-quiz/system';
import { buildTechnicalQuizPrompt } from '../../src/lib/ai/prompts/technical-quiz/user';
import { APP_CONSTANTS, TEMPERATURES } from '../../src/lib/constants';
import { fencedCode } from '../../src/lib/quiz/savedAnswer';
import { createQuizCollector } from '../../src/lib/quiz/stream';
import type { QuizQuestion } from '../../src/models/quiz.model';

// One quiz per posting and model, read by the app's own collector. Prints how
// many questions were usable and how fast they came, and writes a sheet per
// model for a person to mark: only a person can tell whether a key is correct.
// Usage: npm run eval:technical-quiz -- [--openai-compatible]
//   --openai-compatible: the local server in place of Ollama
// Sheets and raw responses go to evals/technical-quiz/tmp/ (gitignored).

type Message = { role: 'system' | 'user'; content: string };
type Chunk = { text: string; finishReason?: string };
type Provider = { label: string; stream: (messages: Message[]) => AsyncGenerator<Chunk> };
type Run = {
  posting: string; questions: QuizQuestion[]; dropped: readonly string[]; arrivals: number[]; finishReason: string; raw: string;
};

process.loadEnvFile(join(__dirname, '../../.env'));

const OLLAMA_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const COMPATIBLE_URL = process.env.EVAL_OPENAI_COMPATIBLE_BASE_URL ?? 'http://localhost:8000/v1';
const COMPATIBLE_MODEL = process.env.EVAL_OPENAI_COMPATIBLE_MODEL ?? 'Qwen3.5-9B-MLX-4bit';
const TARGET = APP_CONSTANTS.QUIZ_QUESTION_COUNT;
const TEMPERATURE = TEMPERATURES.ANALYSIS;
const OUT_DIR = join(__dirname, 'tmp');
const POSTINGS = {
  'senior backend': '../job-match/fixtures/backend-job.txt',
  'senior frontend': 'fixtures/senior-frontend.txt',
  'junior data analyst': 'fixtures/junior-data-analyst.txt',
  devops: 'fixtures/devops.txt',
  'mechanical engineer': 'fixtures/mechanical-engineer.txt',
};

async function* postForLines(name: string, url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(APP_CONSTANTS.AI_QUIZ_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}: ${await res.text()}`);
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of res.body!) {
    const lines = (buffer + decoder.decode(bytes, { stream: true })).split(/\r?\n/);
    buffer = lines.pop()!;
    yield* lines.filter((line) => line.trim());
  }
  if (buffer.trim()) yield buffer;
}

async function* streamOpenAiChat(name: string, url: string, apiKey: string, body: Record<string, unknown>): AsyncGenerator<Chunk> {
  const request = { ...body, temperature: TEMPERATURE, stream: true };
  for await (const line of postForLines(name, `${url}/chat/completions`, { Authorization: `Bearer ${apiKey}` }, request)) {
    const data = line.replace(/^data:\s*/, '');
    if (!line.startsWith('data:') || data === '[DONE]') continue;
    const choice = (JSON.parse(data) as { choices: { delta?: { content?: string }; finish_reason?: string }[] }).choices[0];
    if (choice) yield { text: choice.delta?.content ?? '', finishReason: choice.finish_reason };
  }
}

// As the app: ollama-ai-provider-v2 sends think:false
async function* streamOllama(messages: Message[]): AsyncGenerator<Chunk> {
  const body = {
    model: 'qwen3.5:9b', messages, stream: true, think: false,
    options: { temperature: TEMPERATURE, num_ctx: 16384 },
  };
  for await (const line of postForLines('Ollama', `${OLLAMA_URL}/api/chat`, {}, body)) {
    const data = JSON.parse(line) as { message?: { content?: string }; done_reason?: string; error?: string };
    if (data.error) throw new Error(`Ollama: ${data.error}`);
    yield { text: data.message?.content ?? '', finishReason: data.done_reason };
  }
}

// As the app: nothing about thinking is sent, so DeepSeek uses its default
const DEEPSEEK: Provider = {
  label: 'deepseek-v4-flash',
  stream: (messages) => streamOpenAiChat('DeepSeek', 'https://api.deepseek.com', process.env.DEEPSEEK_API_KEY ?? '', {
    model: 'deepseek-v4-flash', messages,
  }),
};
const LOCAL: Provider = process.argv.includes('--openai-compatible')
  ? {
      label: 'openai-compatible',
      stream: (messages) => streamOpenAiChat('openai-compatible', COMPATIBLE_URL, 'none', {
        model: COMPATIBLE_MODEL, messages, chat_template_kwargs: { enable_thinking: false },
      }),
    }
  : { label: 'ollama-qwen3.5-9b', stream: streamOllama };

async function runQuiz(provider: Provider, posting: string, file: string): Promise<Run> {
  const jobText = wrapJobPostingForModel(readFileSync(join(__dirname, file), 'utf8')).block;
  const messages: Message[] = [
    { role: 'system', content: TECHNICAL_QUIZ_SYSTEM_PROMPT },
    { role: 'user', content: buildTechnicalQuizPrompt({ jobText, count: TARGET, asked: [] }) },
  ];
  const quiz = createQuizCollector({ target: TARGET, asked: [] });
  const arrivals: number[] = [];
  let raw = '';
  let finishReason = 'none';
  const started = Date.now();
  const record = (questions: QuizQuestion[]) => arrivals.push(...questions.map(() => (Date.now() - started) / 1000));

  try {
    for await (const chunk of provider.stream(messages)) {
      raw += chunk.text;
      finishReason = chunk.finishReason ?? finishReason;
      record(quiz.push(chunk.text));
    }
    record(quiz.end());
  } catch (error) {
    // Keep what arrived, as the app does, and go on to the next posting
    finishReason = `failed: ${String(error)}`;
  }
  return { posting, questions: [...quiz.accepted], dropped: quiz.dropped, arrivals, finishReason, raw };
}

function timing(arrivals: number[]): string {
  if (arrivals.length === 0) return 'no questions';
  const first = `question 1 after ${arrivals[0].toFixed(1)}s`;
  const gaps = arrivals.slice(1).map((at, i) => at - arrivals[i]);
  if (gaps.length === 0) return first;
  const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  return `${first}, then ${average.toFixed(1)}s each on average, longest ${Math.max(...gaps).toFixed(1)}s`;
}

function summary({ questions, dropped, arrivals, finishReason }: Run): string {
  return [
    `valid ${questions.length}/${TARGET}, finish reason ${finishReason}`,
    `dropped ${dropped.length}${dropped.length ? `: ${dropped.join(', ')}` : ''}`,
    timing(arrivals),
  ].join('\n  ');
}

function questionSheet(q: QuizQuestion, index: number): string {
  const options = q.options.map((option, i) => `- ${'ABCD'[i]}) ${option}${i === q.correct ? '  **<-- marked correct**' : ''}`);
  return [
    `### ${index + 1}. ${q.question}`,
    `${q.topic} · ${q.difficulty} · ${q.skills.join(', ')}`,
    ...(q.code ? [fencedCode(q.code)] : []),
    options.join('\n'),
    `Explanation: ${q.explanation}`,
    'Key correct? ____  Standalone? ____  On topic? ____',
  ].join('\n\n');
}

function modelSheet(label: string, runs: Run[]): string {
  const intro = '"Key correct?" is no for a wrong key, no correct option or more than one correct option. Note a misleading explanation separately.';
  const sections = runs.map((run) => [`## ${run.posting}`, summary(run).replace(/\n {2}/g, '\n\n'), ...run.questions.map(questionSheet)].join('\n\n'));
  return [`# Technical quiz: ${label}`, intro, ...sections].join('\n\n') + '\n';
}

async function measurePosting(provider: Provider, [posting, file]: [string, string]): Promise<Run> {
  const run = await runQuiz(provider, posting, file);
  console.log(`\n${provider.label} · ${posting}\n  ${summary(run)}`);
  writeFileSync(join(OUT_DIR, `${provider.label}-${posting.replace(/ /g, '-')}.raw.md`), run.raw);
  return run;
}

function writeSheet(provider: Provider, runs: Run[]) {
  const sheet = join(OUT_DIR, `${provider.label}.md`);
  writeFileSync(sheet, modelSheet(provider.label, runs));
  console.log(`\nSheet to mark: ${sheet}`);
}

async function measureCloud() {
  writeSheet(DEEPSEEK, await Promise.all(Object.entries(POSTINGS).map((entry) => measurePosting(DEEPSEEK, entry))));
}

// One at a time: parallel calls would share the GPU and spoil the timings
async function measureLocal() {
  const runs: Run[] = [];
  for (const entry of Object.entries(POSTINGS)) runs.push(await measurePosting(LOCAL, entry));
  writeSheet(LOCAL, runs);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  console.log(`Technical quiz, temperature ${TEMPERATURE}, ${TARGET} questions per posting`);
  await Promise.all([measureCloud(), measureLocal()]);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
