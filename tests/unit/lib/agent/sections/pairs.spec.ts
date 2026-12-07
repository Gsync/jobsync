import { findPairs, parsePairs, pairParts, stripMarks } from "@/lib/agent/sections/pairs";
import { bodyOf } from "./bodyOf";

describe("findPairs", () => {
  it("finds every quoted pair", () => {
    const out = findPairs(
      '"Recieved" → "Received". "Helped with migration" -> "Led the migration".',
    );
    expect(out?.pairs).toEqual([
      { before: "Recieved", after: "Received" },
      { before: "Helped with migration", after: "Led the migration" },
    ]);
    expect(out?.rest).toBe("");
  });

  it("finds a strike pair", () => {
    expect(findPairs("~~Responsible for~~ Led")?.pairs).toEqual([
      { before: "Responsible for", after: "Led" },
    ]);
  });

  it("plain pair needs the option", () => {
    expect(findPairs("Recieved → Received")).toBeNull();
    expect(findPairs("Recieved → Received", { plain: true })?.pairs).toEqual([
      { before: "Recieved", after: "Received" },
    ]);
  });

  it("a long plain advice line is not a pair", () => {
    const line =
      "Move Skills above Education so the parser finds them → better ATS results";
    expect(findPairs(line, { plain: true })).toBeNull();
  });

  it("short advice with an arrow is not a pair without the option", () => {
    expect(findPairs("Move Skills up → better parsing")).toBeNull();
  });

  it("no pair in plain prose", () => {
    expect(findPairs("No issues found.")).toBeNull();
  });

  it("keeps text around the pair as rest", () => {
    const out = findPairs('"teh" → "the" (Experience, role 2)');
    expect(out?.rest).toBe("(Experience, role 2)");
  });
});

describe("parsePairs", () => {
  it("pairs then prose, per list item", () => {
    const body = bodyOf(
      '- "a" → "b"\n- Tense drifts between roles.',
    );
    const out = parsePairs(body);
    expect(out?.map((b) => b.type)).toEqual(["pairs", "prose"]);
  });

  it("prose only → null", () => {
    expect(parsePairs(bodyOf("Nothing to fix here."))).toBeNull();
  });

  it("passes plain through", () => {
    expect(parsePairs(bodyOf("- Recieved → Received"))).toBeNull();
    expect(
      parsePairs(bodyOf("- Recieved → Received"), { plain: true }),
    ).not.toBeNull();
  });
});

describe("parsePairs non-pair bullets", () => {
  it("keeps plain list items as a list", () => {
    const out = parsePairs(
      bodyOf('- "a" -> "b"\n- Consistent tense\n- Another note'),
    );
    expect(out?.[1]).toEqual({
      type: "prose",
      markdown: "- Consistent tense\n- Another note",
    });
  });
});

describe("pairParts", () => {
  it("strikes only the bolded words", () => {
    expect(pairParts("cloud strategy for **organisations** scaling", "organizations")).toEqual([
      { text: "cloud strategy for ", strike: false },
      { text: "organisations", strike: true },
      { text: " scaling", strike: false },
    ]);
  });

  it("strikes the whole text without bold, minus stray marks", () => {
    expect(pairParts("Led the **Snowflake service", "Led the Snowflake-style service")).toEqual([
      { text: "Led the Snowflake service", strike: true },
    ]);
  });
});

describe("pairParts without bold", () => {
  it("strikes only the respelt word of a longer phrase", () => {
    expect(pairParts("driven organisational engineering standards", "organizational")).toEqual([
      { text: "driven ", strike: false },
      { text: "organisational", strike: true },
      { text: " engineering standards", strike: false },
    ]);
    expect(pairParts("snapshot and restore optimisations,", "optimizations")).toEqual([
      { text: "snapshot and restore ", strike: false },
      { text: "optimisations,", strike: true },
    ]);
  });

  it("strikes the whole phrase for a rewrite or no match", () => {
    expect(pairParts("Helped with migration", "Led the migration")).toEqual([
      { text: "Helped with migration", strike: true },
    ]);
    expect(pairParts("fixed teh bug", "the")).toEqual([{ text: "fixed teh bug", strike: true }]);
  });
});

describe("stripMarks", () => {
  it("drops emphasis markers", () => {
    expect(stripMarks("**realized** … *annualized*")).toBe("realized … annualized");
  });
});
