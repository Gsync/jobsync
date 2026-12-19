import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { Client } from "pg";
import { nameProblem, newEmailProblem } from "./accounts/identity";
import { generateKey, hashKey, normalizeKey } from "./accounts/keys";
import { BCRYPT_ROUNDS, newPasswordProblem } from "./accounts/password";
import { promptHidden, promptText } from "./accounts/prompt";
import { accountExists, resetCredentials } from "./accounts/reset";
import { issueSetupSecret } from "./accounts/setup";
import { createUser, formatUserList, listUsers, makeAdmin } from "./accounts/users";
import { schemaFromUrl } from "./migrate/plan";
import type { SqlClient } from "./migrate/run";
import { redact } from "./wait/classify";
import { resolveDatabaseUrl } from "./wait/resolve";

const { url } = resolveDatabaseUrl(process.env);
const lockExpiry = "Any sign-in lock on this email expires within 15 minutes.";
const usage = "Usage: accounts.js setup-secret | list-users | make-admin <email> | create-user | reset-password <email> | lock-user <email>";

async function withClient<T>(fn: (client: SqlClient, schema: string) => Promise<T>) {
  if (!url) throw new Error("Database connection unavailable. Set DATABASE_URL or BUNDLED_DATABASE_URL.");
  const schema = schemaFromUrl(url) || "public";
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  try {
    await client.connect();
    return await fn(client, schema);
  } finally {
    await client.end().catch((error: Error) => {
      console.error(`Closing the database connection failed: ${redact(error.message, url)}`);
    });
  }
}

async function newPasswordHash() {
  const password = await promptHidden("New password: ");
  const problem = newPasswordProblem(password);
  if (problem) throw new Error(problem);
  if (await promptHidden("Confirm password: ") !== password) throw new Error("Passwords do not match.");
  return hash(password, BCRYPT_ROUNDS);
}

async function createAccount() {
  const email = (await promptText("Email: ")).trim();
  const emailError = newEmailProblem(email);
  if (emailError) throw new Error(emailError);
  const name = (await promptText("Name: ")).trim();
  const nameError = nameProblem(name);
  if (nameError) throw new Error(nameError);
  const passwordHash = await newPasswordHash();
  const result = await withClient((client, schema) => createUser(client, schema, { email, name, passwordHash }));
  if (!result.ok) throw new Error("An account with that email already exists.");
  return `Account created. Registration and roles unchanged. ${lockExpiry}`;
}

async function setupSecret() {
  const secret = generateKey();
  const secretHash = hashKey(normalizeKey(secret)!);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const result = await withClient((client, schema) => issueSetupSecret(client, schema, { secretHash, expiresAt }));
  if (result === "already-complete") throw new Error("Setup is already complete.");
  return `Setup secret: ${secret}\nExpires ${expiresAt.toISOString()}. To use it, open /setup.`;
}

async function resetAccount(email: string, lock: boolean) {
  // Asked before the prompts; the reset's own locked lookup still decides
  if (!lock && !await withClient((client, schema) => accountExists(client, schema, email))) throw new Error("No such account.");
  const passwordHash = lock ? await hash(randomBytes(32).toString("base64url"), BCRYPT_ROUNDS) : await newPasswordHash();
  const result = await withClient((client, schema) => resetCredentials(client, schema, { email, passwordHash }));
  if (!result.found) throw new Error("No such account.");
  const revoked = `Sessions signed out, recovery key cleared, ${result.tokensDeleted} access tokens deleted.`;
  if (lock) return `${revoked} Account data preserved. Run reset-password to restore access.`;
  return `${revoked} ${lockExpiry} At next sign-in, set up a new recovery key.`;
}

async function main(args: string[]) {
  const [command, email] = args;
  const needsEmail = ["make-admin", "reset-password", "lock-user"].includes(command);
  if (args.length !== (needsEmail ? 2 : 1) || (needsEmail && !email.trim())) throw new Error(usage);
  switch (command) {
    case "setup-secret": return setupSecret();
    case "list-users": return formatUserList(await withClient(listUsers));
    case "make-admin":
      if (!await withClient((client, schema) => makeAdmin(client, schema, email))) throw new Error("No such account.");
      return "Account has administrator access.";
    case "create-user": return createAccount();
    case "reset-password": return resetAccount(email, false);
    case "lock-user": return resetAccount(email, true);
    default: throw new Error(usage);
  }
}

main(process.argv.slice(2)).then(message => console.log(message)).catch((error: Error) => {
  console.error(redact(error.message, url));
  process.exitCode = 1;
});
