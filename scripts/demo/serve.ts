import { DatabaseError } from "pg";
import type { SqlClient } from "../migrate/run";
import { DEMO_USER } from "./constants";
import { withClient } from "./database";
import { childEnv, type Env } from "./env";

const CHECK_EVERY_MS = 30_000;
const MAX_FAILED_CHECKS = 4;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 00:05 and not midnight, so setup always runs on the new day
export function msUntilRestart(now: Date): number {
  const restart = new Date(now);
  restart.setHours(0, 5, 0, 0);
  if (restart <= now) restart.setDate(restart.getDate() + 1);
  return restart.getTime() - now.getTime();
}

export function buildAppEnv(
  env: Env,
  app: { userId: string; databaseUrl: string; port: number },
): Record<string, string> {
  return {
    ...childEnv(env),
    // Without it server.js listens on every address, past the gate
    HOSTNAME: "127.0.0.1",
    PORT: String(app.port),
    DATABASE_URL: app.databaseUrl,
    DEMO_MODE: "1",
    DEMO_PHASE: "serve",
    DEMO_USER_ID: app.userId,
    DISABLE_REGISTRATION: "true",
    MCP_ENABLED: "false",
    AUTH_TRUST_HOST: "true",
  };
}

export async function readDemoUserId(client: SqlClient): Promise<string | undefined> {
  const { rows } = await client.query('SELECT id FROM public."User" WHERE email = $1', [DEMO_USER.email]);
  return rows[0]?.id;
}

// Anything Postgres did not answer, plus its own "not now" answers
function isConnectionError(error: unknown): boolean {
  return !(error instanceof DatabaseError) || /^(08|53300|57P0)/.test(error.code ?? "");
}

// Resolves with the reason to stop, once there is one
export async function watchDatabase(databaseUrl: string, userId: string): Promise<string> {
  let failedChecks = 0;
  while (failedChecks < MAX_FAILED_CHECKS) {
    await sleep(CHECK_EVERY_MS);
    try {
      if ((await withClient(databaseUrl, readDemoUserId)) !== userId) return "the demo user is gone or changed";
      failedChecks = 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isConnectionError(error)) return `the database refused a check (${message})`;
      failedChecks++;
      console.error(`[Demo] Database check ${failedChecks} of ${MAX_FAILED_CHECKS} failed: ${message}`);
    }
  }
  return "the database stopped answering";
}
