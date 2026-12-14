import { spawnSync } from "node:child_process";

// Runs every suite with the same flags (e.g. --openai-compatible). Unlike
// "&&", one failing suite doesn't skip the rest; exit is non-zero if any failed.
const SUITES = [
  "eval:resume-review",
  "eval:job-match",
  "eval:automation-match",
  "eval:api-match",
  "eval:cover-letter",
  "eval:resume-import",
  "eval:mcp-tools",
  "eval:agent-chat",
];
const args = process.argv.slice(2);

type SuiteResult = { suite: string; ok: boolean; ms: number };

function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function runSuite(suite: string, index: number): SuiteResult {
  const remaining = SUITES.length - index - 1;
  console.log(
    `\n=== [${index + 1}/${SUITES.length}] ${suite} (${remaining} remaining after this) ===`
  );
  const start = Date.now();
  const status = spawnSync("npm", ["run", suite, "--", ...args], {
    stdio: "inherit",
  }).status;
  const ms = Date.now() - start;
  console.log(`=== ${suite} finished in ${formatDuration(ms)} ===`);
  return { suite, ok: status === 0, ms };
}

const startedAt = Date.now();
const results = SUITES.map(runSuite);
const failed = results.filter((result) => !result.ok);

console.log(
  `\n=== Done in ${formatDuration(Date.now() - startedAt)}: ${results.length - failed.length}/${results.length} suites passed ===`
);
for (const { suite, ok, ms } of results) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${suite}  ${formatDuration(ms)}`);
}
process.exit(failed.length > 0 ? 1 : 0);
