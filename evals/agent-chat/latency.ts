import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { questionResultsForModel } from '../../src/models/agent.model';
import prompt from './prompt';

// Wall-clock latency of the add_job / add_question round trip per model: the
// decision turn (emits the tool call) and the reply turn (after a simulated
// successful tool result). promptfoo's latencyMs stops at response headers,
// which DeepSeek sends before generating, so this times the full body, one
// request at a time.
// Usage: npm run eval:agent-chat-latency -- [--repeat 3]
//   --openai-compatible: the local server in place of Ollama
//   --chip: the afterAddJobChip rows, local model, decide only
//   (Confirm on an add_job card runs execute with no model reply)
//   --dump-thinking <dir>: one file per decide turn

type Message = Record<string, unknown>;
type Test = { description: string; vars: Record<string, string>; assert?: { value?: string }[] };
type ToolCall = { id: string; name: string; args: Record<string, unknown> };
type Result = {
  message: Message; calls: ToolCall[]; completion: number; reasoning: number; loadMs: number;
  promptTokens: number; promptMs: number; evalMs: number; thinking: string; content: string;
};
type Turn = {
  ms: number; completion: number; reasoning: number; promptTokens: number; promptMs: number; evalMs: number;
  thinkingChars: number; outputChars: number; descriptionChars: number;
};
type Sample = { provider: string; tool: string; called: boolean; decision: Turn; reply?: Turn };

process.loadEnvFile(join(__dirname, '../../.env'));

const DIR = __dirname;
const readTools = (file: string): unknown[] => JSON.parse(readFileSync(join(DIR, file), 'utf8'));
const TOOLS = readTools('tools.json');
// As the route: a turn with a paste offers add_job without jobDescription
const PASTE_TURN_TOOLS = readTools('tools-paste-turn.json');
const OLLAMA_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const repeatArg = process.argv.indexOf('--repeat');
const REPEAT = repeatArg > -1 ? Number(process.argv[repeatArg + 1]) : 3;
const COMPATIBLE_URL = process.env.EVAL_OPENAI_COMPATIBLE_BASE_URL ?? 'http://localhost:8000/v1';
const COMPATIBLE_MODEL = process.env.EVAL_OPENAI_COMPATIBLE_MODEL ?? 'Qwen3.5-9B-MLX-4bit';
const CHIP = process.argv.includes('--chip');
const dumpArg = process.argv.indexOf('--dump-thinking');
const DUMP_DIR = dumpArg > -1 ? process.argv[dumpArg + 1] : undefined;

type Provider = { label: string; id: string; call: (messages: Message[], tools: unknown[]) => Promise<Result> };

// Settings as in promptfooconfig.yaml; the local pick as in run-eval.ts
const LOCAL: Provider = process.argv.includes('--openai-compatible')
  ? { label: 'openai-compatible', id: `openai:chat:${COMPATIBLE_MODEL}`, call: callOpenAiCompatible }
  : { label: 'ollama-qwen3.5-9b', id: 'ollama:chat:qwen3.5:9b', call: callOllama };
const PROVIDERS: Provider[] = CHIP
  ? [LOCAL]
  : [{ label: 'deepseek-v4-flash', id: 'openai:chat:deepseek-v4-flash', call: callDeepSeek }, LOCAL];

type RawCall = { id?: string; function: { name: string; arguments: string | Record<string, unknown> } };
type OpenAiChatResponse = {
  choices: { message: Message & { reasoning_content?: string; reasoning?: string; tool_calls?: RawCall[] } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
};
type OllamaResponse = {
  message: Message & { thinking?: string; tool_calls?: RawCall[] };
  eval_count?: number;
  eval_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  load_duration?: number;
};

const nsToMs = (ns: number | undefined) => Math.round((ns ?? 0) / 1e6);

function parseCalls(raw: RawCall[] | undefined): ToolCall[] {
  return (raw ?? []).map((call, index) => ({
    id: call.id ?? `call_${index}`,
    name: call.function.name,
    args: typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments) : call.function.arguments,
  }));
}

// OpenAI-shape completion; these servers report no durations
async function callOpenAiChat(name: string, baseUrl: string, apiKey: string, body: Message, tools: unknown[]): Promise<Result> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ ...body, tools, tool_choice: 'auto', max_tokens: 8192 }),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as OpenAiChatResponse;
  if (!data.choices?.length) throw new Error(`${name} returned no choices: ${JSON.stringify(data).slice(0, 500)}`);
  const message = data.choices[0].message;
  return {
    message,
    calls: parseCalls(message.tool_calls),
    completion: data.usage?.completion_tokens ?? 0,
    reasoning: data.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    loadMs: 0,
    promptTokens: data.usage?.prompt_tokens ?? 0,
    promptMs: 0,
    evalMs: 0,
    thinking: message.reasoning_content ?? message.reasoning ?? '',
    content: String(message.content ?? ''),
  };
}

