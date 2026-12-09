// Fork addition: requests-per-minute gate for hosted models.
import {
  __resetRateGate,
  acquireSlot,
  rateLimitedFetch,
  retryDelayMs,
  runInBackgroundLane,
} from "@/lib/ai/rateGate";

vi.mock("@/lib/telemetry", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const ok = () => new Response("{}", { status: 200 });
const limited = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status: 429, headers });

describe("AI rate gate", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
    __resetRateGate();
    process.env.AI_RPM_LIMIT = "3";
  });
  afterEach(() => {
    __resetRateGate();
    delete process.env.AI_RPM_LIMIT;
    vi.useRealTimers();
  });

  it("is plain fetch when AI_RPM_LIMIT is unset", async () => {
    delete process.env.AI_RPM_LIMIT;
    const base = vi.fn(async () => ok());
    const f = rateLimitedFetch(base as unknown as typeof fetch);
    await Promise.all(Array.from({ length: 20 }, () => f("https://x/v1/chat", { method: "POST" })));
    expect(base).toHaveBeenCalledTimes(20);
  });

  it("does not count GET requests such as model listing", async () => {
    const base = vi.fn(async () => ok());
    const f = rateLimitedFetch(base as unknown as typeof fetch);
    await Promise.all(Array.from({ length: 5 }, () => f("https://x/v1/models")));
    expect(base).toHaveBeenCalledTimes(5);
  });

  it("lets only AI_RPM_LIMIT POSTs through per minute", async () => {
    const base = vi.fn(async () => ok());
    const f = rateLimitedFetch(base as unknown as typeof fetch);
    const calls = Array.from({ length: 5 }, () => f("https://x/v1/chat", { method: "POST" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(base).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_100);
    expect(base).toHaveBeenCalledTimes(5);
    await Promise.all(calls);
  });

  it("keeps one slot of the minute for interactive calls", async () => {
    const order: string[] = [];
    const bg = Array.from({ length: 3 }, (_, i) =>
      runInBackgroundLane(() => acquireSlot().then(() => order.push(`bg${i}`))),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(["bg0", "bg1"]);
    const chat = acquireSlot().then(() => order.push("chat"));
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(["bg0", "bg1", "chat"]);
    await vi.advanceTimersByTimeAsync(60_100);
    await Promise.all([...bg, chat]);
    expect(order).toEqual(["bg0", "bg1", "chat", "bg2"]);
  });

  it("serves queued interactive calls before queued background ones", async () => {
    process.env.AI_RPM_LIMIT = "1";
    const order: string[] = [];
    await acquireSlot();
    const bg = runInBackgroundLane(() => acquireSlot().then(() => order.push("bg")));
    const chat = acquireSlot().then(() => order.push("chat"));
    await vi.advanceTimersByTimeAsync(60_100);
    expect(order).toEqual(["chat"]);
    await vi.advanceTimersByTimeAsync(60_100);
    await Promise.all([bg, chat]);
    expect(order).toEqual(["chat", "bg"]);
  });

  it("retries a 429 after the reset time in the error text", async () => {
    const base = vi
      .fn()
      .mockResolvedValueOnce(
        limited(
          '{"error":{"message":"class_rate_limit: Free core model has a Free allowance of 10 requests per minute. It resets at 2026-12-09T10:00:40Z."}}',
        ),
      )
      .mockResolvedValueOnce(ok());
    const f = rateLimitedFetch(base as unknown as typeof fetch);
    const p = f("https://x/v1/chat", { method: "POST" });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(base).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(base).toHaveBeenCalledTimes(2);
    expect((await p).status).toBe(200);
  });

  it("gives back the 429 after the retry budget is spent", async () => {
    process.env.AI_RPM_LIMIT = "100";
    const base = vi.fn(async () => limited("slow down", { "retry-after": "2" }));
    const f = rateLimitedFetch(base as unknown as typeof fetch);
    const p = f("https://x/v1/chat", { method: "POST" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await p).status).toBe(429);
    expect(base).toHaveBeenCalledTimes(4);
  });

  it("stops waiting when the call is aborted", async () => {
    process.env.AI_RPM_LIMIT = "1";
    await acquireSlot();
    const ctl = new AbortController();
    const p = acquireSlot(ctl.signal);
    ctl.abort(new Error("cancelled"));
    await expect(p).rejects.toThrow("cancelled");
  });
});

describe("retryDelayMs", () => {
  const now = Date.parse("2026-12-09T10:00:00Z");
  const h = (o: Record<string, string> = {}) => new Headers(o);

  it("reads Retry-After seconds and dates", () => {
    expect(retryDelayMs(h({ "retry-after": "7" }), "", now)).toBe(7000);
    expect(retryDelayMs(h({ "retry-after": "Wed, 09 Dec 2026 10:00:20 GMT" }), "", now)).toBe(20000);
  });

  it("reads OpenAI-style reset durations", () => {
    expect(retryDelayMs(h({ "x-ratelimit-reset-requests": "1m5s" }), "", now)).toBe(65000);
  });

  it("reads 'resets at' with a date or a bare UTC time", () => {
    expect(retryDelayMs(h(), "It resets at 2026-12-09T10:00:30Z.", now)).toBe(30500);
    expect(retryDelayMs(h(), "It resets at 10:00:45 UTC", now)).toBe(45500);
  });

  it("reads 'try again in N seconds'", () => {
    expect(retryDelayMs(h(), "Please try again in 12 seconds", now)).toBe(12000);
  });

  it("falls back to a full minute and clamps long waits", () => {
    expect(retryDelayMs(h(), "rate limited", now)).toBe(60000);
    expect(retryDelayMs(h({ "retry-after": "3600" }), "", now)).toBe(120000);
  });
});

describe("automation match concurrency", () => {
  afterEach(() => delete process.env.AI_RPM_LIMIT);

  it("drops to one at a time when AI_RPM_LIMIT is set", async () => {
    const { getAutomationMatchLimit } = await import("@/lib/scraper/automation-run/aiSettings");
    expect(getAutomationMatchLimit("openai").concurrency).toBeGreaterThan(1);
    process.env.AI_RPM_LIMIT = "8";
    expect(getAutomationMatchLimit("openai").concurrency).toBe(1);
  });
});
