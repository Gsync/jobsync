import { parseSections } from "@/lib/agent/sections/split";
import type { SectionMatcher } from "@/models/agentSections.model";
import { loadFixtures } from "./fixtures";

const map: SectionMatcher[] = [
  { headings: ["Summary"], parse: ({ markdown }) => ({ markdown }) },
  { headings: ["Keywords"], parse: () => null },
  { headings: ["Grammar & Spelling"], parse: ({ markdown }) => ({ markdown }) },
];

const shape = (body: string) =>
  parseSections(body, map).map((s) => [s.heading, s.markdown]);

const fixtures = [...loadFixtures("review"), ...loadFixtures("match")];

describe("parseSections", () => {
  it("no headings → one plain section holding the whole body", () => {
    const out = parseSections("Just text\n\n- a", map);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      heading: null,
      markdown: "Just text\n\n- a",
      entry: null,
    });
  });

  it("preamble, known and unknown headings", () => {
    const out = parseSections("Intro\n\n## Summary\nGood.\n\n## Odd One\nx", map);
    expect(out.map((s) => s.heading)).toEqual([null, "Summary", "Odd One"]);
    expect(out.map((s) => s.entry)).toEqual([null, map[0], null]);
    expect(out[1].value).toEqual({ markdown: "Good." });
  });

  it("a known heading whose matcher returns null falls back, heading kept", () => {
    const out = parseSections("## Keywords\n- a", map);
    expect(out[0]).toMatchObject({
      heading: "Keywords",
      entry: null,
      markdown: "- a",
    });
  });

  it("duplicate headings stay separate sections", () => {
    const out = parseSections("## Summary\na\n\n## Summary\nb", map);
    expect(out).toHaveLength(2);
    expect(out.every((s) => s.entry === map[0])).toBe(true);
  });

  it("heading match tolerates & / and, case and punctuation", () => {
    const out = parseSections("## grammar and spelling:\nx", map);
    expect(out[0].entry).toBe(map[2]);
  });

  it.each(["## Summary\nOk\n## Key", "## Summary\nOk\n## Summ"])(
    "half-streamed heading falls back: %j",
    (body) => {
      const out = parseSections(body, map);
      expect(out[out.length - 1].entry).toBeNull();
      expect(out[out.length - 1].heading).toMatch(/^Summ?|^Key/);
    },
  );

  it("h3 and headings inside lists stay in the section", () => {
    const out = parseSections("## Summary\n### Detail\n- ## not split", map);
    expect(out).toHaveLength(1);
    expect(out[0].markdown).toContain("### Detail");
  });

  it("### Summary only → one plain section", () => {
    const out = parseSections("### Summary\nx", map);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ heading: null, entry: null });
    expect(out[0].markdown).toContain("Summary");
  });

  it("## 1. Summary → plain section, heading kept", () => {
    const out = parseSections("## 1. Summary\nx", map);
    expect(out[0]).toMatchObject({ heading: "1. Summary", entry: null });
    expect(out[0].markdown).toBe("x");
  });

  it("a setext underline from a streamed list marker does not split", () => {
    const out = parseSections("## Summary\n**Label:**\n- ", map);
    expect(out).toHaveLength(1);
    expect(out[0].markdown).toContain("**Label:**");
  });

  it("CRLF body splits like LF", () => {
    const lf = "Intro\n\n## Summary\nGood.\n\n## Keywords\n- a\n- b";
    expect(shape(lf.replace(/\n/g, "\r\n"))).toEqual(shape(lf));
  });

  it("strips thinking before splitting", () => {
    const out = parseSections("<think>## Fake\nx</think>## Summary\nok", map);
    expect(out.map((s) => s.heading)).toEqual(["Summary"]);
  });

  it.each(fixtures)("$name keeps every line", ({ body }) => {
    const out = parseSections(body, map);
    const text = out.map((s) => s.markdown).join("\n");
    const h2 = body.split("\n").filter((l) => l.startsWith("## "));
    body
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("## "))
      .forEach((l) => expect(text).toContain(l.trim()));
    expect(out.filter((s) => s.heading !== null)).toHaveLength(h2.length);
  });

  it("every streamed prefix parses", () => {
    const bodies = [loadFixtures("review")[0], loadFixtures("match")[0]]
      .filter(Boolean)
      .map((f) => f.body);
    for (const body of bodies) {
      for (let n = 0; n <= body.length; n += 5) {
        const prefix = body.slice(0, n);
        const out = parseSections(prefix, map);
        const text = out.map((s) => s.markdown).join("\n");
        prefix
          .split("\n")
          .slice(0, -1)
          .filter((l) => l.trim() && !l.startsWith("## "))
          .forEach((l) => expect(text).toContain(l.trim()));
      }
    }
  });
});
