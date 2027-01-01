import { getToolName, isToolUIPart, type UIMessage } from "ai";
import prisma from "@/lib/db";
import { APP_CONSTANTS } from "@/lib/constants";
import { isButtonClick } from "@/lib/agent/memory/paste";
import type { AgentJobChoice, AgentJobSource } from "@/models/agent.model";
import type { JobResponse } from "@/models/job.model";

export type JobLookup =
  | { status: "ok"; job: JobResponse }
  | { status: "no_job" };

// There is no lookup by name here on purpose: match_job scores the job the
// user is looking at, so the id comes from page context and never from the
// model. pageContext is client-supplied, which is why userId is in the where
// clause rather than checked afterwards.
export async function resolveJobForAgent(
  userId: string,
  pageJobId?: string,
): Promise<JobLookup> {
  if (!pageJobId) return { status: "no_job" };

  const job = await prisma.job.findFirst({
    where: { id: pageJobId, userId },
    include: { JobTitle: true, Company: true, Location: true, Status: true },
  });
  if (!job) return { status: "no_job" };

  // Prisma's generated shape is structurally what convertJobToText reads but
  // is not nominally job.model's JobResponse — same cast as resumeLookup.
  return { status: "ok", job: job as unknown as JobResponse };
}

function addedJobIdOf(output: unknown): string | undefined {
  if (!output || typeof output !== "object") return undefined;
  const { jobId, duplicateOf, validationError } = output as Record<string, unknown>;
  if (validationError) return undefined;
  if (typeof jobId === "string") return jobId;
  const duplicateId = (duplicateOf as { id?: unknown } | undefined)?.id;
  return typeof duplicateId === "string" ? duplicateId : undefined;
}

// Reads the full request transcript, not the windowed model copy, so an add
// the window dropped still counts. Same walk as resolvePastedText.
export function findChatAddedJobId(messages: UIMessage[]): string | undefined {
  let userMessagesSeen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "user" && !isButtonClick(message)) {
      userMessagesSeen++;
      if (userMessagesSeen > APP_CONSTANTS.AGENT_CHAT_ADDED_JOB_ACTIVE_USER_MESSAGES) {
        return undefined;
      }
    }
    const parts = message?.parts ?? [];
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j];
      if (!isToolUIPart(part) || getToolName(part) !== "add_job") continue;
      if (part.state !== "output-available") continue;
      const jobId = addedJobIdOf(part.output);
      if (jobId) return jobId;
    }
  }
  return undefined;
}

export type JobTargetLookup =
  | { status: "ok"; job: JobResponse; source: AgentJobSource }
  | { status: "needs_selection"; jobs: AgentJobChoice[] }
  | { status: "no_job"; source?: AgentJobSource };

type Candidate = { source: AgentJobSource; id: string };

// Filter by source before dropping a repeated id: the added job can also be
// the open page, and source added_in_chat must still find it.
function candidatesFor(
  targets: { pageJobId?: string; addedJobId?: string; source?: AgentJobSource },
): Candidate[] {
  const { pageJobId, addedJobId, source } = targets;
  const all: Candidate[] = [];
  if (pageJobId) all.push({ source: "open_page", id: pageJobId });
  if (addedJobId) all.push({ source: "added_in_chat", id: addedJobId });
  return all
    .filter((candidate) => !source || candidate.source === source)
    .filter((candidate, i, list) => list.findIndex((c) => c.id === candidate.id) === i);
}

// Both ids are client-supplied (pageContext and the transcript), so each goes
// through resolveJobForAgent's userId-scoped query. With a source, only that
// candidate is read and a missing one never falls back to the other.
export async function resolveJobTarget(
  userId: string,
  targets: { pageJobId?: string; addedJobId?: string; source?: AgentJobSource },
): Promise<JobTargetLookup> {
  const { source } = targets;
  const candidates = candidatesFor(targets);
  if (candidates.length === 0) {
    return source ? { status: "no_job", source } : { status: "no_job" };
  }

  const lookups = await Promise.all(
    candidates.map((candidate) => resolveJobForAgent(userId, candidate.id)),
  );
  const found = candidates.flatMap((candidate, i) => {
    const lookup = lookups[i];
    return lookup.status === "ok" ? [{ source: candidate.source, job: lookup.job }] : [];
  });

  if (found.length === 0) {
    return source ? { status: "no_job", source } : { status: "no_job" };
  }
  if (found.length === 1) return { status: "ok", ...found[0] };
  return {
    status: "needs_selection",
    jobs: found.map(({ source, job }) => ({
      source,
      title: job.JobTitle.label,
      company: job.Company.label,
    })),
  };
}
