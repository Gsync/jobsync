import { readFileSync } from "fs";
import path from "path";
import { parseCards } from "@/lib/agent/sections/cards";
import { bodyOf } from "./bodyOf";

const guidance = readFileSync(
  path.join(
    __dirname,
    "../../../../../evals/cover-letter/fixtures/match-guidance.txt",
  ),
  "utf8",
);

describe("parseCards", () => {
  it("titles, pairs and untitled items", () => {
    const out = parseCards(
      bodyOf(
        '1. **Vague claim** — "Improved performance" → "Cut LCP to 1.8s"\n2. Replace "Responsible for" with a verb.',
      ),
    );
    const cards = out?.[0].type === "cards" ? out[0].cards : [];
    expect(cards).toHaveLength(2);
    expect(cards[0].title).toBe("Vague claim");
    expect(cards[0].pairs?.pairs).toHaveLength(1);
    expect(cards[1].title).toBeNull();
    expect(cards[1].markdown).toBe('Replace "Responsible for" with a verb.');
  });

  it("the tailoring tips bullets are three cards", () => {
    const tips = guidance.split("## Tailoring Tips")[1];
    const out = parseCards(bodyOf(tips.trim()));
    expect(out?.[0].type === "cards" && out[0].cards).toHaveLength(3);
  });

  it("a paragraph only → null", () => {
    expect(parseCards(bodyOf("Just a paragraph."))).toBeNull();
  });

  it("an item with a nested list → null", () => {
    expect(parseCards(bodyOf("- a\n  - b\n- c"))).toBeNull();
  });

  it("drops the trailing colon from a title", () => {
    const out = parseCards(bodyOf("- **Add metrics**:"));
    const cards = out?.[0].type === "cards" ? out[0].cards : [];
    expect(cards[0].title).toBe("Add metrics");
  });

  it("advice with an arrow keeps its full text and no pair", () => {
    const out = parseCards(
      bodyOf("1. **Reorder sections** — Move Skills up → better parsing"),
    );
    const cards = out?.[0].type === "cards" ? out[0].cards : [];
    expect(cards[0].pairs).toBeNull();
    expect(cards[0].markdown).toContain("Move Skills up → better parsing");
  });
});
