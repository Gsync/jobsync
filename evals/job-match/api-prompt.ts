import { API_JOB_MATCH_SYSTEM_PROMPT } from '../../src/lib/ai/prompts/automation-match/system';
import { buildApiJobMatchPrompt } from '../../src/lib/ai/prompts/automation-match/user';

export default function prompt({ vars }: { vars: Record<string, string> }) {
  return [
    { role: 'system', content: API_JOB_MATCH_SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildApiJobMatchPrompt(vars.resumeText, vars.jobDescription),
    },
  ];
}
