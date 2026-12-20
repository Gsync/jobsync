import { issueSetupSecret } from "../../../scripts/accounts/setup";

function settings(initial: { complete: boolean; hasUsers: boolean; exists: boolean }) {
  let { complete, exists } = initial;
  let stored: unknown[] = [];
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql.includes('INSERT INTO "test"."InstanceSettings"')) {
      expect(sql).toMatch(/CASE WHEN EXISTS\s*\(SELECT 1 FROM "test"."User"\) THEN/i);
      expect(sql).toContain('ON CONFLICT ("id") DO NOTHING');
      if (!exists) complete = initial.hasUsers;
      exists = true;
    }
    if (sql.includes('UPDATE "test"."InstanceSettings"')) {
      expect(sql).toMatch(/WHERE "id" = 1 AND "setupCompletedAt" IS NULL/);
      if (complete) return { rows: [] };
      stored = values ?? [];
      return { rows: [{ id: 1 }] };
    }
    return { rows: [] };
  });
  return { query, stored: () => stored };
}

const expiresAt = new Date("2026-12-20T00:00:00Z");

beforeEach(() => {
  vi.stubEnv("REQUIRE_SETUP_SECRET", "true");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("does not issue a misleading secret when setup is unprotected", async () => {
  vi.stubEnv("REQUIRE_SETUP_SECRET", undefined);
  const db = settings({ complete: false, hasUsers: false, exists: true });
  await expect(issueSetupSecret(db, "test", { secretHash: "unused", expiresAt }))
    .rejects.toThrow("REQUIRE_SETUP_SECRET=true");
  expect(db.query).not.toHaveBeenCalled();
});

it("issues and replaces the pending secret and expiry without changing registration", async () => {
  const db = settings({ complete: false, hasUsers: false, exists: false });
  for (const secretHash of ["first", "replacement"]) {
    await expect(issueSetupSecret(db, "test", { secretHash, expiresAt })).resolves.toBe("issued");
    expect(db.stored()).toEqual([secretHash, expiresAt]);
  }
  expect(db.query.mock.calls[0]).toEqual(["BEGIN"]);
  expect(db.query.mock.calls.at(-1)).toEqual(["COMMIT"]);
  expect(db.query.mock.calls.flat().join(" ")).not.toContain("registrationEnabled");
});

it.each([
  { complete: true, hasUsers: false, exists: true },
  { complete: false, hasUsers: true, exists: false },
])("refuses completed setup, including when reconstructing the marker: %o", async initial => {
  const db = settings(initial);
  await expect(issueSetupSecret(db, "test", { secretHash: "unused", expiresAt })).resolves.toBe("already-complete");
  expect(db.stored()).toEqual([]);
  expect(db.query.mock.calls.at(-1)).toEqual(["COMMIT"]);
});
