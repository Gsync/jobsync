import { MATCH_SECTIONS } from "@/components/agent/sections/matchSections";
import { REVIEW_SECTIONS } from "@/components/agent/sections/reviewSections";
import { normalizeHeading } from "@/lib/agent/sections/heading";
import { JOB_MATCH_SYSTEM_PROMPT } from "@/lib/ai/prompts/job-match/system";
import { RESUME_REVIEW_OUTPUT_FORMAT } from "@/lib/ai/prompts/resume-review/system";

function headingsIn(prompt: string) {
  return Array.from(prompt.matchAll(/^## (.+)$/gm), ([, heading]) => heading);
}

describe.each([
  {
    tool: "resume review",
    headings: headingsIn(RESUME_REVIEW_OUTPUT_FORMAT),
    count: 8,
    map: REVIEW_SECTIONS,
  },
  {
    tool: "job match",
    headings: headingsIn(JOB_MATCH_SYSTEM_PROMPT.split("## OUTPUT FORMAT (FOLLOW EXACTLY)")[1] ?? ""),
    count: 7,
    map: MATCH_SECTIONS,
  },
])("$tool section map", ({ headings, count, map }) => {
  it("reads every expected output heading", () => {
    expect(headings).toHaveLength(count);
  });

  it.each(headings)("maps %s", (heading) => {
    expect(map.some((entry) =>
      entry.headings.some((name) => normalizeHeading(name) === normalizeHeading(heading)),
    )).toBe(true);
  });
});
