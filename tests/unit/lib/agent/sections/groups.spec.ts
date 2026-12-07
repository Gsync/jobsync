import { readFileSync } from "fs";
import path from "path";
import { chipsFit, parseGroups } from "@/lib/agent/sections/groups";
import {
  MATCH_KEYWORD_LABELS,
  MATCH_REQUIREMENT_LABELS,
  MATCH_SKILL_LABELS,
  REVIEW_ACHIEVEMENT_LABELS,
  REVIEW_KEYWORD_LABELS,
  REVIEW_VERB_LABELS,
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

describe("regressions from the browser check", () => {
  const item = (text: string): GroupItem => ({ text, markdown: text, pairs: null });
  const groups = (blocks: SectionBlock[] | null) =>
    (blocks ?? []).filter((b) => b.type === "group") as Extract<
      SectionBlock,
      { type: "group" }
    >[];

  it("a lone & does not count as a word for chips", () => {
    expect(chipsFit([item("Code review & quality assurance")])).toBe(true);
    expect(chipsFit([item("one two three four five")])).toBe(false);
  });

  it("labels at the start of list items become groups", () => {
    const md =
      '- **Quantified Well**: "cut p99 by 78%," "saved $85M."\n- **Needs Metrics**: None found in the main sections.';
    const g = groups(parseGroups(bodyOf(md), REVIEW_ACHIEVEMENT_LABELS));
    expect(g.map((x) => [x.label, x.tone])).toEqual([
      ["Quantified Well", "good"],
      ["Needs Metrics", "partial"],
    ]);
    expect(g[0].items).toHaveLength(2);
    expect(g[1].items.map((i) => i.text)).toEqual([
      "None found in the main sections",
    ]);
  });

  it("a sentence after a list-item label stays one item", () => {
    const md = "- **Missing**: While strong, it lacks details (e.g., Kubernetes), or AI keywords.";
    const g = groups(parseGroups(bodyOf(md), REVIEW_KEYWORD_LABELS));
    expect(g[0].items).toHaveLength(1);
    expect(g[0].items[0].text).toContain("or AI keywords");
  });

  it("a short list after a list-item label still splits into phrases", () => {
    const md = "- **Present**: AWS, GCP, LibErasure (implied, partly)";
    const g = groups(parseGroups(bodyOf(md), REVIEW_KEYWORD_LABELS));
    expect(g[0].items.map((i) => i.text)).toEqual([
      "AWS",
      "GCP",
      "LibErasure (implied, partly)",
    ]);
  });

  it("labels ending in a known label are recognised", () => {
    const md =
      '- **ATS view found**: AWS, REST. **Key keywords missing**: None critical. **Exact phrases to add**: "Design REST APIs"';
    const g = groups(parseGroups(bodyOf(md), MATCH_KEYWORD_LABELS));
    expect(g.map((x) => x.tone)).toEqual(["good", "missing", "info"]);
    expect(g[0].items.map((i) => i.text)).toEqual(["AWS", "REST"]);
  });

  it("a negated label is not matched by its last word", () => {
    const md = "- **Not found**: X";
    expect(parseGroups(bodyOf(md), MATCH_KEYWORD_LABELS)).toBeNull();
  });

  it("a plain unlabelled list is still one neutral group", () => {
    const g = groups(
      parseGroups(bodyOf("- React\n- Vue"), MATCH_KEYWORD_LABELS, {
        unlabelledTone: "neutral",
      }),
    );
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe("");
  });
});

describe("list items with a nested sub-list", () => {
  const groups = (blocks: SectionBlock[] | null) =>
    (blocks ?? []).filter((b) => b.type === "group") as Extract<
      SectionBlock,
      { type: "group" }
    >[];

  it("an empty label takes its nested bullets as items", () => {
    const md =
      '- **Quantified Well**:\n  - "cut costs by 38%"\n  - "saved $85M"\n- **Vague Statements Needing Metrics**: None found.';
    const g = groups(parseGroups(bodyOf(md), REVIEW_ACHIEVEMENT_LABELS));
    expect(g.map((x) => x.tone)).toEqual(["good", "partial"]);
    expect(g[0].items.map((i) => i.text)).toEqual([
      '"cut costs by 38%"',
      '"saved $85M"',
    ]);
  });

  it("a nested note under a labelled item stays in the group", () => {
    const md =
      '- **Weak Phrasing**: Minimal.\n  - *Fix*: Change "Responsible for" to "Owned".';
    const g = groups(parseGroups(bodyOf(md), REVIEW_VERB_LABELS));
    expect(g[0].items).toHaveLength(2);
    expect(g[0].items[1].text).toContain("Owned");
  });

  it("a bare None under a list-item label is an empty group", () => {
    const g = groups(parseGroups(bodyOf("- **Weak**: None"), REVIEW_VERB_LABELS));
    expect(g[0].items).toEqual([]);
  });
});

describe("hedged labels", () => {
  it("Partially met is partial, not met", () => {
    const out = parseGroups(bodyOf("**Partially met**\n- A"), MATCH_REQUIREMENT_LABELS);
    expect(out?.[0]).toMatchObject({ tone: "partial" });
  });
});
