import { loadTelemetry, mockFetchOk } from "./helpers";
import { APP_CONSTANTS } from "@/lib/constants";

const PHOENIX = "http://homelab:6006";
const PHOENIX_URL = `${PHOENIX}/v1/projects/jobsync-test/spans`;
const [FIRST_WAIT, SECOND_WAIT, LONGEST_WAIT] = APP_CONSTANTS.TELEMETRY_BACKOFF_MS as [
  number,
  number,
  number,
];

const NO_ANSWER =
  "[Phoenix] Can't reach Phoenix (no answer). Traces are dropped until it answers.";
const STATUS_503 =
  "[Phoenix] Can't reach Phoenix (status 503). Traces are dropped until it answers.";

function span(name: string, attrs: Record<string, unknown> = {}) {
  return {
    name,
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    startedAt: 1_756_500_000_000,
    endedAt: 1_756_500_000_100,
    attrs,
  } as any;
}

// Answers each request with the next status, "down" meaning no answer.
function mockAnswers(...answers: (number | "down")[]) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const answer = answers.shift() ?? 202;
    if (answer === "down") throw new Error("ECONNREFUSED");
    // Like real fetch: a followed redirect ends on a login page's 200.
    const isRedirect = answer >= 300 && answer < 400;
    if (isRedirect && init?.redirect !== "manual") return new Response("login page");
    return new Response("secret resume text", { status: answer });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentNames(fetchMock: ReturnType<typeof mockAnswers>, call: number): string[] {
  const body = JSON.parse(fetchMock.mock.calls[call]![1]!.body as string);
  return body.data.map((sent: { name: string }) => sent.name);
}

