import type { SqlClient } from "../migrate/run";
import { quoteIdent } from "../wait/classify";

export const PLACEHOLDER_AUTH_SECRET = "your-auth-secret";
export const AUTH_SECRET_NAME = "auth_secret";
export const RETIRED_MESSAGE = "AUTH_SECRET is set — deleted the secret generated earlier from the database.";

export type SecretSource = "env" | "stored" | "generated";

export interface SecretStore {
  claim(candidate: string): Promise<string>;
  /** Resolves true when it deleted a row. */
  retire(): Promise<boolean>;
}

const isBlank = (value: string) => value.trim() === "";
const table = (schema: string) => `${quoteIdent(schema)}."AppSecret"`;

export async function resolveAuthSecret(
  env: Record<string, string | undefined>,
  store: SecretStore,
  generate: () => string,
): Promise<{ secret: string; source: SecretSource; retired: boolean }> {
  // $(...) in the entrypoint strips trailing newlines; check what Auth.js gets
  const value = env.AUTH_SECRET?.replace(/\n+$/, "");
  if (value !== undefined && !isBlank(value) && value !== PLACEHOLDER_AUTH_SECRET) {
    const retired = await store.retire();
    return { secret: value, source: "env", retired };
  }

  const candidate = generate();
  const stored = await store.claim(candidate);
  if (isBlank(stored)) {
    throw new Error(`AppSecret row "${AUTH_SECRET_NAME}" is empty: delete it and restart.`);
  }
  return { secret: stored, source: stored === candidate ? "generated" : "stored", retired: false };
}

// Insert-then-read, so two starts at once both end with the winner's value
export async function claimSecret(client: SqlClient, schema: string, name: string, candidate: string): Promise<string> {
  await client.query(
    `INSERT INTO ${table(schema)} ("name", "value") VALUES ($1, $2) ON CONFLICT ("name") DO NOTHING`,
    [name, candidate],
  );
  const { rows } = await client.query(`SELECT "value" FROM ${table(schema)} WHERE "name" = $1`, [name]);
  if (rows.length === 0) throw new Error(`AppSecret row "${name}" is missing after insert.`);
  return rows[0].value;
}

// RETURNING stands in for rowCount, which SqlClient does not expose
export async function retireSecret(client: SqlClient, schema: string, name: string): Promise<boolean> {
  const { rows } = await client.query(`DELETE FROM ${table(schema)} WHERE "name" = $1 RETURNING "name"`, [name]);
  return rows.length > 0;
}

export function generatedMessage(env: Record<string, string | undefined>): string {
  const plain = "AUTH_SECRET was not set — generated one and stored it in the database.";
  const external = env.BUNDLED_DATABASE_URL !== undefined && env.BUNDLED_DATABASE_URL !== env.DATABASE_URL;
  if (!external) return plain;
  return `${plain} With your own database, set AUTH_SECRET in .env so database snapshots and statement logs don't carry it.`;
}
