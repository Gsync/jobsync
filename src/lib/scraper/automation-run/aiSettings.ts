import pLimit from "p-limit";
import { APP_CONSTANTS } from "@/lib/constants";
import type { ProviderType } from "@/lib/ai/providers";
import { isLocalProvider } from "@/lib/ai/provider-registry";
import { rateGateEnabled } from "@/lib/ai/rateGate";

export { getUserAiSettings } from "@/lib/ai/aiConfig";

// Local servers serialize on the GPU, so it must process matches one at a time;
// other providers can fan out concurrently. Fork: with a requests-per-minute
// cap (AI_RPM_LIMIT) the minute's allowance is the bottleneck, so fanning out
// only queues calls at the gate; one at a time keeps the run's log in order.
export function getAutomationMatchLimit(provider: ProviderType) {
  const concurrency =
    isLocalProvider(provider) || rateGateEnabled()
      ? 1
      : APP_CONSTANTS.AUTOMATION_MATCH_CONCURRENCY;
  return pLimit(concurrency);
}
