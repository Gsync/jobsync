import { cleanDescription } from "@/lib/agent/steps/jobDetails";
import { resolveJobForAgent } from "@/lib/agent/steps/jobLookup";
import { APP_CONSTANTS } from "@/lib/constants";
import { classifyDescriptionCompleteness } from "@/lib/jobs/descriptionCompleteness";
import type { AgentQuizResult, QuizRequest } from "@/models/agent.model";
import type { JobResponse } from "@/models/job.model";

export type QuizJobTargets = { request?: QuizRequest; pageJobId?: string; addedJobId?: string };

export type QuizJobLookup =
  | { status: "ok"; job: JobResponse; description: string }
  | Extract<AgentQuizResult, { status: "no_job" | "job_not_found" | "no_description" | "description_too_long" }>;

// Every id comes from the browser, so each is read through resolveJobForAgent's
// userId-scoped query. One job is chosen up front and there is no fall-back: a
// quiz on a job the user did not mean is worse than no quiz.
export async function resolveQuizJob(userId: string, targets: QuizJobTargets): Promise<QuizJobLookup> {
  const { request, pageJobId, addedJobId } = targets;
  // "" is a button whose job id was unusable, so it must not reach the page job
  const jobId = request?.jobId ?? (pageJobId || addedJobId);
  if (jobId === undefined) return { status: "no_job" };

  const lookup = await resolveJobForAgent(userId, jobId);
  if (lookup.status !== "ok") return { status: "job_not_found" };

  const { job } = lookup;
  const named = { jobId: job.id, jobTitle: job.JobTitle.label };
  // On its own, not through preprocessJob: that counts the title and company
  // towards its minimum, so a long pair would let an "N/A" description through
  const description = cleanDescription(job.description);
  if (classifyDescriptionCompleteness(description) === "title-only") {
    return { status: "no_description", ...named };
  }
  if (description.length > APP_CONSTANTS.QUIZ_DESCRIPTION_MAX_CHARS) {
    return { status: "description_too_long", ...named };
  }
  return { status: "ok", job, description };
}
