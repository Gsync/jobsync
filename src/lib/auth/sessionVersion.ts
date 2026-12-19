import { createHmac, timingSafeEqual } from "node:crypto";

// Read per call: AUTH_SECRET is next-auth's key and must stay server-only
const mac = (userId: string, version: number) =>
  createHmac("sha256", process.env.AUTH_SECRET!)
    .update(`${userId}:${version}`)
    .digest("hex");

export function signSessionVersion(userId: string, version: number): string {
  return mac(userId, version);
}

export function verifySessionVersion(
  userId: string,
  version: number,
  proof: unknown,
): boolean {
  if (typeof proof !== "string") return false;
  const expected = Buffer.from(mac(userId, version));
  const given = Buffer.from(proof);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
