"use client";

import type { ToolUIPart } from "ai";
import type { ComponentType, ReactNode } from "react";
import type { AgentToolName } from "@/lib/agent/registry";
import { AddJobBody } from "./AgentApprovalCard/AddJobBody";
import { AgentQuizCard } from "./AgentQuizCard";
import { QuizNotice } from "./agent-quiz-card/QuizNotice";
import { CoverLetterStream, MatchJobStream, ReviewResumeStream } from "./AgentNestedStream";
import { AddJobResult } from "./AgentResultCard/AddJobResult";
import { GetResumeResult } from "./AgentResultCard/GetResumeResult";
import { GetJobDetailsResult } from "./AgentResultCard/GetJobDetailsResult";
import { ReviewResumeResult } from "./AgentResultCard/ReviewResumeResult";
import { MatchJobResult } from "./AgentResultCard/MatchJobResult";
import { CoverLetterResult } from "./AgentResultCard/CoverLetterResult";
import { AddQuestionResult } from "./AgentResultCard/AddQuestionResult";
import type {
  AgentAddJobResult,
  AgentAddQuestionResult,
  AgentCoverLetterResult,
  AgentGetJobDetailsResult,
  AgentGetResumeResult,
  AgentMatchJobResult,
  AgentQuizResult,
  AgentReviewResumeResult,
} from "@/models/agent.model";

export type AgentToolOutcome = "ok" | "failed" | "timedOut" | "answer";

// answer: the tool stopped without breaking, and its card says why.
export function workflowOutcome(output: unknown): AgentToolOutcome {
  const result = output as {
    status?: string;
    saved?: boolean;
    busy?: true;
    timedOut?: true;
  };
  switch (result?.status) {
    case "ok":
      return result.saved ? "ok" : "failed";
    case "generation_failed":
      if (result.busy) return "answer";
      return result.timedOut ? "timedOut" : "failed";
    case "unreadable":
      return "failed";
    default:
      return "answer";
  }
}

function addJobOutcome(output: unknown): AgentToolOutcome {
  const result = output as AgentAddJobResult;
  if (result?.validationError) return "failed";
  return result?.duplicateOf || result?.companyBlock ? "answer" : "ok";
}

const HELD_STATUSES: readonly string[] = ["exists", "similar", "invalid"];

function addQuestionOutcome(output: unknown): AgentToolOutcome {
  const result = output as AgentAddQuestionResult;
  if (result?.error) return "failed";
  const statuses = (result?.items ?? []).map((item) => item.status);
  if (statuses.some((status) => HELD_STATUSES.includes(status))) return "answer";
  return statuses.includes("failed") ? "failed" : "ok";
}

// Not workflowOutcome: a quiz saves nothing, so its ok carries no saved flag
function quizOutcome(output: unknown): AgentToolOutcome {
  const result = output as AgentQuizResult;
  if (result?.status === "ok") return "ok";
  if (result?.status !== "generation_failed" || result.busy) return "answer";
  return result.timedOut ? "timedOut" : "failed";
}

type AgentToolView = {
  Result: ComponentType<{ output: unknown; input: Record<string, unknown> }>;
  Approval?: ComponentType<{ input: Record<string, unknown>; pastedText?: string }>;
  Stream?: ComponentType<{ text: string; live?: boolean }>;
  // One card for the whole call, drawn in place of Stream and Result
  Card?: ComponentType<{ messageId: string; part: ToolUIPart; running: boolean; children?: ReactNode }>;
  outcome?: (output: unknown) => AgentToolOutcome;
};

export const AGENT_TOOL_VIEWS: Record<AgentToolName, AgentToolView> = {
  add_job: {
    Result: ({ output, input }) => <AddJobResult output={output as AgentAddJobResult} input={input} />,
    Approval: AddJobBody,
    outcome: addJobOutcome,
  },
  get_resume: {
    Result: ({ output }) => <GetResumeResult output={output as AgentGetResumeResult} />,
  },
  get_job_details: {
    Result: ({ output }) => <GetJobDetailsResult output={output as AgentGetJobDetailsResult} />,
  },
  review_resume: {
    Result: ({ output }) => <ReviewResumeResult output={output as AgentReviewResumeResult} />,
    Stream: ReviewResumeStream,
    outcome: workflowOutcome,
  },
  match_job: {
    Result: ({ output }) => <MatchJobResult output={output as AgentMatchJobResult} />,
    Stream: MatchJobStream,
    outcome: workflowOutcome,
  },
  generate_cover_letter: {
    Result: ({ output }) => <CoverLetterResult output={output as AgentCoverLetterResult} />,
    Stream: CoverLetterStream,
    outcome: workflowOutcome,
  },
  add_question: {
    Result: ({ output }) => <AddQuestionResult output={output as AgentAddQuestionResult} />,
    outcome: addQuestionOutcome,
  },
  start_quiz: {
    Result: ({ output }) => <QuizNotice output={output as AgentQuizResult} />,
    Card: AgentQuizCard,
    outcome: quizOutcome,
  },
};
