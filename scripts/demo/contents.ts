import type { SqlClient } from "../migrate/run";
import { DEMO_USER } from "./constants";

// null means the table does not exist
export type DbState = {
  tables: string[];
  migrations: string[] | null;
  userEmails: string[] | null;
};

export type ContentsCheck = { ok: true } | { ok: false; reason: string };

const MIGRATIONS_TABLE = "public._prisma_migrations";
const USER_TABLE = "public.User";

// pg_class, because information_schema hides tables the role cannot read.
// Views and foreign tables count: a wipe would drop those too.
const TABLES_SQL = `SELECT n.nspname || '.' || c.relname AS name
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
ORDER BY 1`;

async function readColumn(client: SqlClient, sql: string): Promise<string[]> {
  const { rows } = await client.query(sql);
  return rows.map((row) => row.value);
}

export async function readDbState(client: SqlClient): Promise<DbState> {
  const { rows } = await client.query(TABLES_SQL);
  const tables: string[] = rows.map((row) => row.name);
  return {
    tables,
    migrations: tables.includes(MIGRATIONS_TABLE)
      ? await readColumn(client, 'SELECT migration_name AS value FROM public."_prisma_migrations"')
      : null,
    userEmails: tables.includes(USER_TABLE)
      ? await readColumn(client, 'SELECT email AS value FROM public."User"')
      : null,
  };
}

const refuse = (reason: string): ContentsCheck => ({ ok: false, reason });

export function checkWipe(state: DbState, shipped: string[]): ContentsCheck {
  if (state.tables.length === 0) return { ok: true };

  const outside = state.tables.find((name) => !name.startsWith("public."));
  if (outside) return refuse(`it holds a table outside the public schema: ${outside}`);
  if (!state.migrations) return refuse("it holds tables but no migration history");
  if (state.migrations.length === 0 && state.tables.length > 1) {
    return refuse("its migration history is empty but it holds other tables");
  }
  const unknown = state.migrations.find((name) => !shipped.includes(name));
  if (unknown) return refuse(`it records a migration this version does not ship: ${unknown}`);
  if (state.userEmails?.some((email) => email !== DEMO_USER.email)) {
    return refuse("it holds an account other than the demo user");
  }
  return { ok: true };
}

export function checkServe(state: DbState, shipped: string[]): ContentsCheck {
  const contents = checkWipe(state, shipped);
  if (!contents.ok) return contents;

  const missing = shipped.find((name) => !state.migrations?.includes(name));
  if (missing) return refuse(`it is missing the migration ${missing}`);
  if (state.userEmails?.length !== 1) return refuse("it does not hold exactly one user");
  return { ok: true };
}
