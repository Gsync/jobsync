import { isDemoServing } from "@/lib/demo/mode";
import { blockOutboundFetch } from "@/lib/demo/network";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (isDemoServing()) blockOutboundFetch();
    const { clearInterruptedRuns, syncSchedulerState } = await import("@/lib/scheduler");
    const { startMetrics } = await import("@/lib/telemetry");
    startMetrics();
    await clearInterruptedRuns();
    await syncSchedulerState();
  }
}

export async function onRequestError() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { countErrorEvent } = await import("@/lib/telemetry");
    countErrorEvent("crash");
  }
}
