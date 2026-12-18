import { isCrossOriginWrite } from "@/lib/crossOrigin";

const post = (headers: Record<string, string>, method = "POST") =>
  new Request("http://jobsync.lan:3737/api/backup/import", { method, headers });

describe("isCrossOriginWrite", () => {
  it("allows a POST whose Origin matches Host", () => {
    const req = post({ origin: "http://jobsync.lan:3737", host: "jobsync.lan:3737" });
    expect(isCrossOriginWrite(req)).toBe(false);
  });

  it("refuses a POST from another port on the same host", () => {
    const req = post({ origin: "http://jobsync.lan:8080", host: "jobsync.lan:3737" });
    expect(isCrossOriginWrite(req)).toBe(true);
  });

  it("refuses Origin: null", () => {
    const req = post({ origin: "null", host: "jobsync.lan:3737" });
    expect(isCrossOriginWrite(req)).toBe(true);
  });

  it("compares against X-Forwarded-Host before Host, as Next.js does", () => {
    const proxied = {
      origin: "https://jobs.example.com",
      host: "localhost:3737",
      "x-forwarded-host": "jobs.example.com, internal",
    };
    expect(isCrossOriginWrite(post(proxied))).toBe(false);
  });

  it("refuses a DELETE or PUT from another origin", () => {
    const headers = { origin: "http://evil.lan", host: "jobsync.lan:3737" };
    expect(isCrossOriginWrite(post(headers, "DELETE"))).toBe(true);
    expect(isCrossOriginWrite(post(headers, "PUT"))).toBe(true);
  });

  it("ignores safe methods", () => {
    const headers = { origin: "http://evil.lan", host: "jobsync.lan:3737" };
    expect(isCrossOriginWrite(post(headers, "GET"))).toBe(false);
  });

  it("lets through a request with no Origin, which no browser POST lacks", () => {
    expect(isCrossOriginWrite(post({ host: "jobsync.lan:3737" }))).toBe(false);
  });
});
