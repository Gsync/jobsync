import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";

export type Fixture = {
  name: string;
  provider: "deepseek" | "qwen";
  body: string;
};

export function loadFixtures(kind: "review" | "match"): Fixture[] {
  const dir = path.join(__dirname, "fixtures", kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({
      name: `${kind}/${f}`,
      provider: f.split("-")[0] as Fixture["provider"],
      body: readFileSync(path.join(dir, f), "utf8"),
    }));
}