describe("phoenix queue", () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function load() {
    const { phoenix } = await loadTelemetry({ phoenix: PHOENIX, phoenixKey: "k" });
    return phoenix;
  }

  async function sendEach(count: number) {
    const phoenix = await load();
    for (let n = 0; n < count; n++) {
      phoenix.enqueuePhoenixSpan(span(`s${n}`));
      await vi.advanceTimersByTimeAsync(LONGEST_WAIT);
    }
    return phoenix;
  }

  const warnings = () => warn.mock.calls.map((args: unknown[]) => args[0]);

  it("posts a batch with the key and project", async () => {
    const fetchMock = mockFetchOk();
    const phoenix = await load();

    phoenix.enqueuePhoenixSpan(span("probe"));
    await vi.advanceTimersByTimeAsync(FIRST_WAIT);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(PHOENIX_URL);
    expect(init!.method).toBe("POST");
    expect(init!.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer k",
    });
    expect(JSON.parse(init!.body as string).data[0].name).toBe("probe");
  });

  it("never posts in the caller's stack", async () => {
    const fetchMock = mockFetchOk();
    const phoenix = await load();

    for (let n = 0; n < APP_CONSTANTS.TELEMETRY_BATCH_SIZE + 10; n++) {
      phoenix.enqueuePhoenixSpan(span(`s${n}`));
    }
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(FIRST_WAIT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentNames(fetchMock as any, 0)).toHaveLength(APP_CONSTANTS.TELEMETRY_BATCH_SIZE);
  });

  it("records nothing when Phoenix is off", async () => {
    const { phoenix } = await loadTelemetry({ endpoint: "http://homelab:5080/api/default" });
    phoenix.enqueuePhoenixSpan(span("probe"));
    expect(phoenix.getPhoenixStats().queued).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops the oldest past TELEMETRY_MAX_QUEUE", async () => {
    mockFetchOk();
    const phoenix = await load();

    for (let n = 0; n < APP_CONSTANTS.TELEMETRY_MAX_QUEUE + 5; n++) {
      phoenix.enqueuePhoenixSpan(span(`s${n}`));
    }
    expect(phoenix.getPhoenixStats()).toEqual({
      queued: APP_CONSTANTS.TELEMETRY_MAX_QUEUE,
      dropped: 5,
      failures: 0,
    });
    expect((globalThis as any).phoenixStateGlobal.spans[0].name).toBe("s5");
  });

  it("backs off 5s then 30s and resets", async () => {
    const fetchMock = mockAnswers(503, 202, 202);
    const phoenix = await load();

    phoenix.enqueuePhoenixSpan(span("s1"));
    await vi.advanceTimersByTimeAsync(FIRST_WAIT);
    expect(phoenix.getPhoenixStats().failures).toBe(1);

    phoenix.enqueuePhoenixSpan(span("s2"));
    await vi.advanceTimersByTimeAsync(SECOND_WAIT - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(phoenix.getPhoenixStats().failures).toBe(0);

    phoenix.enqueuePhoenixSpan(span("s3"));
    await vi.advanceTimersByTimeAsync(FIRST_WAIT);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("drops only the span that cannot be encoded", async () => {
    const fetchMock = mockAnswers();
    const phoenix = await load();
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    phoenix.enqueuePhoenixSpan(span("bad", { "jobsync.payload": circular }));
    phoenix.enqueuePhoenixSpan(span("good"));
    await vi.advanceTimersByTimeAsync(FIRST_WAIT);

    expect(sentNames(fetchMock, 0)).toEqual(["good"]);
  });

  it("does not post an empty batch when nothing can be encoded", async () => {
    const fetchMock = mockAnswers();
    const phoenix = await load();
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    phoenix.enqueuePhoenixSpan(span("bad", { "jobsync.payload": circular }));
    await vi.advanceTimersByTimeAsync(FIRST_WAIT);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(phoenix.getPhoenixStats().failures).toBe(0);
  });

  it("swallows a rejecting fetch and a hostile span", async () => {
    mockAnswers("down");
    const phoenix = await load();
    const hostile = {
      ...span("hostile"),
      get attrs() {
        throw new TypeError("no");
      },
    };

    expect(() => phoenix.enqueuePhoenixSpan(hostile)).not.toThrow();
    phoenix.enqueuePhoenixSpan(span("good"));
    await expect(vi.advanceTimersByTimeAsync(FIRST_WAIT)).resolves.not.toThrow();
    expect(phoenix.getPhoenixStats().failures).toBe(1);
  });

  it("does not send a failed batch again", async () => {
    const fetchMock = mockAnswers(503, 202);
    await sendEach(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentNames(fetchMock, 0)).toEqual(["s0"]);
    expect(sentNames(fetchMock, 1)).toEqual(["s1"]);
  });

  it.each<[number | "down", string]>([
    ["down", NO_ANSWER],
    [503, STATUS_503],
    [302, STATUS_503.replace("503", "302")],
    [401, "[Phoenix] Phoenix refused the API key (status 401). Check PHOENIX_API_KEY."],
    [403, "[Phoenix] Phoenix refused the API key (status 403). Check PHOENIX_API_KEY."],
    ...[400, 404, 422, 429].map((status): [number, string] => [
      status,
      `[Phoenix] Phoenix refused a batch of traces (status ${status}). Later refusals are not reported until the app restarts.`,
    ]),
  ])("explains answer %s", async (answer, message) => {
    mockAnswers(answer);
    await sendEach(1);
    expect(warnings()).toEqual([message]);
  });

  it("does not count refused data as a failure", async () => {
    mockAnswers(400);
    const phoenix = await sendEach(1);
    expect(phoenix.getPhoenixStats().failures).toBe(0);
  });

  it("warns once per problem until a batch is accepted", async () => {
    mockAnswers(503, 503, 202, 503);
    await sendEach(2);
    expect(warnings()).toEqual([STATUS_503]);
  });

  it("warns again after an accepted batch", async () => {
    mockAnswers(503, 202, 503);
    await sendEach(3);
    expect(warnings()).toEqual([STATUS_503, STATUS_503]);
  });

  it("warns about refused data once per app start", async () => {
    mockAnswers(400, 202, 400);
    await sendEach(3);
    expect(warnings()).toHaveLength(1);
  });

  it("never prints Phoenix's reply", async () => {
    const others = (["log", "info", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    mockAnswers(400, 401, 503);
    await sendEach(3);
    const printed = [warn, ...others].flatMap((spy) => spy.mock.calls);
    expect(printed).toHaveLength(3);
    expect(JSON.stringify(printed)).not.toContain("secret resume text");
  });
});
