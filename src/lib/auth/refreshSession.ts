import { unstable_update } from "@/auth";
import { signSessionVersion } from "./sessionVersion";

/**
 * Moves this browser's session to the new version. False means the change
 * committed but Auth.js cleared the cookie, so this browser is signed out.
 */
export async function refreshSession(
  userId: string,
  version: number,
): Promise<boolean> {
  const proof = signSessionVersion(userId, version);
  const session = await unstable_update({
    sessionVersionProof: { version, proof },
  } as never);
  return !!session;
}