async function callDeepSeek(messages: Message[], tools: unknown[]): Promise<Result> {
  const result = await callOpenAiChat('DeepSeek', 'https://api.deepseek.com', process.env.DEEPSEEK_API_KEY ?? '', {
    model: 'deepseek-v4-flash', messages, temperature: 0,
  }, tools);
  // As-is: DeepSeek 400s on an assistant turn without reasoning_content
  return { ...result, message: { ...result.message, reasoning_content: result.message.reasoning_content ?? '' } };
}

async function callOpenAiCompatible(messages: Message[], tools: unknown[]): Promise<Result> {
  return callOpenAiChat('openai-compatible', COMPATIBLE_URL, 'none', {
    model: COMPATIBLE_MODEL, messages, temperature: 0.1,
    chat_template_kwargs: { enable_thinking: true },
  }, tools);
}

async function callOllama(messages: Message[], tools: unknown[]): Promise<Result> {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3.5:9b', messages, tools, stream: false, think: true,
      options: { temperature: 0.1, num_ctx: 16384 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as OllamaResponse;
  return {
    message: data.message,
    calls: parseCalls(data.message.tool_calls),
    // Ollama reports one eval_count covering thinking and visible output
    completion: data.eval_count ?? 0,
    reasoning: 0,
    loadMs: nsToMs(data.load_duration),
    promptTokens: data.prompt_eval_count ?? 0,
    promptMs: nsToMs(data.prompt_eval_duration),
    evalMs: nsToMs(data.eval_duration),
    thinking: data.message.thinking ?? '',
    content: String(data.message.content ?? ''),
  };
}

// A successful result in the shape the real tool returns to the model
function toolResult(call: ToolCall, test: Test): unknown {
  if (call.name === 'add_job') {
    const description = String(call.args.jobDescription ?? '');
    return {
      created: true,
      jobId: 'job-latency-1',
      resolutions: [
        { id: 'company-1', label: String(call.args.company), created: true },
        { id: 'title-1', label: String(call.args.jobTitle), created: false },
      ],
      descriptionSource: test.vars.jobPosting ? 'pasted' : 'model',
      descriptionChars: test.vars.jobPosting?.length ?? description.length,
      descriptionCompleteness: 'full',
    };
  }
  const questions = (call.args.questions ?? []) as { question: string; tags?: string[] }[];
  return questionResultsForModel(questions.map((item, index) => ({
    index: index + 1,
    question: item.question,
    status: 'saved',
    tags: (item.tags ?? []).map((label, tagIndex) => ({ id: `tag-${tagIndex}`, label, created: false })),
    droppedTags: [],
  })));
}

function replyMessages(messages: Message[], decision: Result, test: Test): Message[] {
  const results = decision.calls.map((call) => ({
    role: 'tool', tool_call_id: call.id, content: JSON.stringify(toolResult(call, test)),
  }));
  return [...messages, decision.message, ...results];
}

function resolveVars(vars: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(vars).map(([key, value]) => {
    const text = String(value);
    return [key, text.startsWith('file://') ? readFileSync(join(DIR, text.slice('file://'.length)), 'utf8') : text];
  }));
}

function expectedTool(test: Test): string | undefined {
  const asserts = (test.assert ?? []).map((a) => a.value ?? '');
  if (asserts.some((v) => v.endsWith(':assertCallsAddJob'))) return 'add_job';
  if (asserts.some((v) => v.endsWith(':assertCallsAddQuestion'))) return 'add_question';
  return undefined;
}

async function timed(call: () => Promise<Result>): Promise<{ result: Result; turn: Turn }> {
  const start = performance.now();
  const result = await call();
  const ms = Math.round(performance.now() - start);
  const argsChars = result.calls.reduce((sum, c) => sum + JSON.stringify(c.args).length, 0);
  const description = result.calls.find((c) => c.name === 'add_job')?.args.jobDescription;
  const turn: Turn = {
    ms,
    completion: result.completion,
    reasoning: result.reasoning,
    promptTokens: result.promptTokens,
    promptMs: result.promptMs,
    evalMs: result.evalMs,
    thinkingChars: result.thinking.length,
    outputChars: result.thinking.length + result.content.length + argsChars,
    descriptionChars: typeof description === 'string' ? description.length : 0,
  };
  return { result, turn };
}

// Output share spent on jobDescription, a proxy for its token share
function descriptionShare(turn: Turn): number {
  return turn.outputChars ? Math.round((turn.descriptionChars / turn.outputChars) * 100) : 0;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

function seconds(values: number[], p: number): string {
  if (values.length === 0) return '-';
  return (percentile([...values].sort((a, b) => a - b), p) / 1000).toFixed(1);
}

function average(values: number[]): number | string {
  return values.length ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) : '-';
}

