import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  API_JOB_MATCH_SYSTEM_PROMPT,
  AUTOMATION_JOB_MATCH_SYSTEM_PROMPT,
} from '../../src/lib/ai/prompts/automation-match/system';
import {
  buildApiJobMatchPrompt,
  buildAutomationJobMatchPrompt,
} from '../../src/lib/ai/prompts/automation-match/user';
import { JOB_MATCH_SYSTEM_PROMPT } from '../../src/lib/ai/prompts/job-match/system';
import { buildJobMatchPrompt } from '../../src/lib/ai/prompts/job-match/user';
import { RESUME_REVIEW_SYSTEM_PROMPT } from '../../src/lib/ai/prompts/resume-review/system';
import { buildResumeReviewPrompt } from '../../src/lib/ai/prompts/resume-review/user';
import { stripThinking } from '../../src/lib/ai/stripThinking';
import { TEMPERATURES } from '../../src/lib/constants';

// Run-to-run spread of the match score: the same resume/job pair, the app's
// prompt and temperature, N calls per provider.
// Usage: npm run eval:match-stability -- [--repeat 10] [--automation | --full | --review]
//   --full: the 7-section prompt (match_job, Analyze); --review: resume review
//   [--save <dir>]  write every response, to compare the prose
//   [--temperature 0.1]  the app's value for the prompt by default
//   --no-thinking: DeepSeek with thinking off (it ignores temperature when on)
//   [--resume <file> --job <file>]  one real pair instead of the fixtures
//   --openai-compatible: the local server in place of Ollama

type Message = { role: 'system' | 'user'; content: string };
type Pair = { label: string; resume: string; job: string };
type Prompt = {
  label: string; system: string; build: (pair: Pair) => string; scores: RegExp; fields: string[]; temperature: number;
};
type Provider = { label: string; call: (messages: Message[]) => Promise<string> };

process.loadEnvFile(join(__dirname, '../../.env'));

const arg = (name: string) => {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : undefined;
};

const REPEAT = Number(arg('--repeat') ?? 10);
const SAVE_DIR = arg('--save');
const NO_THINKING = process.argv.includes('--no-thinking');
const OLLAMA_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const COMPATIBLE_URL = process.env.EVAL_OPENAI_COMPATIBLE_BASE_URL ?? 'http://localhost:8000/v1';
const COMPATIBLE_MODEL = process.env.EVAL_OPENAI_COMPATIBLE_MODEL ?? 'Qwen3.5-9B-MLX-4bit';
const MATCH_RE = /SCORES:\s*match=(\d+)\s+recommendation=(strong|good|partial|weak)/i;
const REVIEW_RE = /SCORES:\s*overall=(\d+)\s+impact=(\d+)\s+clarity=(\d+)\s+ats=(\d+)/i;
const MATCH_FIELDS = ['match', 'recommendation'];

