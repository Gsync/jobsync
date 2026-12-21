import { checkWipe, type DbState } from "./contents";

export interface SetupSteps {
  readState(): Promise<DbState>;
  wipe(): Promise<void>;
  migrate(): Promise<void>;
  seed(): Promise<void>;
  createReader(): Promise<void>;
}

// Every run starts from the wipe, so a stop after any step is recovered
export async function prepareDatabase(steps: SetupSteps, shipped: string[]): Promise<void> {
  const contents = checkWipe(await steps.readState(), shipped);
  if (!contents.ok) {
    throw new Error(`Refusing to wipe the demo database: ${contents.reason}. Nothing was changed.`);
  }
  await steps.wipe();
  await steps.migrate();
  await steps.seed();
  await steps.createReader();
}
