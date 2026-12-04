import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPasteTurnNarrowTools, getPasteTurnTools, getTools } from './tools';

// promptfoo's tools: loader imports TS but returns an empty namespace, so the
// array is materialized to JSON on every eval run. Generated, never edited.
const write = (file: string, tools: unknown) => writeFileSync(join(__dirname, file), JSON.stringify(tools, null, 2) + '\n');
write('tools.json', getTools());
write('tools-paste-turn.json', getPasteTurnTools());
write('tools-paste-narrow.json', getPasteTurnNarrowTools());
