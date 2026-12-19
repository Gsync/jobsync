import type { SqlClient } from "../migrate/run";
import { quoteIdent } from "../wait/classify";

export function table(schema: string, name: string) {
  return `${quoteIdent(schema)}.${quoteIdent(name)}`;
}

export async function inTransaction<T>(client: SqlClient, fn: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    const result = await fn();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
