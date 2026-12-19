import { accountExists, resetCredentials } from "../../../scripts/accounts/reset";

const input = { email: "owner@example.com", passwordHash: "replacement" };

function database(found: boolean) {
  const query = vi.fn(async (sql: string, _values?: unknown[]) => {
    if (sql.includes("FOR UPDATE") && found) return { rows: [{ id: "owner" }] };
    if (sql.includes("DELETE FROM")) return { rows: [{ id: "a" }, { id: "b" }] };
    return { rows: [] };
  });
  return { query };
}

it("locks the account, replaces credentials and removes only its tokens in one transaction", async () => {
  const db = database(true);
  await expect(resetCredentials(db, "dev", input)).resolves.toEqual({ found: true, tokensDeleted: 2 });
  expect(db.query.mock.calls).toEqual([
    ["BEGIN"],
    [expect.stringMatching(/SELECT "id" FROM "dev"\."User" WHERE "email" = \$1 FOR UPDATE/), [input.email]],
    [expect.stringMatching(/UPDATE "dev"\."User"[\s\S]*WHERE "id" = \$2/), [input.passwordHash, "owner"]],
    [expect.stringMatching(/DELETE FROM "dev"\."McpAccessToken" WHERE "userId" = \$1 RETURNING "id"/), ["owner"]],
    ["COMMIT"],
  ]);
  const update = db.query.mock.calls[2][0];
  for (const assignment of ['"password" = $1', '"sessionVersion" = "sessionVersion" + 1',
    '"recoveryKeyHash" = NULL', '"recoveryKeyCreatedAt" = NULL']) expect(update).toContain(assignment);
  expect(update).not.toMatch(/isAdmin|InstanceSettings/);
});

it("rolls back for an unknown email without touching tokens", async () => {
  const db = database(false);
  await expect(resetCredentials(db, "dev", input)).resolves.toEqual({ found: false });
  expect(db.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", expect.stringContaining("FOR UPDATE"), "ROLLBACK"]);
});

// reset-password checks first, so a mistyped email costs no password prompts
it("reports whether an account exists without locking or changing it", async () => {
  const query = vi.fn(async (_sql: string, values?: unknown[]) =>
    ({ rows: values?.[0] === input.email ? [{ id: "owner" }] : [] }));
  await expect(accountExists({ query }, "dev", input.email)).resolves.toBe(true);
  await expect(accountExists({ query }, "dev", "typo@example.com")).resolves.toBe(false);
  expect(query.mock.calls[0]).toEqual([expect.stringMatching(/^SELECT "id" FROM "dev"\."User" WHERE "email" = \$1$/), [input.email]]);
});
