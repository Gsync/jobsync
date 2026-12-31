import type { StopCondition } from "ai";
import type { InferToolInput, LanguageModel, ToolApprovalStatus, ToolSet, UIMessage, UIMessageStreamWriter } from "ai";
import { AGENT_CHAT_TERMINAL_TOOLS, AGENT_TOOL_NAMES, type AgentToolName } from "@/lib/agent/registry";
import { addJobSettled, isAgentPastePart, type PageContext, type QuizRequest } from "@/models/agent.model";
import type { NestedGenerationGuard } from "@/lib/agent/steps/nestedGeneration";
import { addJobNeedsApprovalForUser, buildAddJobTool } from "./addJob";
import { buildGetResumeTool } from "./getResume";
import { buildGetJobDetailsTool } from "./getJobDetails";
import { buildReviewResumeTool } from "./reviewResume";
import { buildMatchJobTool } from "./matchJob";
import { buildGenerateCoverLetterTool } from "./generateCoverLetter";
import { addQuestionSettled, buildAddQuestionTool } from "./addQuestion";
import { buildStartQuizTool } from "./startQuiz";

export type AgentToolContext = {
  userId: string;
  pastedText?: string;
  pageContext?: PageContext;
  addedJobId?: string;
  quizRequest?: QuizRequest;
  // The click came from a quiz card's Add button
  fromQuiz?: boolean;
  // Question texts already used for a job in this chat
  quizAsked: (jobId: string) => string[];
  model: LanguageModel;
  provider: string;
  modelName: string;
  writer: UIMessageStreamWriter;
  nestedGuard: NestedGenerationGuard;
};

type AgentToolServerEntry = {
  build: (ctx: AgentToolContext) => ToolSet[string];
  settled?: (steps: readonly Parameters<typeof addJobSettled>[0][]) => boolean;
  approval?: (input: InferToolInput<ToolSet[string]>, pastedText?: string, userId?: string) => boolean | Promise<boolean>;
};

const AGENT_TOOL_SERVER: Record<AgentToolName, AgentToolServerEntry> = {
  add_job: {
    build: (ctx) => buildAddJobTool({
      userId: ctx.userId,
      pastedText: ctx.pastedText,
      writer: ctx.writer,
    }),
    settled: (steps) => addJobSettled(steps[steps.length - 1] ?? {}),
    approval: addJobNeedsApprovalForUser,
  },
  get_resume: {
    build: (ctx) => buildGetResumeTool(ctx.userId, ctx.pageContext?.resumeId),
  },
  get_job_details: {
    build: (ctx) => buildGetJobDetailsTool({
      userId: ctx.userId,
      pageJobId: ctx.pageContext?.jobId,
      addedJobId: ctx.addedJobId,
    }),
  },
  review_resume: {
    build: (ctx) => buildReviewResumeTool({
      ...ctx,
      pageResumeId: ctx.pageContext?.resumeId,
      guard: ctx.nestedGuard,
    }),
  },
  match_job: {
    build: (ctx) => buildMatchJobTool({
      ...ctx,
      pageJobId: ctx.pageContext?.jobId,
      guard: ctx.nestedGuard,
    }),
  },
  generate_cover_letter: {
    build: (ctx) => buildGenerateCoverLetterTool({
      ...ctx,
      pageJobId: ctx.pageContext?.jobId,
      guard: ctx.nestedGuard,
    }),
  },
  add_question: {
    build: (ctx) => buildAddQuestionTool({
      userId: ctx.userId,
      pastedText: ctx.pastedText,
      writer: ctx.writer,
      similarAsNew: ctx.fromQuiz,
    }),
    settled: addQuestionSettled,
  },
  start_quiz: {
    build: (ctx) => buildStartQuizTool({
      ...ctx,
      pageJobId: ctx.pageContext?.jobId,
      request: ctx.quizRequest,
      askedFor: ctx.quizAsked,
      guard: ctx.nestedGuard,
    }),
  },
};

export function buildAgentTools(ctx: AgentToolContext): ToolSet {
  return Object.fromEntries(
    AGENT_TOOL_NAMES.map((name) => [name, AGENT_TOOL_SERVER[name].build(ctx)]),
  );
}

// The tools a paste can be for; see src/lib/agent/CLAUDE.md before widening
const AGENT_PASTE_TOOLS: AgentToolName[] = ["add_job", "add_question"];

// Narrowed only on the message carrying the paste, never on a resumed Cancel
export function buildAgentActiveTools(lastMessage?: UIMessage): AgentToolName[] | undefined {
  if (lastMessage?.role !== "user") return undefined;
  const bringsPaste = lastMessage.parts.some((part) => isAgentPastePart(part) && !part.data.consumed);
  return bringsPaste ? AGENT_PASTE_TOOLS : undefined;
}

// An invalid call (bad input, or a tool not offered this turn) never ran, so
// the model gets a step to read the error and answer, as add_job's does
function validToolCall(name: AgentToolName): StopCondition<ToolSet> {
  return ({ steps }) => steps.at(-1)?.toolCalls.some((call) => call.toolName === name && !call.invalid) ?? false;
}

export function buildAgentStopWhen(): StopCondition<ToolSet>[] {
  return AGENT_CHAT_TERMINAL_TOOLS.map((name) => {
    const { settled } = AGENT_TOOL_SERVER[name];
    if (!settled) return validToolCall(name);
    return ({ steps }) => settled(steps);
  });
}

export function buildAgentToolApproval(pastedText?: string, userId?: string) {
  const gates: Record<string, (input: InferToolInput<ToolSet[string]>) => Promise<ToolApprovalStatus>> = {};
  for (const name of AGENT_TOOL_NAMES) {
    const { approval } = AGENT_TOOL_SERVER[name];
    if (approval) {
      gates[name] = async (input) => await approval(input, pastedText, userId) ? "user-approval" : "not-applicable";
    }
  }
  return gates;
}

export {
  buildAddJobTool,
  buildGetResumeTool,
  buildGetJobDetailsTool,
  buildReviewResumeTool,
  buildMatchJobTool,
  buildGenerateCoverLetterTool,
  buildAddQuestionTool,
  buildStartQuizTool,
};
