import { parseDealBreakers } from "@/lib/agent/sections/dealBreakers";
import { bodyOf } from "./bodyOf";

describe("parseDealBreakers", () => {
  it.each([
    "None",
    "None.",
    "No deal breakers",
    "No deal-breakers identified.",
    "- None",
    "No deal breakers found.",
    "None identified.",
  ])(
    "none: %s",
    (text) => {
      expect(parseDealBreakers(bodyOf(text)).none).toBe(true);
    },
  );

  it.each([
    "None, except a clearance",
    "- Clearance required",
    "None.\n\nBut note the clearance.",
  ])("not none: %j", (text) => {
    expect(parseDealBreakers(bodyOf(text)).none).toBe(false);
  });

  it("markdown is the section markdown", () => {
    expect(parseDealBreakers(bodyOf("- X")).markdown).toBe("- X");
  });
});
