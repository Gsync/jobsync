import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { Readable } from "node:stream";
import { readPublicPage } from "@/lib/jobs/import/publicPage";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", () => ({ request: vi.fn() }));

const dns = vi.mocked(lookup as (hostname: string, options: { all: true }) => Promise<LookupAddress[]>);
const https = vi.mocked(request);
const link = "https://careers.company.org/openings/1";
const publicIp = { address: "93.184.215.14", family: 4 };
const signal = new AbortController().signal;

function response(statusCode: number, headers: Record<string, string>, chunks: Buffer[] = []) {
  https.mockImplementationOnce((_url, options, onResponse) => {
    const stream = Object.assign(Readable.from(chunks), { statusCode, headers });
    expect(options).toMatchObject({ agent: false, signal });
    expect(options.headers).not.toHaveProperty("Cookie");
    expect(options.headers).not.toHaveProperty("Authorization");
    const pinned = vi.fn();
    options.lookup!("careers.company.org", {}, pinned);
    expect(pinned).toHaveBeenCalledWith(null, publicIp.address, publicIp.family);
    onResponse!(stream as unknown as IncomingMessage);
    return { once: () => ({ end: vi.fn() }) } as never;
  });
}

beforeEach(() => { dns.mockReset(); https.mockReset(); });

it.each([
  "http://localhost/jobs", "http://127.0.0.1/jobs", "http://[::1]/jobs",
  "https://username:password@careers.company.org/job", "https://careers.company.org:8080/job",
  "file:///jobs/1", "http://host.docker.internal/jobs",
])("rejects unsupported destinations before resolving %s", async (url) => {
  await expect(readPublicPage(url, signal)).rejects.toMatchObject({ reason: "restricted" });
  expect(dns).not.toHaveBeenCalled();
  expect(https).not.toHaveBeenCalled();
});

it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "::ffff:127.0.0.1", "fe80::1", "fc00::1"])(
  "does not connect if any DNS answer is not public (%s)", async (address) => {
    dns.mockResolvedValueOnce([publicIp, { address, family: address.includes(":") ? 6 : 4 }]);
    await expect(readPublicPage(link, signal)).rejects.toMatchObject({ reason: "restricted" });
    expect(https).not.toHaveBeenCalled();
  },
);

it("checks redirect DNS independently before connecting again", async () => {
  dns.mockResolvedValueOnce([publicIp]).mockResolvedValueOnce([{ address: "192.168.1.2", family: 4 }]);
  response(302, { location: "https://other.company.org/jobs" });
  await expect(readPublicPage(link, signal)).rejects.toMatchObject({ reason: "restricted" });
  expect(dns).toHaveBeenLastCalledWith("other.company.org", expect.objectContaining({ all: true }));
  expect(https).toHaveBeenCalledTimes(1);
});

it("follows a public redirect and reads the bounded response", async () => {
  dns.mockResolvedValue([publicIp]);
  response(301, { location: "/en/jobs/1" });
  response(200, { "content-type": "text/html; charset=utf-8" }, [Buffer.from("<p>Job</p>")]);
  const page = await readPublicPage(link, signal);
  expect(page.url.href).toBe("https://careers.company.org/en/jobs/1");
  expect(page.text).toBe("<p>Job</p>");
});

it("caps redirect chains", async () => {
  dns.mockResolvedValue([publicIp]);
  for (let i = 0; i < 5; i++) response(301, { location: `/loop/${i}` });
  await expect(readPublicPage(link, signal)).rejects.toMatchObject({ reason: "unavailable" });
  expect(https).toHaveBeenCalledTimes(5);
});

it("enforces the streamed response limit without relying on Content-Length", async () => {
  dns.mockResolvedValueOnce([publicIp]);
  response(200, { "content-type": "text/html" }, [Buffer.alloc(2 * 1024 * 1024), Buffer.from("x")]);
  await expect(readPublicPage(link, signal)).rejects.toMatchObject({ reason: "unavailable" });
});

it("never opens a socket after a cancelled lookup", async () => {
  const controller = new AbortController();
  const { promise, resolve } = Promise.withResolvers<(typeof publicIp)[]>();
  dns.mockReturnValueOnce(promise);
  const page = readPublicPage(link, controller.signal);
  controller.abort();
  resolve([publicIp]);
  await expect(page).rejects.toMatchObject({ name: "AbortError" });
  expect(https).not.toHaveBeenCalled();
});
