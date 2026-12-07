import { readFileSync } from "fs";
import path from "path";
import { chipsFit, parseGroups } from "@/lib/agent/sections/groups";
import {
  MATCH_KEYWORD_LABELS,
  MATCH_REQUIREMENT_LABELS,
  MATCH_SKILL_LABELS,
  REVIEW_ACHIEVEMENT_LABELS,
  REVIEW_KEYWORD_LABELS,
} from "@/lib/agent/sections/labels";
import type { GroupItem, SectionBlock } from "@/models/agentSections.model";
import { bodyOf } from "./bodyOf";

const root = path.join(__dirname, "../../../../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

type Group = Extract<SectionBlock, { type: "group" }>;
const groups = (blocks: SectionBlock[] | null): Group[] =>
  (blocks ?? []).filter((b): b is Group => b.type === "group");
const texts = (g: Group) => g.items.map((i) => i.text);

describe("parseGroups", () => {
  it("bold labels with comma lists", () => {
    const out = groups(
      parseGroups(
        bodyOf("**Present:** React, TypeScript\n**Missing:** Playwright\n**Overused:** synergy"),
        REVIEW_KEYWORD_LABELS,
      ),
    );
    expect(out.map((g) => g.tone)).toEqual(["good", "missing", "partial"]);
    expect(texts(out[0])).toEqual(["React", "TypeScript"]);
  });

  it("label then bullets, blank line between groups", () => {
    const out = groups(
      parseGroups(bodyOf("**Met**\n- A\n\n**Missing**\n- C"), MATCH_REQUIREMENT_LABELS),
    );
    expect(out.map((g) => [g.label, texts(g)])).toEqual([
      ["Met", ["A"]],
      ["Missing", ["C"]],
    ]);
  });

  it("glued labels fall back for the section", () => {
    const md = "**Met**\n- A\n- B\n**Missing**\n- C";
    expect(parseGroups(bodyOf(md), MATCH_REQUIREMENT_LABELS)).toBeNull();
  });

  it("a label line after a prose line in one paragraph falls back", () => {
    const md = "Mostly fine.\n**Missing:** X";
    expect(parseGroups(bodyOf(md), MATCH_REQUIREMENT_LABELS)).toBeNull();
  });

  it("inline labels in one paragraph keep quotes", () => {
    const review = read("evals/agent-chat/fixtures/prior-review.md");
    const section = review.split("## Achievements")[1].split("## ATS")[0].trim();
    const out = groups(parseGroups(bodyOf(section), REVIEW_ACHIEVEMENT_LABELS));
    expect(out.map((g) => g.tone)).toEqual(["good", "partial"]);
    expect(texts(out[0])).toEqual(['"cut p99 latency from 840ms to 190ms"']);
    expect(texts(out[1])).toEqual([
      '"improved deployment process"',
      '"helped the team adopt tracing"',
    ]);
  });

  it("quotes inside prose keep the full text", () => {
    const md = '**Missing:** Experience with "Kubernetes" is preferred';
    const out = groups(parseGroups(bodyOf(md), MATCH_REQUIREMENT_LABELS));
    expect(out).toHaveLength(1);
    expect(texts(out[0])).toEqual(['Experience with "Kubernetes" is preferred']);
  });

  it("a wrapped line continues the label line", () => {
    const md = "**Missing:** Kubernetes,\nDocker";
    const out = groups(parseGroups(bodyOf(md), MATCH_REQUIREMENT_LABELS));
    expect(out).toHaveLength(1);
    expect(texts(out[0])).toEqual(["Kubernetes", "Docker"]);
  });

  it("an unknown bold lead is prose, not a group", () => {
    const md = "**Note:** keep it short";
    expect(parseGroups(bodyOf(md), MATCH_REQUIREMENT_LABELS)).toBeNull();
  });

  it("prose around groups is kept in order", () => {
    const out = parseGroups(
      bodyOf("Covers most terms.\n\n**Missing:** X"),
      MATCH_REQUIREMENT_LABELS,
    );
    expect(out?.map((b) => b.type)).toEqual(["prose", "group"]);
  });

  it("a lone None has no items", () => {
    const out = groups(parseGroups(bodyOf("**Bonus:** None"), MATCH_SKILL_LABELS));
    expect(out).toHaveLength(1);
    expect(out[0].items).toEqual([]);
  });

  it("chip text drops inline markup", () => {
    const out = groups(
      parseGroups(bodyOf("**Present:** **React**, `Next.js`"), REVIEW_KEYWORD_LABELS),
    );
    expect(texts(out[0])).toEqual(["React", "Next.js"]);
  });

  it("a markdown link in an item stays text", () => {
    const out = groups(
      parseGroups(bodyOf("**Missing:** [x](http://e.x)"), MATCH_REQUIREMENT_LABELS),
    );
    expect(texts(out[0])[0]).toContain("http://e.x");
  });

  it("an unlabelled list becomes one neutral group", () => {
    const section = read("evals/cover-letter/fixtures/match-guidance.txt")
      .split("## Keywords")[1]
      .split("## Tailoring")[0]
      .trim();
    const out = groups(
      parseGroups(bodyOf(section), MATCH_KEYWORD_LABELS, {
        unlabelledTone: "neutral",
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe("");
    expect(out[0].items).toHaveLength(5);
    expect(parseGroups(bodyOf(section), MATCH_KEYWORD_LABELS)).toBeNull();
  });

  it("splits a second label glued after a full stop", () => {
    const md = 'Quantified well: "a". Needs metrics: "b", "c".';
    const out = groups(parseGroups(bodyOf(md), REVIEW_ACHIEVEMENT_LABELS));
    expect(out.map((g) => texts(g))).toEqual([['"a"'], ['"b"', '"c"']]);
  });

  it("finds a pair in a weak-verb item with plainPairs", () => {
    const md = "**Weak phrasing:**\n- Responsible for → Owned";
    const out = groups(
      parseGroups(bodyOf(md), [{ names: ["weak phrasing"], tone: "partial" }], {
        plainPairs: true,
      }),
    );
    expect(out[0].items[0].pairs?.pairs).toHaveLength(1);
  });
});

describe("chipsFit", () => {
  const item = (text: string): GroupItem => ({ text, markdown: text, pairs: null });
  it("true for short phrases", () => {
    expect(chipsFit([item("React"), item("Next.js")])).toBe(true);
  });
  it("false for a long item", () => {
    expect(
      chipsFit([item("Distributed systems: queues, caching, rate limiting")]),
    ).toBe(false);
  });
  it("false for no items", () => {
    expect(chipsFit([])).toBe(false);
  });
});
