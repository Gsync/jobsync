import {
  generateKey,
  hashKey,
  normalizeKey,
} from "../../../scripts/accounts/keys";
import { hashToken } from "@/lib/mcp/tokens";

describe("account keys", () => {
  it("generates a formatted Crockford key", () => {
    expect(generateKey()).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/
    );
    expect(generateKey()).not.toBe(generateKey());
  });

  it("normalizes case, spaces and hyphens", () => {
    expect(normalizeKey(" abcd-efgh-jkmn-pqrs ")).toBe("ABCDEFGHJKMNPQRS");
  });

  it("folds O, I and L to 0, 1 and 1", () => {
    expect(normalizeKey("oiL0-0000-0000-0000")).toBe("0110000000000000");
  });

  it("rejects a short key and a letter outside the alphabet", () => {
    expect(normalizeKey("ABCD-EFGH")).toBeNull();
    expect(normalizeKey("ABCD-EFGH-JKMN-PQRU")).toBeNull();
  });

  it("hashes like hashToken", () => {
    expect(hashKey("ABCDEFGHJKMNPQRS")).toBe(hashToken("ABCDEFGHJKMNPQRS"));
  });
});
