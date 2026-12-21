import { spawn } from "node:child_process";
import path from "node:path";
import { DEMO_DB, demoDatabaseUrl } from "./demo/constants";
import { checkServe, readDbState } from "./demo/contents";
import { assertOwnerNeedsPassword, assertReaderCannotWrite, withClient } from "./demo/database";
import { requireSettings } from "./demo/env";
import { createGate } from "./demo/gate";
import { buildAppEnv, msUntilRestart, readDemoUserId, watchDatabase } from "./demo/serve";
import { readMigrations } from "./migrate/files";
import { redact } from "./wait/classify";

// Compiled to /app/scripts/dist/
const APP_DIR = path.resolve(__dirname, "../..");
const PORT = Number(process.env.PORT) || 3737;
const APP_PORT = PORT + 1;
const READY_WITHIN_MS = 90_000;

// The restart policy starts the container again, which reseeds it
function stop(reason: string, code = 1): never {
  console.log(`[Demo] Stopping: ${reason}`);
  process.exit(code);
}

function readSettings() {
  if (process.env.DEMO_DB_OWNER_PASSWORD) {
    throw new Error("DEMO_DB_OWNER_PASSWORD must not be set while serving");
  }
  return requireSettings(process.env, [
    "DEMO_DB_READER_PASSWORD",
    "AUTH_SECRET",
    "ENCRYPTION_KEY",
    "DEMO_ORIGIN_SECRET",
    "DEMO_ORIGIN_HEADER",
    "DEMO_DEPLOY_ID",
  ]);
}

async function verifyDatabase(databaseUrl: string): Promise<string> {
  const shipped = readMigrations(path.join(APP_DIR, "prisma/migrations")).map((migration) => migration.name);
  const userId = await withClient(databaseUrl, async (client) => {
    const contents = checkServe(await readDbState(client), shipped);
    if (!contents.ok) throw new Error(`Refusing to serve the database: ${contents.reason}`);
    await assertReaderCannotWrite(client);
    return readDemoUserId(client);
  });
  if (!userId) throw new Error("The demo user is missing");
  await assertOwnerNeedsPassword({ host: DEMO_DB.host, port: DEMO_DB.port });
  return userId;
}

function startApp(userId: string, databaseUrl: string): void {
  const app = spawn(process.execPath, ["server.js"], {
    cwd: APP_DIR,
    env: buildAppEnv(process.env, { userId, databaseUrl, port: APP_PORT }),
    stdio: "inherit",
  });
  app.on("error", (error) => stop(`JobSync did not start (${error.message})`));
  app.on("exit", (code, signal) => stop(`JobSync stopped (${signal ?? `exit code ${code}`})`));
  process.on("exit", () => app.kill());
}

async function isAppReady(): Promise<boolean> {
  try {
    const response = await fetch(`http://${DEMO_DB.host}:${APP_PORT}/dashboard`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
    return response.status === 200;
  } catch {
    // Expected until the app listens; the caller gives up after a while
    return false;
  }
}

async function waitForApp(): Promise<void> {
  const deadline = Date.now() + READY_WITHIN_MS;
  while (!(await isAppReady())) {
    if (Date.now() >= deadline) throw new Error("The dashboard did not answer within 90 seconds");
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

function startGate(settings: ReturnType<typeof readSettings>): void {
  const gate = createGate({
    headerName: settings.DEMO_ORIGIN_HEADER,
    secret: settings.DEMO_ORIGIN_SECRET,
    deployId: settings.DEMO_DEPLOY_ID,
    upstreamPort: APP_PORT,
  });
  gate.on("error", (error) => stop(`the gate failed (${error.message})`));
  gate.on("close", () => stop("the gate stopped"));
  gate.listen(PORT, () => console.log(`[Demo] Serving on port ${PORT}.`));
}

async function main(): Promise<void> {
  const settings = readSettings();
  // As process 1, Node ignores these unless they are handled
  process.once("SIGTERM", () => stop("asked to", 0));
  process.once("SIGINT", () => stop("asked to", 0));
  setTimeout(() => stop("time for the daily reseed"), msUntilRestart(new Date()));

  const databaseUrl = demoDatabaseUrl("reader", settings.DEMO_DB_READER_PASSWORD);
  try {
    const userId = await verifyDatabase(databaseUrl);
    startApp(userId, databaseUrl);
    await waitForApp();
    startGate(settings);
    stop(await watchDatabase(databaseUrl, userId));
  } catch (error) {
    throw new Error(redact(error instanceof Error ? error.message : String(error), databaseUrl));
  }
}

main().catch((error: Error) => stop(error.message));
