import { normalizeHeading } from "@/lib/agent/sections/heading";

describe("normalizeHeading", () => {
  it.each([
    "Grammar & Spelling",
    "grammar and spelling",
    "Grammar  and Spelling:",
    "GRAMMAR & SPELLING.",
    " Grammar & Spelling — ",
  ])("maps %j to the canonical form", (input) => {
    expect(normalizeHeading(input)).toBe("grammar and spelling");
  });

  it("drops trailing punctuation", () => {
    expect(normalizeHeading("Deal Breakers!")).toBe("deal breakers");
  });
});
