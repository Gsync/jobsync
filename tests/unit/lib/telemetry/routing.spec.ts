import { loadTelemetry } from "./helpers";
import { APP_CONSTANTS } from "@/lib/constants";

const OO = "http://homelab:5080/api/default";
const PX = "http://homelab:6006";
const PX_SPANS = `${PX}/v1/projects/jobsync-test/spans`;
const FLUSH = APP_CONSTANTS.TELEMETRY_FLUSH_INTERVAL_MS;

// Requests to a hanging url never settle, not even at the export timeout.
function mockFetch(hangingPrefix?: string) {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
    hangingPrefix && url.startsWith(hangingPrefix)
      ? new Promise<Response>(() => {})
      : Promise.resolve(new Response("{}", { status: 202 })),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const urlsOf = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.map(([url]) => url);

describe("telemetry routing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each<[string, { endpoint?: string; phoenix?: string }, string[]]>([
    ["both", { endpoint: OO, phoenix: PX }, [`${OO}/v1/logs`, PX_SPANS]],
    ["OpenObserve only", { endpoint: OO }, [`${OO}/v1/logs`, `${OO}/v1/traces`]],
    ["Phoenix only", { phoenix: PX }, [PX_SPANS]],
    ["neither", {}, []],
  ])("%s", async (_name, env, urls) => {
    const fetchMock = mockFetch();
    const { span, logger } = await loadTelemetry(env);

    span.startSpan("probe").end();
    logger.log.info("hello");
    await vi.advanceTimersByTimeAsync(FLUSH);

    expect(urlsOf(fetchMock).sort()).toEqual(urls.sort());
  });

  it("a hanging Phoenix does not delay logs", async () => {
    const fetchMock = mockFetch(PX);
    const { span, logger } = await loadTelemetry({ endpoint: OO, phoenix: PX });

    span.startSpan("probe").end();
    await vi.advanceTimersByTimeAsync(FLUSH);
    expect(urlsOf(fetchMock)).toEqual([PX_SPANS]);

    logger.log.info("later");
    await vi.advanceTimersByTimeAsync(FLUSH);
    expect(urlsOf(fetchMock)).toEqual([PX_SPANS, `${OO}/v1/logs`]);
  });

  it("a dead OpenObserve does not delay Phoenix", async () => {
    const fetchMock = mockFetch(OO);
    const { span, logger } = await loadTelemetry({ endpoint: OO, phoenix: PX });

    logger.log.info("hello");
    await vi.advanceTimersByTimeAsync(FLUSH);
    expect(urlsOf(fetchMock)).toEqual([`${OO}/v1/logs`]);

    span.startSpan("later").end();
    await vi.advanceTimersByTimeAsync(FLUSH);
    expect(urlsOf(fetchMock)).toEqual([`${OO}/v1/logs`, PX_SPANS]);
  });

  it("logs keep the trace id with both on", async () => {
    const fetchMock = mockFetch();
    const { span, logger } = await loadTelemetry({ endpoint: OO, phoenix: PX });

    const probe = span.startSpan("probe");
    span.runInSpan(probe, () => logger.log.info("inside"));
    probe.end();
    await vi.advanceTimersByTimeAsync(FLUSH);

    const logCall = fetchMock.mock.calls.find(([url]) => url === `${OO}/v1/logs`)!;
    const body = JSON.parse(logCall[1]!.body as string);
    expect(body.resourceLogs[0].scopeLogs[0].logRecords[0].traceId).toBe(probe.traceId);
  });

  it("starts no timer with neither on", async () => {
    mockFetch();
    const { span, logger } = await loadTelemetry();

    span.startSpan("probe").end();
    logger.log.info("hello");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not queue OpenObserve records with Phoenix alone", async () => {
    mockFetch();
    const { span, logger, otlp, phoenix } = await loadTelemetry({ phoenix: PX });

    span.startSpan("probe").end();
    logger.log.info("hello");
    otlp.enqueueSpan({ name: "x" } as any);
    otlp.enqueueLog({ body: "x" } as any);

    expect(otlp.getTelemetryStats()).toMatchObject({ queuedSpans: 0, queuedLogs: 0 });
    expect(phoenix.getPhoenixStats().queued).toBe(1);
  });

  it("tells the rest of the app whether Phoenix is on", async () => {
    await loadTelemetry({ phoenix: PX });
    expect((await import("@/lib/telemetry")).PHOENIX_ENABLED).toBe(true);
  });
});
