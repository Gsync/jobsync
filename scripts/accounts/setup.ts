import type { SqlClient } from "../migrate/run";
import { inTransaction, table } from "./sql";

export function isSetupSecretRequired(): boolean {
  return process.env.REQUIRE_SETUP_SECRET === "true";
}

export async function issueSetupSecret(
  client: SqlClient, schema: string, input: { secretHash: string; expiresAt: Date },
): Promise<"issued" | "already-complete"> {
  if (!isSetupSecretRequired()) {
    throw new Error("Setup secrets are disabled. Set REQUIRE_SETUP_SECRET=true and recreate the app container before issuing a secret.");
  }
  const settings = table(schema, "InstanceSettings");
  return inTransaction(client, async () => {
    await client.query(
      `INSERT INTO ${settings} ("id", "setupCompletedAt")
       VALUES (1, CASE WHEN EXISTS (SELECT 1 FROM ${table(schema, "User")}) THEN CURRENT_TIMESTAMP END)
       ON CONFLICT ("id") DO NOTHING`,
    );
    const { rows } = await client.query(
      `UPDATE ${settings} SET "setupSecretHash" = $1, "setupSecretExpiresAt" = $2::timestamptz AT TIME ZONE 'UTC'
       WHERE "id" = 1 AND "setupCompletedAt" IS NULL RETURNING "id"`, [input.secretHash, input.expiresAt],
    );
    return rows.length ? "issued" : "already-complete";
  });
}
