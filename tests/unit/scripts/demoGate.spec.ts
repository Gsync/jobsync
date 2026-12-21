import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { createGate, decidePath } from "../../../scripts/demo/gate";

const SECRET_HEADER = "X-Origin-Check";
const SECRET = "right-secret";
const DEPLOY_ID = "deploy-1";

describe("decidePath", () => {
  it.each([
    ["GET", "/dashboard"],
    ["HEAD", "/dashboard"],
    ["GET", "/dashboard/myjobs/abc?tab=match"],
    ["GET", "/_next/static/chunks/app/dashboard/myjobs/%5Bid%5D/page-1.js"],
    ["GET", "/images/jobsync-logo.svg"],
    ["POST", "/dashboard/tasks"],
  ])("allows %s %s", (method, url) => {
    expect(decidePath(method, url)).toBe("allow");
  });

  it.each([
    "/",
    "/signin",
    "/signin/",
    "/signup",
    "/setup",
    "/recover",
    "/dashboard/start",
    "/dashboard/developer",
  ])("redirects GET %s", (url) => {
    expect(decidePath("GET", url)).toBe("redirect");
  });

  it.each([
    ["GET", "/api/version"],
    ["GET", "/api/ai/chat"],
    ["GET", "/api/auth/session"],
    ["GET", "/_next/image?url=x"],
    ["GET", "/dashboard/../api/version"],
    ["GET", "/dashboard/%2e%2e/api/version"],
    ["GET", "/dashboard/..%2fapi/version"],
    ["GET", "/dashboard/%252e%252e/api"],
    ["GET", "//dashboard"],
    ["GET", "/dashboardx"],
    ["GET", "/dashboard/start#x"],
    ["GET", "http://x/dashboard"],
    ["POST", "/signin"],
    ["PUT", "/dashboard"],
  ])("does not find %s %s", (method, url) => {
    expect(decidePath(method, url)).toBe("not-found");
  });
});

describe("createGate", () => {
  type Seen = { method?: string; url?: string; headers: http.IncomingHttpHeaders };
  type Reply = { status?: number; headers: http.IncomingHttpHeaders; body: string };

  let upstream: http.Server;
  let gate: http.Server;
  let upstreamPort: number;
  let upstreamCalls = 0;

  const portOf = (server: http.Server) => (server.address() as AddressInfo).port;
  const listen = (server: http.Server, port = 0) =>
    new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const close = (server: http.Server) =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });

  // http.request, because fetch refuses to set Host
  const request = (path: string, headers: http.OutgoingHttpHeaders = {}) =>
    new Promise<Reply>((resolve, reject) => {
      http
        .get({ host: "127.0.0.1", port: portOf(gate), path, headers, agent: false }, (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
        })
        .on("error", reject);
    });
  const withSecret = (headers: http.OutgoingHttpHeaders = {}) => ({
    [SECRET_HEADER]: SECRET,
    ...headers,
  });

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      upstreamCalls++;
      const seen: Seen = { method: req.method, url: req.url, headers: req.headers };
      res.end(JSON.stringify(seen));
    });
    await listen(upstream);
    upstreamPort = portOf(upstream);
    gate = createGate({
      headerName: SECRET_HEADER,
      secret: SECRET,
      deployId: DEPLOY_ID,
      upstreamPort,
    });
    await listen(gate);
  });
  afterAll(async () => {
    await close(gate);
    await close(upstream);
  });
  beforeEach(() => {
    upstreamCalls = 0;
  });

  it.each(["/dashboard", "/", "/api/version"])(
    "answers 403 on %s without the right secret",
    async (path) => {
      const missing = await request(path);
      const wrong = await request(path, { [SECRET_HEADER]: "wrong-secret" });

      for (const reply of [missing, wrong]) {
        expect(reply.status).toBe(403);
        expect(reply.headers["x-demo-deploy"]).toBeUndefined();
      }
      expect(upstreamCalls).toBe(0);
    },
  );

  it("forwards the original URL and Host without the secret or spoofed headers", async () => {
    const url = "/_next/static/chunks/%5Bid%5D/page.js?v=1";
    const reply = await request(
      url,
      withSecret({
        host: "demo.example.com",
        forwarded: "host=evil.example",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "http",
        "x-middleware-subrequest": "src/proxy",
      }),
    );

    const seen = JSON.parse(reply.body) as Seen;
    expect(seen.url).toBe(url);
    expect(seen.headers.host).toBe("demo.example.com");
    expect(seen.headers["x-forwarded-proto"]).toBe("https");
    expect(seen.headers).not.toHaveProperty(SECRET_HEADER.toLowerCase());
    expect(seen.headers).not.toHaveProperty("x-forwarded-host");
    expect(seen.headers).not.toHaveProperty("forwarded");
    expect(seen.headers).not.toHaveProperty("x-middleware-subrequest");
  });

  it.each([
    ["/dashboard", 200],
    ["/signin", 307],
    ["/api/version", 404],
  ])("marks %s (%i) with the deploy id and noindex", async (path, status) => {
    const reply = await request(path, withSecret());

    expect(reply.status).toBe(status);
    expect(reply.headers["x-demo-deploy"]).toBe(DEPLOY_ID);
    expect(reply.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(reply.headers.location).toBe(status === 307 ? "/dashboard" : undefined);
    expect(upstreamCalls).toBe(status === 200 ? 1 : 0);
  });

  // Forwarded, it makes Node throw where no handler can catch it. A raw
  // socket, because Node's own client refuses to send it
  it("answers a request with a Trailer header", async () => {
    const reply = await new Promise<string>((resolve) => {
      let text = "";
      const socket = net.connect(portOf(gate), "127.0.0.1", () =>
        socket.write(
          `GET /dashboard HTTP/1.1\r\nHost: x\r\n${SECRET_HEADER}: ${SECRET}\r\nTrailer: x\r\nConnection: close\r\n\r\n`,
        ),
      );
      socket.on("data", (chunk) => (text += chunk));
      socket.on("close", () => resolve(text));
    });

    expect(reply).toMatch(/^HTTP\/1\.1 200 /);
  });

  it("answers 502 when JobSync does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await close(upstream);
    try {
      expect((await request("/dashboard", withSecret())).status).toBe(502);
    } finally {
      await listen(upstream, upstreamPort);
    }
  });
});
