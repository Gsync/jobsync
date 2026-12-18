import {
  claimSecret,
  generatedMessage,
  resolveAuthSecret,
  retireSecret,
  type SecretStore,
} from "../../../scripts/auth/secret";

const B = "postgres://jobsync:jobsync@db:5432/jobsync";
const PLAIN = "AUTH_SECRET was not set — generated one and stored it in the database.";

function makeStore(overrides: Partial<SecretStore> = {}) {
  return {
    claim: vi.fn(async (candidate: string) => candidate),
    retire: vi.fn(async () => false),
    ...overrides,
  };
}

describe("resolveAuthSecret", () => {
  const generate = vi.fn(() => "gen-1");

  it("uses an operator-set AUTH_SECRET byte-for-byte and deletes the generated one", async () => {
    const store = makeStore({ claim: vi.fn(), retire: vi.fn(async () => true) });
    const result = await resolveAuthSecret({ AUTH_SECRET: "op secret " }, store, generate);
    expect(result).toEqual({ secret: "op secret ", source: "env", retired: true });
    expect(store.retire).toHaveBeenCalledTimes(1);
    expect(store.claim).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it("reports nothing deleted when no secret was stored", async () => {
    const store = makeStore({ claim: vi.fn() });
    const result = await resolveAuthSecret({ AUTH_SECRET: "op secret " }, store, generate);
    expect(result.retired).toBe(false);
  });

  it("removes trailing newlines from an operator-set AUTH_SECRET, as the shell would", async () => {
    const result = await resolveAuthSecret({ AUTH_SECRET: "op secret \n\n" }, makeStore(), generate);
    expect(result).toMatchObject({ secret: "op secret ", source: "env" });
  });

  it.each([undefined, "", "   ", "\n", "your-auth-secret", "your-auth-secret\n"])(
    "stores a generated secret when AUTH_SECRET is %j",
    async (value) => {
      const store = makeStore();
      const result = await resolveAuthSecret({ AUTH_SECRET: value }, store, generate);
      expect(result).toEqual({ secret: "gen-1", source: "generated", retired: false });
      expect(store.claim).toHaveBeenCalledTimes(1);
      expect(store.claim).toHaveBeenCalledWith("gen-1");
      expect(store.retire).not.toHaveBeenCalled();
    },
  );

  it("keeps the secret already stored", async () => {
    const store = makeStore({ claim: vi.fn(async () => "kept") });
    const result = await resolveAuthSecret({}, store, generate);
    expect(result).toEqual({ secret: "kept", source: "stored", retired: false });
  });

  it.each(["", "  "])("fails startup when the stored secret is %j", async (value) => {
    const store = makeStore({ claim: vi.fn(async () => value) });
    await expect(resolveAuthSecret({}, store, generate)).rejects.toThrow(/AppSecret.*auth_secret.*empty/);
  });

  it("fails startup when the database cannot be reached", async () => {
    const store = makeStore({ claim: vi.fn(async () => { throw new Error("ECONNREFUSED"); }) });
    await expect(resolveAuthSecret({}, store, generate)).rejects.toThrow("ECONNREFUSED");
  });

  it("fails startup when deleting the stored secret fails", async () => {
    const store = makeStore({ retire: vi.fn(async () => { throw new Error("ECONNREFUSED"); }) });
    await expect(resolveAuthSecret({ AUTH_SECRET: "op" }, store, generate)).rejects.toThrow("ECONNREFUSED");
  });

  it("never brings back a secret that AUTH_SECRET replaced", async () => {
    let row: string | undefined;
    const store: SecretStore = {
      claim: async (candidate) => (row ??= candidate),
      retire: async () => {
        const had = row !== undefined;
        row = undefined;
        return had;
      },
    };
    const gen = vi.fn().mockReturnValueOnce("A").mockReturnValueOnce("C");
    expect(await resolveAuthSecret({}, store, gen)).toMatchObject({ secret: "A", source: "generated" });
    expect(await resolveAuthSecret({ AUTH_SECRET: "B" }, store, gen)).toMatchObject({ secret: "B", source: "env", retired: true });
    expect(await resolveAuthSecret({}, store, gen)).toMatchObject({ secret: "C", source: "generated" });
  });
});

describe("claimSecret", () => {
  function fakeClient(selectRows: unknown[] = [{ value: "kept" }]) {
    return {
      query: vi.fn(async (text: string, _values?: unknown[]) =>
        text.startsWith("SELECT") ? { rows: selectRows } : { rows: [] },
      ),
    };
  }

  it("inserts the candidate unless a row exists, then returns the stored value", async () => {
    const client = fakeClient();
    await expect(claimSecret(client, "public", "auth_secret", "cand")).resolves.toBe("kept");
    const [[insert, insertValues], [select, selectValues]] = client.query.mock.calls;
    expect(insert).toContain('INSERT INTO "public"."AppSecret"');
    expect(insert).toContain('ON CONFLICT ("name") DO NOTHING');
    expect(insertValues).toEqual(["auth_secret", "cand"]);
    expect(select).toContain('SELECT "value" FROM "public"."AppSecret" WHERE "name" = $1');
    expect(selectValues).toEqual(["auth_secret"]);
  });

  it("uses the schema migrations use", async () => {
    const client = fakeClient();
    await claimSecret(client, "jobsync", "auth_secret", "cand");
    for (const [text] of client.query.mock.calls) expect(text).toContain('"jobsync"."AppSecret"');
  });

  it("fails when the row is missing after the insert", async () => {
    await expect(claimSecret(fakeClient([]), "public", "auth_secret", "cand")).rejects.toThrow();
  });
});

describe("retireSecret", () => {
  const fakeClient = (rows: unknown[]) => ({
    query: vi.fn(async (_text: string, _values?: unknown[]) => ({ rows })),
  });

  it("deletes the stored row and reports it", async () => {
    const client = fakeClient([{ name: "auth_secret" }]);
    await expect(retireSecret(client, "public", "auth_secret")).resolves.toBe(true);
    expect(client.query).toHaveBeenCalledTimes(1);
    const [text, values] = client.query.mock.calls[0];
    expect(text).toContain('DELETE FROM "public"."AppSecret" WHERE "name" = $1 RETURNING "name"');
    expect(values).toEqual(["auth_secret"]);
  });

  it("reports false when nothing was stored", async () => {
    await expect(retireSecret(fakeClient([]), "public", "auth_secret")).resolves.toBe(false);
  });

  it("uses the schema migrations use", async () => {
    const client = fakeClient([]);
    await retireSecret(client, "jobsync", "auth_secret");
    expect(client.query.mock.calls[0][0]).toContain('"jobsync"."AppSecret"');
  });
});

describe("generatedMessage", () => {
  it("reports the bundled database plainly", () => {
    expect(generatedMessage({ DATABASE_URL: B, BUNDLED_DATABASE_URL: B })).toBe(PLAIN);
  });

  it("advises setting AUTH_SECRET with an external database", () => {
    const env = { DATABASE_URL: "postgres://me@db.example:5432/jobsync", BUNDLED_DATABASE_URL: B };
    expect(generatedMessage(env)).toBe(
      `${PLAIN} With your own database, set AUTH_SECRET in .env so database snapshots and statement logs don't carry it.`,
    );
  });

  it("stays plain when the bundled address is unknown", () => {
    expect(generatedMessage({ DATABASE_URL: B })).toBe(PLAIN);
  });
});
