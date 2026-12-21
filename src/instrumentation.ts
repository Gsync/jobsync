import { isDemoMode, isDemoServing } from "@/lib/demo/mode";
import { blockOutboundFetch } from "@/lib/demo/network";

// Runs here because the importer exists only inside the app's own build
async function seedDemoAndExit(): Promise<never> {
  try {
    const { runDemoSetup } = await import("@/lib/demo/setup");
    await runDemoSetup();
    console.log("[Demo] Loaded the demo data.");
    process.exit(0);
  } catch (error) {
    console.error("[Demo] Loading the demo data failed:", error);
    process.exit(1);
  }
}

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (isDemoMode() && !isDemoServing()) await seedDemoAndExit();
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
