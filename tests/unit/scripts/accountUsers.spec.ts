import { CONTACT_ROLES, JOB_SOURCES, JOB_STAGES, JOB_STATUSES } from "../../../scripts/accounts/defaults";
import { createUser, formatUserList, listUsers, makeAdmin } from "../../../scripts/accounts/users";

const input = { email: "a@example.com", name: "Al", passwordHash: "hash" };
const schema = 'test"schema';

function database(options: { duplicate?: boolean; seedFailure?: boolean } = {}) {
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql.includes('"JobStageType"') && options.seedFailure) throw new Error("seed failed");
    if (sql.includes('"User"') && !options.duplicate) return { rows: [{ id: "u1" }] };
    return { rows: [] };
  });
  return { query };
}

it("creates an ordinary account and seeds every default before commit", async () => {
  const db = database();
  await expect(createUser(db, schema, input)).resolves.toEqual({ ok: true, id: "u1" });
  const calls = db.query.mock.calls;
  const sql = calls.map(([query]) => query).join("\n");
  expect(calls[0]).toEqual(["BEGIN"]);
  expect(calls.at(-1)).toEqual(["COMMIT"]);
  expect(sql).toContain('"test""schema"."User"');
  expect(sql).toContain('ON CONFLICT ("email") DO NOTHING');
  expect(sql).not.toMatch(/isAdmin|InstanceSettings/);
  for (const [table, defaults] of [["JobSource", JOB_SOURCES], ["ContactRole", CONTACT_ROLES],
    ["JobStatus", JOB_STATUSES], ["JobStageType", JOB_STAGES]] as const) {
    const inserts = calls.filter(([sql]) => sql.includes(`INSERT INTO "test""schema"."${table}"`));
    const values = inserts.flatMap(([, params]) => params ?? []);
    expect(values).toEqual(expect.arrayContaining(defaults.map(row => row.value)));
    if (table !== "JobStatus") expect(values).toContain("u1");
  }
});

it("rolls back a duplicate without seeding", async () => {
  const db = database({ duplicate: true });
  await expect(createUser(db, schema, input)).resolves.toEqual({ ok: false, reason: "duplicate" });
  expect(db.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", expect.stringContaining('"User"'), "ROLLBACK"]);
});

it("rolls back when seeding fails", async () => {
  const db = database({ seedFailure: true });
  await expect(createUser(db, schema, input)).rejects.toThrow("seed failed");
  expect(db.query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
});

it("promotes only the account for the supplied email", async () => {
  const db = database();
  await expect(makeAdmin(db, schema, input.email)).resolves.toBe(true);
  expect(db.query).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/UPDATE .*"User"\s+SET "isAdmin" = TRUE\s+WHERE "email" = \$1/i), [input.email],
  );
  await expect(makeAdmin(database({ duplicate: true }), schema, input.email)).resolves.toBe(false);
});

it("lists email, name, creation date and admin flag in stable order", async () => {
  const row = { ...input, createdAt: new Date("2026-01-01"), isAdmin: true };
  const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) };
  const rows = await listUsers(db, schema);
  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ORDER BY "createdAt", "id"'));
  const formatted = formatUserList(rows);
  for (const value of [input.email, input.name, "2026-01-01", "true"]) expect(formatted).toContain(value);
});
