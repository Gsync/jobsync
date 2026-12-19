import type { SqlClient } from "../migrate/run";
import { CONTACT_ROLES, JOB_SOURCES, JOB_STAGES, JOB_STATUSES } from "./defaults";
import { inTransaction, table } from "./sql";

export async function seedUserDefaults(client: SqlClient, schema: string, userId: string) {
  for (const [name, defaults] of [["JobSource", JOB_SOURCES], ["ContactRole", CONTACT_ROLES]] as const) {
    for (const { label, value } of defaults) {
      await client.query(
        `INSERT INTO ${table(schema, name)} ("id", "label", "value", "createdBy")
         VALUES (gen_random_uuid()::text, $1, $2, $3)`, [label, value, userId],
      );
    }
  }

  const statuses = table(schema, "JobStatus");
  for (const { label, value } of JOB_STATUSES) {
    await client.query(
      `INSERT INTO ${statuses} ("id", "label", "value") VALUES (gen_random_uuid()::text, $1, $2)
       ON CONFLICT ("value") DO NOTHING`, [label, value],
    );
  }
  for (const stage of JOB_STAGES) {
    await client.query(
      `INSERT INTO ${table(schema, "JobStageType")} ("id", "label", "value", "sortOrder", "createdBy", "statusId")
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, (SELECT "id" FROM ${statuses} WHERE "value" = $5))`,
      [stage.label, stage.value, stage.sortOrder, userId, stage.status],
    );
  }
}

type NewUser = { name: string; email: string; passwordHash: string };
type Created = { ok: true; id: string } | { ok: false; reason: "duplicate" };
class DuplicateEmail extends Error {}

export async function createUser(client: SqlClient, schema: string, input: NewUser): Promise<Created> {
  try {
    return await inTransaction(client, async () => {
      const { rows } = await client.query(
        `INSERT INTO ${table(schema, "User")} ("id", "name", "email", "password")
         VALUES (gen_random_uuid()::text, $1, $2, $3)
         ON CONFLICT ("email") DO NOTHING RETURNING "id"`, [input.name, input.email, input.passwordHash],
      );
      if (!rows.length) throw new DuplicateEmail();
      const id: string = rows[0].id;
      await seedUserDefaults(client, schema, id);
      return { ok: true, id };
    });
  } catch (error) {
    if (error instanceof DuplicateEmail) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

type ListedUser = { email: string; name: string; createdAt: Date; isAdmin: boolean };

export async function listUsers(client: SqlClient, schema: string): Promise<ListedUser[]> {
  const { rows } = await client.query(
    `SELECT "email", "name", "createdAt" AT TIME ZONE 'UTC' AS "createdAt", "isAdmin"
     FROM ${table(schema, "User")} ORDER BY "createdAt", "id"`,
  );
  return rows;
}

export function formatUserList(rows: ListedUser[]): string {
  const lines = rows.map(row =>
    [JSON.stringify(row.email), JSON.stringify(row.name), row.createdAt.toISOString(), row.isAdmin].join("\t"),
  );
  return ["Email\tName\tCreated (UTC)\tAdmin", ...lines].join("\n");
}

export async function makeAdmin(client: SqlClient, schema: string, email: string): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE ${table(schema, "User")} SET "isAdmin" = TRUE WHERE "email" = $1 RETURNING "id"`, [email],
  );
  return rows.length > 0;
}
