import { Client } from "pg";
import { DEMO_USER, demoDatabaseUrl } from "../../../scripts/demo/constants";
import { checkServe, checkWipe, type DbState } from "../../../scripts/demo/contents";

const SHIPPED = ["00000000000000_init", "20261201000000_next"];
const HISTORY = "public._prisma_migrations";
const APP_TABLES = [HISTORY, "public.User", "public.Job"];

const state = (overrides: Partial<DbState> = {}): DbState => ({
  tables: APP_TABLES,
  migrations: SHIPPED,
  userEmails: [DEMO_USER.email],
  ...overrides,
});

describe("checkWipe", () => {
  it.each<[string, DbState]>([
    ["no tables", { tables: [], migrations: null, userEmails: null }],
    ["only an empty migration history", { tables: [HISTORY], migrations: [], userEmails: null }],
    ["shipped migrations with no User table", state({ tables: [HISTORY, "public.Job"], userEmails: null })],
    ["some shipped migrations", state({ migrations: SHIPPED.slice(0, 1) })],
    ["no users", state({ userEmails: [] })],
    ["only the demo user", state()],
  ])("allows %s", (_name, current) => {
    expect(checkWipe(current, SHIPPED)).toEqual({ ok: true });
  });

  it.each<[string, DbState, string]>([
    ["tables without a history", state({ migrations: null }), "history"],
    ["an empty history beside other tables", state({ migrations: [], userEmails: null }), "history"],
    // Rolled-back rows are read too, so they arrive here as plain names
    ["an unknown migration", state({ migrations: [...SHIPPED, "29990101000000_other"] }), "29990101000000_other"],
    ["another user alone", state({ userEmails: ["owner@real.test"] }), "account"],
    ["another user beside the demo user", state({ userEmails: [DEMO_USER.email, "owner@real.test"] }), "account"],
    ["a table outside public", state({ tables: [...APP_TABLES, "other.Job"] }), "other.Job"],
    ["only a table outside public", { tables: ["other.Job"], migrations: null, userEmails: null }, "other.Job"],
  ])("refuses %s", (_name, current, reason) => {
    expect(checkWipe(current, SHIPPED)).toEqual({ ok: false, reason: expect.stringContaining(reason) });
  });

  it("does not print another account's email", () => {
    expect(JSON.stringify(checkWipe(state({ userEmails: ["owner@real.test"] }), SHIPPED))).not.toContain("owner@");
  });
});

describe("checkServe", () => {
  it("allows every shipped migration and only the demo user", () => {
    expect(checkServe(state(), SHIPPED)).toEqual({ ok: true });
  });

  it.each<[string, DbState]>([
    ["no tables", { tables: [], migrations: null, userEmails: null }],
    ["a missing migration", state({ migrations: SHIPPED.slice(0, 1) })],
    ["an unknown migration", state({ migrations: [...SHIPPED, "29990101000000_other"] })],
    ["no User table", state({ userEmails: null })],
    ["no users", state({ userEmails: [] })],
    ["another user alone", state({ userEmails: ["owner@real.test"] })],
    ["another user beside the demo user", state({ userEmails: [DEMO_USER.email, "owner@real.test"] })],
    ["a table outside public", state({ tables: [...APP_TABLES, "other.Job"] })],
  ])("refuses %s", (_name, current) => {
    expect(checkServe(current, SHIPPED)).toEqual({ ok: false, reason: expect.any(String) });
  });
});

describe("demoDatabaseUrl", () => {
  it("keeps the address fixed whatever the password holds", () => {
    expect(new Client(demoDatabaseUrl("reader", "p@s:s/w%#"))).toMatchObject({
      user: "jobsync_demo_reader",
      password: "p@s:s/w%#",
      host: "127.0.0.1",
      port: 5432,
      database: "jobsync_demo",
    });
  });
});
