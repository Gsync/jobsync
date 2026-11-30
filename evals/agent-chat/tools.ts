import { z } from 'zod';
import { AGENT_TOOL_META, AGENT_TOOL_NAMES, type AgentToolName } from '../../src/lib/agent/registry';
import {
  AgentAddJobPasteTurnSchema,
  AgentAddJobSchema,
  AgentAddQuestionSchema,
  AgentCoverLetterSchema,
  AgentGetJobDetailsSchema,
  AgentGetResumeSchema,
  AgentMatchJobSchema,
  AgentReviewResumeSchema,
} from '../../src/models/agent.schema';

const SCHEMAS: Record<AgentToolName, z.ZodType> = {
  add_job: AgentAddJobSchema,
  get_resume: AgentGetResumeSchema,
  get_job_details: AgentGetJobDetailsSchema,
  review_resume: AgentReviewResumeSchema,
  match_job: AgentMatchJobSchema,
  generate_cover_letter: AgentCoverLetterSchema,
  add_question: AgentAddQuestionSchema,
};

function toolEntry(name: AgentToolName, schema: z.ZodType) {
  return {
    type: 'function',
    function: {
      name,
      description: AGENT_TOOL_META[name].description,
      parameters: z.toJSONSchema(schema, { io: 'input' }),
    },
  };
}

export function getTools() {
  return AGENT_TOOL_NAMES.map((name) => toolEntry(name, SCHEMAS[name]));
}

// What buildAddJobTool offers on a turn with a paste
export function getPasteTurnTools() {
  return AGENT_TOOL_NAMES.map((name) =>
    toolEntry(name, name === 'add_job' ? AgentAddJobPasteTurnSchema : SCHEMAS[name]));
}

export default getTools;
