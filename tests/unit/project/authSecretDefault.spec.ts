import fs from "node:fs";
import path from "node:path";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

function listSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return full === path.join(process.cwd(), "src", "generated") ? [] : listSourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("AUTH_SECRET default", () => {
  it("passes AUTH_SECRET from compose with an empty default", () => {
    const compose = read("docker-compose.yml");
    expect(compose).toContain("- AUTH_SECRET=${AUTH_SECRET:-}\n");
    expect(compose).not.toContain("your-auth-secret");
  });

  it("resolves AUTH_SECRET after migrations and before the app starts", () => {
    const entrypoint = read("docker-entrypoint.sh");
    const resolve = entrypoint.indexOf('RESOLVED_AUTH_SECRET="$(node scripts/dist/resolve-auth-secret.js)"');
    expect(resolve).toBeGreaterThan(-1);
    expect(entrypoint).toContain('export AUTH_SECRET="$RESOLVED_AUTH_SECRET"');
    expect(resolve).toBeGreaterThan(entrypoint.indexOf("node scripts/dist/migrate-deploy.js"));
    // The normal start; the demo branch above it has its own exec su
    expect(resolve).toBeLessThan(entrypoint.indexOf('exec su -s /bin/sh nextjs -c "HOSTNAME='));
    expect(entrypoint).not.toContain('if [ -z "$AUTH_SECRET" ]');
  });

  it("compiles the boot script into the image", () => {
    // Without it the node call fails and the container never starts
    expect(JSON.parse(read("scripts/tsconfig.json")).files).toContain("resolve-auth-secret.ts");
  });

  it("leaves the secret out of both database dumps, in any schema", () => {
    const backup = read("backup-db.sh");
    expect(backup).toContain(`EXCLUDE_SECRETS='--exclude-table-data=*."AppSecret"'`);
    const lines = backup.split("\n");
    const external = lines.find((line) => line.includes("sh -c 'pg_dump"));
    const bundled = lines.find((line) => line.includes("pg_dump -U jobsync"));
    expect(external).toContain("EXCLUDE_SECRETS");
    expect(bundled).toContain("EXCLUDE_SECRETS");
  });

  it("deletes a restored secret inside the load transaction", () => {
    const restore = read("restore-db.sh");
    expect(restore).toContain(
      `CLEAR_SECRETS='DO $$ BEGIN IF to_regclass('\\''public."AppSecret"'\\'') IS NOT NULL THEN DELETE FROM public."AppSecret"; END IF; END $$;'`,
    );
    // && keeps a gunzip failure as the group's status, so pipefail still sees it
    expect(restore).toContain(`{ gunzip -c "$FILE" && printf '%s\\n' "$CLEAR_SECRETS"; } | run_psql -q -1`);
  });

  it("keeps AppSecret out of app code", () => {
    const offenders = listSourceFiles(path.join(process.cwd(), "src")).filter((file) =>
      /appSecret|AppSecret/.test(fs.readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
