import { parseGrammar } from "@/lib/agent/sections/grammar";
import { bodyOf } from "./bodyOf";

const LABELLED = [
  "**Issues**:",
  "",
  '- **Tense Consistency**: The Spotify entry uses present tense ("Serve on the board").',
  '- **Word Choice**: "Realised" (British spelling) is used.',
  "",
  "**Correction Example**:",
  "",
  '- *Current*: "Established a FinOps practice that realised $85M..."',
  '- *Suggested*: "Established a FinOps practice that realized $85M..."',
].join("\n");

describe("parseGrammar", () => {
  it("titled issue bullets are cards and Current/Suggested is a pair", () => {
    const out = parseGrammar(bodyOf(LABELLED));
    expect(out?.map((b) => b.type)).toEqual(["prose", "cards", "prose", "pairs"]);
    const cards = out?.[1].type === "cards" ? out[1].cards : [];
    expect(cards.map((c) => c.title)).toEqual(["Tense Consistency", "Word Choice"]);
    expect(out?.[3]).toEqual({
      type: "pairs",
      line: {
        pairs: [
          {
            before: "Established a FinOps practice that realised $85M...",
            after: "Established a FinOps practice that realized $85M...",
          },
        ],
        rest: "",
      },
    });
  });

  it("accepts bold labels with the colon inside", () => {
    const out = parseGrammar(bodyOf("- **Original:** teh team\n- **Corrected:** the team"));
    expect(out).toEqual([
      { type: "pairs", line: { pairs: [{ before: "teh team", after: "the team" }], rest: "" } },
    ]);
  });

  it("a Current bullet without a Suggested one stays a plain bullet", () => {
    expect(parseGrammar(bodyOf('- *Current*: "realised"'))).toBeNull();
  });

  it("mixes arrow lines, titled bullets and plain lines in one section", () => {
    const out = parseGrammar(
      bodyOf('Fix these:\n"teh" → "the"\n\n- **Word Choice**: realised → realized\n- Recieved -> Received\n- Keep dates consistent.'),
    );
    expect(out?.map((b) => b.type)).toEqual(["prose", "pairs", "cards", "pairs", "prose"]);
    const card = out?.[2].type === "cards" ? out[2].cards[0] : null;
    expect(card?.title).toBe("Word Choice");
    expect(card?.pairs?.pairs).toEqual([{ before: "realised", after: "realized" }]);
  });

  it("returns null for prose only", () => {
    expect(parseGrammar(bodyOf("No grammar issues found."))).toBeNull();
  });
});