const PROMPTS: Record<string, Prompt> = {
  '--automation': {
    label: 'automation', system: AUTOMATION_JOB_MATCH_SYSTEM_PROMPT,
    build: (p) => buildAutomationJobMatchPrompt(p.resume, p.job), scores: MATCH_RE, fields: MATCH_FIELDS,
    temperature: TEMPERATURES.SCORING,
  },
  '--full': {
    label: 'full match', system: JOB_MATCH_SYSTEM_PROMPT,
    build: (p) => buildJobMatchPrompt(p.resume, p.job), scores: MATCH_RE, fields: MATCH_FIELDS,
    temperature: TEMPERATURES.ANALYSIS,
  },
  '--review': {
    label: 'resume review', system: RESUME_REVIEW_SYSTEM_PROMPT,
    build: (p) => buildResumeReviewPrompt(p.resume), scores: REVIEW_RE,
    fields: ['overall', 'impact', 'clarity', 'ats'], temperature: TEMPERATURES.ANALYSIS,
  },
};
const PROMPT: Prompt = Object.entries(PROMPTS).find(([flag]) => process.argv.includes(flag))?.[1] ?? {
  label: 'API score-only', system: API_JOB_MATCH_SYSTEM_PROMPT,
  build: (p) => buildApiJobMatchPrompt(p.resume, p.job), scores: /\bScore:[\s*_`]*<?(\d+)/i, fields: ['score'],
  temperature: TEMPERATURES.SCORING,
};
const REVIEW = PROMPT.label === 'resume review';
const TEMPERATURE = Number(arg('--temperature') ?? PROMPT.temperature);
if (Number.isNaN(TEMPERATURE) || Number.isNaN(REPEAT)) throw new Error('--temperature and --repeat take a number');

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

function pairs(): Pair[] {
  const resume = arg('--resume');
  const job = arg('--job');
  if (resume && (job || REVIEW)) {
    return [{ label: 'given pair', resume: readFileSync(resume, 'utf8'), job: job ? readFileSync(job, 'utf8') : '' }];
  }
  const backendJob = fixture('backend-job.txt');
  if (REVIEW) {
    return [
      { label: 'backend resume', resume: fixture('backend-resume.txt'), job: '' },
      { label: 'marketing resume', resume: fixture('marketing-resume.txt'), job: '' },
    ];
  }
  return [
    { label: 'backend resume / backend job', resume: fixture('backend-resume.txt'), job: backendJob },
    { label: 'marketing resume / backend job', resume: fixture('marketing-resume.txt'), job: backendJob },
  ];
}

function messages(pair: Pair): Message[] {
  return [
    { role: 'system', content: PROMPT.system },
    { role: 'user', content: PROMPT.build(pair) },
  ];
}

async function callOpenAiChat(name: string, url: string, apiKey: string, body: Record<string, unknown>) {
  const res = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ ...body, temperature: TEMPERATURE, max_tokens: 4096 }),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { choices: { message: { content?: string } }[] };
  return data.choices[0].message.content ?? '';
}

// As the app: ollama-ai-provider-v2 sends think:false
async function callOllama(messages: Message[]) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3.5:9b', messages, stream: false, think: false,
      options: { temperature: TEMPERATURE, num_ctx: 16384 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { message: { content?: string } };
  return data.message.content ?? '';
}

const DEEPSEEK: Provider = {
  label: 'deepseek-v4-flash',
  call: (messages) => callOpenAiChat('DeepSeek', 'https://api.deepseek.com', process.env.DEEPSEEK_API_KEY ?? '', {
    model: 'deepseek-v4-flash', messages,
    ...(NO_THINKING && { thinking: { type: 'disabled' } }),
  }),
};
const LOCAL: Provider = process.argv.includes('--openai-compatible')
  ? {
      label: 'openai-compatible',
      call: (messages) => callOpenAiChat('openai-compatible', COMPATIBLE_URL, 'none', {
        model: COMPATIBLE_MODEL, messages, chat_template_kwargs: { enable_thinking: false },
      }),
    }
  : { label: 'ollama-qwen3.5-9b', call: callOllama };

function summarize(scores: number[]) {
  if (scores.length === 0) return 'no parsed scores';
  const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;
  const sd = Math.sqrt(scores.reduce((sum, s) => sum + (s - mean) ** 2, 0) / scores.length);
  const sorted = [...scores].sort((a, b) => a - b);
  return `min ${sorted[0]}  max ${sorted.at(-1)}  range ${sorted.at(-1)! - sorted[0]}  mean ${mean.toFixed(1)}  sd ${sd.toFixed(1)}`;
}

function save(provider: Provider, pairIndex: number, run: number, text: string) {
  if (!SAVE_DIR) return;
  mkdirSync(SAVE_DIR, { recursive: true });
  writeFileSync(join(SAVE_DIR, `${provider.label}-pair${pairIndex}-run${run}.md`), text);
}

function report(field: string, values: string[]) {
  const numbers = values.map(Number);
  if (numbers.some(Number.isNaN)) return `  ${field}: ${[...new Set(values)].join('/')}`;
  return `  ${field}: ${values.join(', ')}\n    ${summarize(numbers)}`;
}

async function measure(provider: Provider, pair: Pair, pairIndex: number) {
  const values: string[][] = PROMPT.fields.map(() => []);
  const unparsed: string[] = [];
  const started = Date.now();
  for (let i = 0; i < REPEAT; i++) {
    const text = stripThinking(await provider.call(messages(pair)));
    save(provider, pairIndex, i, text);
    const match = text.match(PROMPT.scores);
    if (!match) {
      unparsed.push(text.slice(0, 80));
      continue;
    }
    PROMPT.fields.forEach((_, f) => values[f].push(match[f + 1].toLowerCase()));
  }
  const seconds = (Date.now() - started) / 1000 / REPEAT;
  console.log(`\n${provider.label} · ${pair.label}  (${seconds.toFixed(1)}s per call)`);
  PROMPT.fields.forEach((field, f) => console.log(report(field, values[f])));
  if (unparsed.length) console.log(`  unparsed ${unparsed.length}: ${unparsed.map((t) => JSON.stringify(t)).join(' | ')}`);
}

async function main() {
  console.log(`${PROMPT.label} prompt, temperature ${TEMPERATURE}, ${REPEAT} runs each${NO_THINKING ? ', DeepSeek thinking off' : ''}`);
  for (const provider of [DEEPSEEK, LOCAL]) {
    for (const [index, pair] of pairs().entries()) await measure(provider, pair, index);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
