import type { DirectInvokeToolName } from "@/lib/agent/registry";

// None need editing first, so they act on click. The four tool chips run as
// direct invokes, skipping the model's thinking turn; off a job's page the job
// tools reply with a graceful "no_job" result. "Add a job" is the one whose
// answer is knowable without the model — see AGENT_ADD_JOB_INTRO. "Add a
// question" likewise: it needs the question pasted first.
export const ADD_JOB_SUGGESTION = "Add a job";
export const ADD_QUESTION_SUGGESTION = "Add a question";
export const TOOL_SUGGESTIONS: Record<string, DirectInvokeToolName> = {
  "Review resume": "review_resume",
  "Match a job": "match_job",
  "Generate cover letter": "generate_cover_letter",
  "Technical quiz": "start_quiz",
};
export const AGENT_SUGGESTIONS = [
  ADD_JOB_SUGGESTION, ADD_QUESTION_SUGGESTION, ...Object.keys(TOOL_SUGGESTIONS),
];
