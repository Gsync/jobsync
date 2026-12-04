export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { clearInterruptedRuns, syncSchedulerState } = await import("@/lib/scheduler");
    await clearInterruptedRuns();
    await syncSchedulerState();
  }
}
