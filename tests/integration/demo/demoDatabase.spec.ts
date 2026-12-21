// @vitest-environment node
import { randomUUID } from "crypto";
import path from "path";
import { DEMO_DB, DEMO_USER } from "../../../scripts/demo/constants";
import { checkServe, readDbState } from "../../../scripts/demo/contents";
import {
  assertOwnerNeedsPassword,
  assertReaderCannotWrite,
  createReaderRole,
  wipeDatabase,
  withClient,
} from "../../../scripts/demo/database";
import { prepareDatabase, type SetupSteps } from "../../../scripts/demo/setup";
import { readMigrations } from "../../../scripts/migrate/files";
import { migrateDeploy } from "../../../scripts/migrate/run";

vi.hoisted(() => {
  process.env.TZ = "America/Edmonton";
});

const READER_PASSWORD = "r@der:p/w%#";
const DENIED = { code: "42501" };
const MIGRATIONS = readMigrations(path.resolve(__dirname, "../../../prisma/migrations"));
const SHIPPED = MIGRATIONS.map((migration) => migration.name);

// This spec wipes the database and changes roles for the whole server, so it
// runs only against the throwaway container described in tests/README.md
function throwawayUrl(): string | null {
  const raw = process.env.DEMO_TEST_DATABASE_URL;
  if (!raw) return null;
  const url = new URL(raw);
  const isThrowaway =
    url.hostname === "127.0.0.1" && url.port === "5433" && url.pathname === `/${DEMO_DB.name}`;
  // `?host=` would redirect the connection
  if (!isThrowaway || /[?#]/.test(raw)) {
    throw new Error("DEMO_TEST_DATABASE_URL must be 127.0.0.1:5433/jobsync_demo with no query string.");
  }
  return raw;
}

function asReader(ownerUrl: string): string {
  const url = new URL(ownerUrl);
  url.username = DEMO_DB.readerRole;
  url.password = encodeURIComponent(READER_PASSWORD);
  return url.toString();
}

const ownerUrl = throwawayUrl();

describe.skipIf(!ownerUrl)("demo database", () => {
  const owner = ownerUrl as string;
  const reader = owner && asReader(owner);

  const steps: SetupSteps = {
    readState: () => withClient(owner, readDbState),
    wipe: () => withClient(owner, wipeDatabase),
    migrate: () =>
      withClient(owner, async (client) => {
        const code = await migrateDeploy({ url: owner, client, migrations: MIGRATIONS, uuid: randomUUID, log: () => {} });
        expect(code).toBe(0);
      }),
    // Imported late: the app's client reads DATABASE_URL when it loads
    seed: async () => (await import("@/lib/demo/setup")).runDemoSetup(),
    createReader: () => withClient(owner, (client) => createReaderRole(client, READER_PASSWORD)),
  };

  const rowCounts = () =>
    withClient(owner, async (client) => {
      const { tables } = await readDbState(client);
      const counts: Record<string, number> = {};
      for (const name of tables) {
        const [schema, table] = name.split(".");
        const { rows } = await client.query(`SELECT count(*)::int AS n FROM "${schema}"."${table}"`);
        counts[name] = rows[0].n;
      }
      return counts;
    });

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", owner);
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("DEMO_PHASE", "setup");
    await prepareDatabase(steps, SHIPPED);
  }, 120_000);

  afterAll(async () => {
    await (await import("@/lib/db")).default.$disconnect();
    vi.unstubAllEnvs();
  });

  it("lets the reader read, and refuses every kind of write", async () => {
    await withClient(reader, async (client) => {
      const { rows } = await client.query('SELECT count(*)::int AS n FROM "Job"');
      expect(rows[0].n).toBe(260);

      // The role's read-only default is only a setting; the grants must hold
      await client.query("SET default_transaction_read_only = off");
      await expect(client.query(`INSERT INTO "JobStatus" (id, label, value) VALUES ('x', 'x', 'x')`)).rejects.toMatchObject(DENIED);
      await expect(client.query("CREATE TEMP TABLE x (id int)")).rejects.toMatchObject(DENIED);
      await expect(client.query("CREATE TABLE x (id int)")).rejects.toMatchObject(DENIED);
    });
  });

  it("tells a read-only role from one that can write", async () => {
    await withClient(reader, assertReaderCannotWrite);
    await expect(withClient(owner, assertReaderCannotWrite)).rejects.toThrow("read-only role");
  });

  it("refuses a passwordless owner login", async () => {
    await assertOwnerNeedsPassword({ host: "127.0.0.1", port: 5433 });
  });

  it.each([
    [
      "a second user",
      `INSERT INTO "User" (id, name, email, password) VALUES ('other', 'Other', 'other@example.com', 'x')`,
      `DELETE FROM "User" WHERE id = 'other'`,
    ],
    [
      "an unknown migration",
      `INSERT INTO "_prisma_migrations" (id, checksum, migration_name, rolled_back_at) VALUES ('other', 'x', '29990101000000_other', now())`,
      `DELETE FROM "_prisma_migrations" WHERE id = 'other'`,
    ],
    ["a table outside public", "CREATE SCHEMA other; CREATE TABLE other.kept (id int)", "DROP SCHEMA other CASCADE"],
  ])("blocks the wipe for %s and keeps every row", async (_name, add, remove) => {
    await withClient(owner, (client) => client.query(add));
    const before = await rowCounts();
    try {
      await expect(prepareDatabase(steps, SHIPPED)).rejects.toThrow("Nothing was changed");
      expect(await rowCounts()).toEqual(before);
      expect(before["public.Job"]).toBe(260);
    } finally {
      await withClient(owner, (client) => client.query(remove));
    }
  });

  it.each(["wipe", "migrate", "seed", "createReader"] as const)(
    "recovers when setup stops after the %s step",
    async (step) => {
      const interrupted = {
        ...steps,
        [step]: async () => {
          await steps[step]();
          throw new Error("stopped here");
        },
      };
      await expect(prepareDatabase(interrupted, SHIPPED)).rejects.toThrow("stopped here");

      await prepareDatabase(steps, SHIPPED);

      expect(checkServe(await withClient(reader, readDbState), SHIPPED)).toEqual({ ok: true });
      const counts = await rowCounts();
      expect(counts["public.Job"]).toBe(260);
      expect(counts["public.AiCall"]).toBeGreaterThan(50);
      expect(counts["public.Notification"]).toBeGreaterThan(5);
    },
    120_000,
  );

  it("refuses a write inside an interactive transaction", async () => {
    const { createPrismaClient } = await import("@/lib/db");
    const { DemoReadOnlyError, withDemoReadOnly } = await import("@/lib/demo/readOnly");
    const client = withDemoReadOnly(createPrismaClient(reader));
    try {
      await expect(
        client.$transaction(async (tx) => {
          await tx.user.findUniqueOrThrow({ where: { email: DEMO_USER.email } });
          await tx.user.update({ where: { email: DEMO_USER.email }, data: { name: "Changed" } });
        }),
      ).rejects.toBeInstanceOf(DemoReadOnlyError);
    } finally {
      await client.$disconnect();
    }
  });
});
