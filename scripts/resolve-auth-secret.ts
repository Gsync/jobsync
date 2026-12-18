import { randomBytes } from "node:crypto";
import { Client } from "pg";
import {
  AUTH_SECRET_NAME,
  RETIRED_MESSAGE,
  claimSecret,
  generatedMessage,
  resolveAuthSecret,
  retireSecret,
  type SecretStore,
} from "./auth/secret";
import type { SqlClient } from "./migrate/run";
import { schemaFromUrl } from "./migrate/plan";
import { redact } from "./wait/classify";

const url = process.env.DATABASE_URL ?? "";

async function withClient<T>(fn: (client: SqlClient) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  try {
    await client.connect();
    return await fn(client);
  } finally {
    await client.end().catch((error: Error) => {
      console.error(`Closing the database connection failed: ${redact(error.message, url)}`);
    });
  }
}

async function main() {
  // Inside main: a bad URL then reaches the redacting handler below
  const schema = schemaFromUrl(url) || "public";
  const store: SecretStore = {
    claim: (candidate) => withClient((client) => claimSecret(client, schema, AUTH_SECRET_NAME, candidate)),
    retire: () => withClient((client) => retireSecret(client, schema, AUTH_SECRET_NAME)),
  };
  return resolveAuthSecret(process.env, store, () => randomBytes(32).toString("base64"));
}

// stdout carries only the secret, for the entrypoint's $(...); logs go to stderr
main().then(
  ({ secret, source, retired }) => {
    process.stdout.write(secret);
    if (source === "generated") console.error(generatedMessage(process.env));
    if (retired) console.error(RETIRED_MESSAGE);
  },
  (error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Could not read or store AUTH_SECRET in the database: ${redact(message, url)}`);
    process.exit(1);
  },
);
