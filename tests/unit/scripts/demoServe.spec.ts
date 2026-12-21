import { buildAppEnv, msUntilRestart } from "../../../scripts/demo/serve";

const MINUTE = 60_000;

describe("msUntilRestart", () => {
  it.each([
    ["23:59", new Date(2026, 11, 20, 23, 59), 6 * MINUTE],
    ["00:01", new Date(2026, 11, 21, 0, 1), 4 * MINUTE],
    ["00:05", new Date(2026, 11, 21, 0, 5), 24 * 60 * MINUTE],
  ])("counts from %s to the next 00:05", (_time, now, expected) => {
    expect(msUntilRestart(now)).toBe(expected);
  });
});

describe("buildAppEnv", () => {
  const containerEnv = {
    PATH: "/usr/bin",
    TZ: "America/Edmonton",
    HOSTNAME: "3f2a9c",
    PORT: "3737",
    AUTH_SECRET: "auth-secret",
    ENCRYPTION_KEY: "encryption-key",
    DATABASE_URL: "postgres://elsewhere/real",
    DEMO_DB_OWNER_PASSWORD: "owner-password",
    DEMO_DB_READER_PASSWORD: "reader-password",
    DEMO_ORIGIN_SECRET: "origin-secret",
    DEMO_ORIGIN_HEADER: "x-origin-header",
    DEMO_DEPLOY_ID: "deploy-id",
    DEEPSEEK_API_KEY: "deepseek-key",
  };
  const appEnv = buildAppEnv(containerEnv, {
    userId: "user-1",
    databaseUrl: "postgres://reader@127.0.0.1/jobsync_demo",
    port: 3738,
  });

  it("starts the app read-only and reachable only through the gate", () => {
    expect(appEnv).toEqual({
      PATH: "/usr/bin",
      TZ: "America/Edmonton",
      AUTH_SECRET: "auth-secret",
      ENCRYPTION_KEY: "encryption-key",
      HOSTNAME: "127.0.0.1",
      PORT: "3738",
      DATABASE_URL: "postgres://reader@127.0.0.1/jobsync_demo",
      DEMO_MODE: "1",
      DEMO_PHASE: "serve",
      DEMO_USER_ID: "user-1",
      DISABLE_REGISTRATION: "true",
      MCP_ENABLED: "false",
      AUTH_TRUST_HOST: "true",
    });
  });

  it.each(["owner-password", "origin-secret", "x-origin-header", "deploy-id", "deepseek-key"])(
    "never passes on %s",
    (value) => {
      expect(JSON.stringify(appEnv)).not.toContain(value);
    },
  );
});
