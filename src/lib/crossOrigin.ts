const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Same rule Next.js applies to Server Actions; route handlers get none, and
// the Lax session cookie still rides same-site cross-origin requests.
export function isCrossOriginWrite(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return false;
  const origin = request.headers.get("origin");
  // Browsers send Origin on every non-GET request; none means not a browser
  if (!origin) return false;
  return hostOf(origin) !== requestHost(request.headers);
}

function hostOf(origin: string): string | undefined {
  try {
    return new URL(origin).host;
  } catch {
    // "null" or a malformed value never matches
    return undefined;
  }
}

function requestHost(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return forwarded || headers.get("host");
}
