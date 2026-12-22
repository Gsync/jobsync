// Runs here because the importer exists only inside the app's own build
export async function seedDemoAndExit(): Promise<never> {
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
