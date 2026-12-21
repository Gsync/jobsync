import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { MigrationFile } from "./plan";

export function readMigrations(dir: string): MigrationFile[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(dir, entry.name, "migration.sql"))
    .filter((file) => existsSync(file))
    .map((file) => ({ name: path.basename(path.dirname(file)), sql: readFileSync(file, "utf8") }));
}
