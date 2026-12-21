import { Client, escapeLiteral } from "pg";
import { inTransaction } from "../accounts/sql";
import type { SqlClient } from "../migrate/run";
import { classify } from "../wait/classify";
import { DEMO_DB } from "./constants";

const INSUFFICIENT_PRIVILEGE = "42501";
const TIMEOUT_MS = 5_000;

// Each must fail on permission alone, not on a read-only setting
const WRITE_PROBES = [
  'UPDATE public."User" SET name = name WHERE false',
  "CREATE TEMP TABLE demo_write_probe (id int)",
  "CREATE TABLE public.demo_write_probe (id int)",
];

export async function withClient<T>(url: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: TIMEOUT_MS });
  // A dropped connection already fails the query; unheard, it would crash
  client.on("error", () => {});
  try {
    await client.connect();
    return await fn(client);
  } finally {
    // Ignored: the outcome is already decided
    await client.end().catch(() => {});
  }
}

export async function wipeDatabase(client: SqlClient): Promise<void> {
  await inTransaction(client, async () => {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE");
    await client.query("CREATE SCHEMA public");
  });
}

// Roles outlive a wipe, so this also runs over an existing one
export async function createReaderRole(client: SqlClient, password: string): Promise<void> {
  const role = DEMO_DB.readerRole;
  await inTransaction(client, async () => {
    const found = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    const verb = found.rows.length === 0 ? "CREATE" : "ALTER";
    await client.query(
      `${verb} ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ${escapeLiteral(password)}`,
    );
    await client.query(`ALTER ROLE ${role} SET default_transaction_read_only = on`);
    await client.query(`ALTER ROLE ${role} SET statement_timeout = '10s'`);

    await client.query(`REVOKE ALL ON DATABASE ${DEMO_DB.name} FROM PUBLIC`);
    await client.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await client.query("REVOKE CONNECT, TEMPORARY ON DATABASE postgres, template1 FROM PUBLIC");

    await client.query(`GRANT CONNECT ON DATABASE ${DEMO_DB.name} TO ${role}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await client.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
  });
}

// One transaction each: after a failure Postgres refuses the rest of it
async function failureCode(client: SqlClient, sql: string): Promise<string | null> {
  await client.query("BEGIN READ WRITE");
  try {
    await client.query(sql);
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  } finally {
    await client.query("ROLLBACK");
  }
}

export async function assertReaderCannotWrite(client: SqlClient): Promise<void> {
  for (const sql of WRITE_PROBES) {
    const code = await failureCode(client, sql);
    if (code !== INSUFFICIENT_PRIVILEGE) {
      throw new Error(`Postgres must refuse the read-only role "${sql}", but answered: ${code ?? "allowed"}.`);
    }
  }
}

export async function assertOwnerNeedsPassword(target: { host: string; port: number }): Promise<void> {
  const client = new Client({
    host: target.host,
    port: target.port,
    user: DEMO_DB.ownerRole,
    database: DEMO_DB.name,
    // A function, because pg replaces a plain "" with PGPASSWORD
    password: () => "",
    connectionTimeoutMillis: TIMEOUT_MS,
  });
  client.on("error", () => {});
  try {
    await client.connect();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (classify(code, message) === "auth") return;
    throw error;
  } finally {
    // Ignored: the outcome is already decided
    await client.end().catch(() => {});
  }
  throw new Error("The database owner can log in without a password. Create the database with POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256.");
}
