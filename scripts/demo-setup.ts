import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEMO_DB, demoDatabaseUrl } from "./demo/constants";
import { readDbState } from "./demo/contents";
import { createReaderRole, wipeDatabase, withClient } from "./demo/database";
import { childEnv, requireSettings } from "./demo/env";
import { prepareDatabase } from "./demo/setup";
import { readMigrations } from "./migrate/files";
import { redact } from "./wait/classify";

// Compiled to /app/scripts/dist/
const APP_DIR = path.resolve(__dirname, "../..");
const STEP_TIMEOUT_MS = 5 * 60_000;

function runNode(script: string, env: Record<string, string>): void {
  const { status, error } = spawnSync(process.execPath, [script], {
    cwd: APP_DIR,
    env: { ...childEnv(process.env), ...env },
    stdio: "inherit",
    timeout: STEP_TIMEOUT_MS,
  });
  if (status !== 0) throw new Error(`${script} failed (${error?.message ?? `exit code ${status}`}).`);
}

function readSettings() {
  const settings = requireSettings(process.env, [
    "DEMO_DB_OWNER_PASSWORD",
    "DEMO_DB_READER_PASSWORD",
    "AUTH_SECRET",
    "ENCRYPTION_KEY",
    "TZ",
  ]);
  const { timeZone } = JSON.parse(readFileSync(path.join(APP_DIR, "demo/meta.json"), "utf8"));
  if (settings.TZ !== timeZone) throw new Error(`TZ must be ${timeZone}, the time zone of the demo data.`);
  if (settings.DEMO_DB_OWNER_PASSWORD === settings.DEMO_DB_READER_PASSWORD) {
    throw new Error("DEMO_DB_OWNER_PASSWORD and DEMO_DB_READER_PASSWORD must differ, or the app could log in as the owner.");
  }
  return settings;
}

async function main(): Promise<void> {
  const settings = readSettings();
  const url = demoDatabaseUrl("owner", settings.DEMO_DB_OWNER_PASSWORD);
  const shipped = readMigrations(path.join(APP_DIR, "prisma/migrations")).map((migration) => migration.name);

  runNode("scripts/dist/wait-for-db.js", { DATABASE_URL: url, CREATE_DATABASE_IF_MISSING: "0" });
  try {
    await prepareDatabase(
      {
        readState: () => withClient(url, readDbState),
        wipe: () => withClient(url, wipeDatabase),
        migrate: async () => runNode("scripts/dist/migrate-deploy.js", { DATABASE_URL: url }),
        // The app seeds itself and exits: src/instrumentation.ts
        seed: async () =>
          runNode("server.js", {
            DATABASE_URL: url,
            DEMO_MODE: "1",
            DEMO_PHASE: "setup",
            HOSTNAME: DEMO_DB.host,
            PORT: process.env.PORT ?? "3737",
          }),
        createReader: () =>
          withClient(url, (client) => createReaderRole(client, settings.DEMO_DB_READER_PASSWORD)),
      },
      shipped,
    );
  } catch (error) {
    throw new Error(redact(error instanceof Error ? error.message : String(error), url));
  }
  console.log("[Demo] The demo database is ready.");
}

main().then(
  () => process.exit(0),
  (error: Error) => {
    console.error(`[Demo] Setup stopped: ${error.message}`);
    process.exit(1);
  },
);
