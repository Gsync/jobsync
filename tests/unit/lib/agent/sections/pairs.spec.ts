import { findPairs, parsePairs } from "@/lib/agent/sections/pairs";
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
