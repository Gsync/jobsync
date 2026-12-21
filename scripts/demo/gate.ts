import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { pipeline } from "node:stream";

type Decision = "allow" | "redirect" | "not-found";

type GateOptions = {
  headerName: string;
  secret: string;
  deployId: string;
  upstreamPort: number;
};

const HOME = "/dashboard";
const REQUEST_TIMEOUT_MS = 30_000;

const REDIRECTED_PATHS = new Set([
  "/",
  "/signin",
  "/signup",
  "/setup",
  "/recover",
  "/dashboard/start",
  "/dashboard/developer",
]);
const PUBLIC_PREFIXES = ["/_next/static/", "/images/", "/icons/"];

// Per connection, so they must not cross the gate
const HOP_HEADERS = new Set(["connection", "keep-alive", "trailer", "upgrade"]);

function decodePath(rawPath: string): string | null {
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return null;
  }
}

// `#` because Next.js would drop the rest, so the page served would differ
function isUnsafePath(path: string): boolean {
  if (/[%\\#\p{Cc}]/u.test(path) || path.includes("//")) return true;
  return path.split("/").some((segment) => segment === "." || segment === "..");
}

export function decidePath(method: string, rawUrl: string): Decision {
  const path = decodePath(rawUrl.split("?", 1)[0]);
  if (!path?.startsWith("/") || isUnsafePath(path)) return "not-found";

  const isDashboard = path === HOME || path.startsWith(`${HOME}/`);
  if (method === "POST") return isDashboard ? "allow" : "not-found";
  if (method !== "GET" && method !== "HEAD") return "not-found";

  if (REDIRECTED_PATHS.has(path.replace(/(?<=.)\/$/, ""))) return "redirect";
  const isPublic =
    path === "/favicon.ico" ||
    PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
  return isDashboard || isPublic ? "allow" : "not-found";
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function forwardedHeaders(
  headers: http.IncomingHttpHeaders,
  secretHeader: string,
): http.OutgoingHttpHeaders {
  const kept = Object.entries(headers).filter(
    ([name]) =>
      name !== secretHeader &&
      name !== "forwarded" &&
      !name.startsWith("x-forwarded-") &&
      !name.startsWith("x-middleware-") &&
      !HOP_HEADERS.has(name),
  );
  return { ...Object.fromEntries(kept), "x-forwarded-proto": "https" };
}

function returnedHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !HOP_HEADERS.has(name) && name !== "transfer-encoding",
    ),
  );
}

export function createGate(options: GateOptions): http.Server {
  const secretHeader = options.headerName.toLowerCase();
  const secretDigest = sha256(options.secret);

  const hasSecret = (req: http.IncomingMessage) => {
    const value = req.headers[secretHeader];
    return typeof value === "string" && timingSafeEqual(sha256(value), secretDigest);
  };

  const forward = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const upstream = http.request({
      host: "127.0.0.1",
      port: options.upstreamPort,
      method: req.method,
      path: req.url,
      headers: forwardedHeaders(req.headers, secretHeader),
      // A fresh connection each time, so no request meets a closed one
      agent: false,
    });
    upstream.on("response", (reply) => {
      res.writeHead(reply.statusCode ?? 502, returnedHeaders(reply.headers));
      // On a failure either side, pipeline destroys both
      pipeline(reply, res, () => {});
    });
    upstream.on("error", (error) => {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      console.error(`[Gate] JobSync did not answer: ${error.message}`);
      res.writeHead(502).end();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  };

  return http.createServer({ requestTimeout: REQUEST_TIMEOUT_MS }, (req, res) => {
    if (!hasSecret(req)) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("X-Demo-Deploy", options.deployId);

    const decision = decidePath(req.method ?? "", req.url ?? "");
    if (decision === "allow") {
      forward(req, res);
      return;
    }
    if (decision === "redirect") {
      res.writeHead(307, { Location: HOME }).end();
      return;
    }
    res.writeHead(404).end();
  });
}
