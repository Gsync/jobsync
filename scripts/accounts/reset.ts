import type { SqlClient } from "../migrate/run";
import { inTransaction, table } from "./sql";

class UnknownAccount extends Error {}

export async function accountExists(client: SqlClient, schema: string, email: string): Promise<boolean> {
  const { rows } = await client.query(`SELECT "id" FROM ${table(schema, "User")} WHERE "email" = $1`, [email]);
  return rows.length > 0;
}

export async function resetCredentials(
  client: SqlClient, schema: string, input: { email: string; passwordHash: string },
): Promise<{ found: false } | { found: true; tokensDeleted: number }> {
  const users = table(schema, "User");
  try {
    return await inTransaction(client, async () => {
      const { rows } = await client.query(
        `SELECT "id" FROM ${users} WHERE "email" = $1 FOR UPDATE`, [input.email],
      );
      if (!rows.length) throw new UnknownAccount();
      const id: string = rows[0].id;
      await client.query(
        `UPDATE ${users} SET "password" = $1, "recoveryKeyHash" = NULL, "recoveryKeyCreatedAt" = NULL,
         "sessionVersion" = "sessionVersion" + 1 WHERE "id" = $2`, [input.passwordHash, id],
      );
      const tokens = await client.query(
        `DELETE FROM ${table(schema, "McpAccessToken")} WHERE "userId" = $1 RETURNING "id"`, [id],
      );
      return { found: true, tokensDeleted: tokens.rows.length };
    });
  } catch (error) {
    if (error instanceof UnknownAccount) return { found: false };
    throw error;
  }
}
