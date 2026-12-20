import { hashToken } from "@/lib/mcp/tokens";
import { generateKey, normalizeKey } from "../../../scripts/accounts/keys";

/** The plaintext goes to the user once; only the hash is stored. */
export function issueRecoveryKey(): { plaintext: string; hash: string } {
  const plaintext = generateKey();
  return { plaintext, hash: hashToken(normalizeKey(plaintext)!) };
}
