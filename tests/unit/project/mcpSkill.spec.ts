import fs from "node:fs";
import path from "node:path";
import { parseWikiPage } from "@/lib/wiki/parse";

const SKILL_DIR = path.join(process.cwd(), "skills", "jobsync-mcp");
const REFERENCES_DIR = path.join(SKILL_DIR, "references");
const RAW_BASE =
  "https://raw.githubusercontent.com/Gsync/jobsync/main/skills/jobsync-mcp/";

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

const readSkill = () =>
  parseWikiPage(fs.readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8"));

describe("jobsync-mcp skill", () => {
  it("has name and description", () => {
    const { frontmatter } = readSkill();
    expect(frontmatter.name).toBe("jobsync-mcp");
    expect(typeof frontmatter.description).toBe("string");
    const description = frontmatter.description as string;
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  // An agent that fetched SKILL.md by URL can't resolve relative links
  it("states the raw base URL", () => {
    expect(readSkill().body).toContain(RAW_BASE);
  });

  it("links every reference and nothing missing", () => {
    const linked = new Set(
      [...readSkill().body.matchAll(/references\/([\w-]+\.md)/g)].map(
        (m) => m[1],
      ),
    );
    const onDisk = new Set(fs.readdirSync(REFERENCES_DIR));
    expect([...linked].sort()).toEqual([...onDisk].sort());
  });

  // Commands that print a token into the agent's transcript
  it.each([
    ["claude mcp get", "prints a server's headers, which may hold a token"],
    ["echo $JOBSYNC_TOKEN", "prints the token"],
    ["cat ~/.codex/.env", "prints the env file"],
    ["cat ~/.hermes/.env", "prints the env file"],
  ])("never runs `%s` (%s)", (command) => {
    for (const file of listFiles(SKILL_DIR)) {
      expect(fs.readFileSync(file, "utf8"), file).not.toContain(command);
    }
  });

  // Codex's app-server daemon reads env vars only when it starts
  it("keeps the Codex token out of environment variables", () => {
    const text = fs.readFileSync(path.join(REFERENCES_DIR, "codex.md"), "utf8");
    expect(text).not.toContain("--bearer-token-env-var");
  });

  it.each([
    ["SKILL.md", "grep -q '^JOBSYNC_TOKEN='", "checks an env file without printing it"],
    ["SKILL.md", "names end in `add_job`", "Claude Code prefixes tool names"],
    ["SKILL.md", "except the one config block", "Quick hands over a filled-in block"],
    ["SKILL.md", "list one JobSync job", "a restart ends the setup conversation"],
    ["references/hermes.md", "deletes the `MCP_JOBSYNC_API_KEY=` line", "hermes mcp add reuses a stale key"],
    ["references/hermes.md", "`/reload-mcp`, or", "/reload mcp is plain /reload on older Hermes"],
    ["references/claude-code.md", "Missing environment variables: JOBSYNC_TOKEN", "an unset variable reads as Invalid token"],
    ["references/codex.md", 'http_headers = { "Authorization" = "Bearer <token>" }', "the app-server daemon keeps a stale env"],
    ["references/codex.md", "codex app-server daemon restart", "older env-var setups need the daemon restarted"],
    ["SKILL.md", "your sandbox blocks network access", "a sandboxed curl isn't proof JobSync is down"],
    ["references/codex.md", "sandbox blocks network access", "Codex's default sandbox has no network"],
    ["SKILL.md", "only if that test fails", "restart first; JobSync down is the last guess"],
    ["references/codex.md", "Don't tell the user to start JobSync", "the server is usually up"],
  ])("%s says %j (%s)", (file, phrase) => {
    const text = fs.readFileSync(path.join(SKILL_DIR, file), "utf8");
    expect(text).toContain(phrase);
  });

  it("contains no literal token", () => {
    for (const file of listFiles(SKILL_DIR)) {
      expect(fs.readFileSync(file, "utf8"), file).not.toMatch(
        /jsync_[A-Za-z0-9_-]{8,}/,
      );
    }
  });
});
