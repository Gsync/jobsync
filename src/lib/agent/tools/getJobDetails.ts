import { tool } from "ai";
import { AGENT_TOOL_DESCRIPTIONS } from "@/lib/agent/prompt";
import { AgentGetJobDetailsSchema } from "@/models/agent.schema";
import { resolveJobTarget } from "@/lib/agent/steps/jobLookup";
import { toJobDetailsResult } from "@/lib/agent/steps/jobDetails";
import { log } from "@/lib/telemetry";
import type { AgentGetJobDetailsResult } from "@/models/agent.model";

/**
 * userId comes from the route's authenticated session, pageJobId from
 * pageContext and addedJobId from the request transcript. All three are
 * closure parameters — anything with those names in the model's input is
 * ignored. Same IDOR boundary as buildGetResumeTool, and it has a dedicated
 * test.
 */
export function buildGetJobDetailsTool({ userId, pageJobId, addedJobId }: {
  userId: string;
  pageJobId?: string;
  addedJobId?: string;
}) {
  return tool({
    description: AGENT_TOOL_DESCRIPTIONS.get_job_details,
    inputSchema: AgentGetJobDetailsSchema,
    // Not in toolApproval: this reads the caller's own data and shows it only
    // to them. The gate exists to stop writes the user has not seen.
    execute: async (raw): Promise<AgentGetJobDetailsResult> => {
      try {
        const lookup = await resolveJobTarget(userId, {
          pageJobId,
          addedJobId,
          source: raw?.source,
        });
        if (lookup.status !== "ok") return lookup;
        return toJobDetailsResult(lookup.job, lookup.source);
      } catch (error) {
        log.error("[agent-chat] get_job_details failed", { error: String(error) });
        // Returned, not thrown, so the model can tell the user rather than
        // the whole turn failing.
        return {
          status: "unreadable",
          reason: "Reading the job failed. Try again, or open it from the Jobs page.",
        };
      }
    },
  });
}
