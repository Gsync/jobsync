import { createHash, randomBytes } from "node:crypto";

export const KEY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const KEY_LENGTH = 16;

export function generateKey(): string {
  // 10 bytes = 80 bits = 16 groups of 5 bits, taken without BigInt
  const bytes = randomBytes(10);
  let key = "";
  for (let i = 0; i < KEY_LENGTH; i++) {
    const bit = i * 5;
    const byte = bit >> 3;
    const pair = (bytes[byte] << 8) | (bytes[byte + 1] ?? 0);
    key += KEY_ALPHABET[(pair >> (11 - (bit & 7))) & 31];
  }
  return key.match(/.{4}/g)!.join("-");
}

// Folds case, hyphens, spaces and the Crockford look-alikes O, I and L
export function normalizeKey(input: string): string | null {
  const folded = input
    .toUpperCase()
    .replace(/[-\s]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (folded.length !== KEY_LENGTH) return null;
  for (const ch of folded) if (!KEY_ALPHABET.includes(ch)) return null;
  return folded;
}

// Same SHA-256 hex as hashToken in src/lib/mcp/tokens.ts
export function hashKey(normalized: string): string {
  return createHash("sha256").update(normalized).digest("hex");
}