function summarize(samples: Sample[]) {
  const groups = Map.groupBy(samples, (s) => `${s.provider}|${s.tool}`);
  const rows = [...groups].map(([key, group]) => {
    const [provider, tool] = key.split('|');
    const decision = group.map((s) => s.decision.ms);
    const replied = group.filter((s) => s.reply);
    const reply = replied.map((s) => s.reply!.ms);
    const total = replied.map((s) => s.decision.ms + s.reply!.ms);
    return {
      provider, tool,
      'called': `${group.filter((s) => s.called).length}/${group.length}`,
      'decide med s': seconds(decision, 0.5),
      'decide p90 s': seconds(decision, 0.9),
      'reply med s': seconds(reply, 0.5),
      'reply p90 s': seconds(reply, 0.9),
      'total med s': seconds(total, 0.5),
      'total p90 s': seconds(total, 0.9),
      'decide tok': average(group.map((s) => s.decision.completion)),
      'decide reason tok': average(group.map((s) => s.decision.reasoning)),
      'decide prompt tok': average(group.map((s) => s.decision.promptTokens)),
      'decide prompt med s': seconds(group.map((s) => s.decision.promptMs).filter(Boolean), 0.5),
      'decide eval med s': seconds(group.map((s) => s.decision.evalMs).filter(Boolean), 0.5),
      'decide think ch': average(group.map((s) => s.decision.thinkingChars)),
      'decide desc ch': average(group.map((s) => s.decision.descriptionChars)),
      'decide desc %': average(group.map((s) => descriptionShare(s.decision))),
      'reply tok': average(replied.map((s) => s.reply!.completion)),
    };
  });
  console.table(rows);
}

function dumpThinking(dir: string, provider: Provider, test: Test, round: number, result: Result) {
  const folder = join(dir, provider.label);
  mkdirSync(folder, { recursive: true });
  const slug = test.description.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
  const calls = JSON.stringify(result.calls.map(({ name, args }) => ({ name, args })), null, 2);
  const body = `${result.thinking}\n\n--- content ---\n${result.content}\n\n--- tool calls ---\n${calls}\n`;
  writeFileSync(join(folder, `${slug}-${round + 1}.txt`), body);
}

function toolsFor(test: Test): unknown[] {
  return test.vars.jobPosting ? PASTE_TURN_TOOLS : TOOLS;
}

async function runSample(provider: Provider, test: Test & { tool: string }, round: number): Promise<Sample> {
  const messages = prompt({ vars: test.vars, provider: { id: provider.id } });
  const tools = toolsFor(test);
  const { result, turn: decision } = await timed(() => provider.call(messages, tools));
  if (DUMP_DIR) dumpThinking(DUMP_DIR, provider, test, round, result);
  const called = result.calls.some((call) => call.name === test.tool);
  const load = result.loadMs > 1000 ? ` [model reload ${result.loadMs} ms]` : '';
  // Reply turn only when every call is the expected tool, so each gets a real-shaped result
  const replyable = !CHIP && called && result.calls.every((call) => call.name === test.tool);
  const reply = replyable ? (await timed(() => provider.call(replyMessages(messages, result, test), tools))).turn : undefined;
  const replyText = reply ? `reply ${String(reply.ms).padStart(7)} ms` : 'reply       -   ';
  // Pasted rows grouped apart: only they carry a copy the server discards
  const tool = test.vars.jobPosting ? `${test.tool} paste` : test.tool;
  const split = `eval ${String(decision.evalMs).padStart(6)} ms  think ${String(decision.thinkingChars).padStart(5)}c  desc ${String(decision.descriptionChars).padStart(5)}c`;
  console.log(`${provider.label}  ${tool.padEnd(18)} decide ${String(decision.ms).padStart(7)} ms  ${split}  ${replyText}  ${called ? 'called ' : 'NO CALL'}  ${test.description.slice(0, 50)}${load}`);
  return { provider: provider.label, tool, called, decision, reply };
}

async function main() {
  const config = yaml.load(readFileSync(join(DIR, 'promptfooconfig.yaml'), 'utf8')) as { tests: Test[] };
  const rows = CHIP ? config.tests.filter((test) => test.vars.afterAddJobChip) : config.tests;
  const tests = rows.flatMap((test) => {
    const tool = expectedTool(test);
    return tool ? [{ ...test, tool, vars: resolveVars(test.vars) }] : [];
  });
  console.log(`${tests.length} rows (${tests.filter((t) => t.tool === 'add_job').length} add_job), repeat ${REPEAT}\n`);

  const samples: Sample[] = [];
  for (const provider of PROVIDERS) {
    // Warm-up, discarded: loads the Ollama model and opens the DeepSeek connection
    const warm = await provider.call(prompt({ vars: tests[0].vars, provider: { id: provider.id } }), toolsFor(tests[0]));
    console.log(`${provider.label} warm-up done${warm.loadMs ? ` (model load ${warm.loadMs} ms)` : ''}`);

    for (let round = 0; round < REPEAT; round++) {
      for (const test of tests) {
        try {
          samples.push(await runSample(provider, test, round));
        } catch (error) {
          console.error(`${provider.label}  ${test.tool}  ERROR  ${test.description.slice(0, 50)}: ${(error as Error).message}`);
        }
      }
    }
  }

  console.log('\nAll samples (reply/total cover only samples that called the tool):');
  summarize(samples);
  console.log('Only samples that called the expected tool:');
  summarize(samples.filter((s) => s.called));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
