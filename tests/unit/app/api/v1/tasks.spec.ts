import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/mcp/auth", () => ({ resolveMcpToken: vi.fn() }));
vi.mock("@/lib/mcp/rate-limit", () => ({ checkMcpRateLimit: vi.fn() }));
vi.mock("@/lib/telemetry", () => ({ log: { error: vi.fn() } }));
vi.mock("@/lib/db", () => {
  const task = { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() };
  return { default: { task, $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({ task })) } };
});

import { GET, POST } from "@/app/api/v1/tasks/route";
import { PATCH } from "@/app/api/v1/tasks/[id]/route";
import { PUT } from "@/app/api/v1/tasks/batch/route";
import { resolveMcpToken } from "@/lib/mcp/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import prisma from "@/lib/db";

const db = prisma as unknown as {
  task: Record<"findMany" | "findFirst" | "create" | "update", ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};
const headers = { authorization: "Bearer t", "content-type": "application/json" };
const req = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
const row = (over: Record<string, unknown> = {}) => ({
  id: "t1", externalKey: "plan:1", title: "Read chapter 7", description: null, status: "needs-attention", priority: 5, percentComplete: 0,
  dueDate: new Date("2026-12-05T12:00:00Z"), createdAt: new Date("2026-12-03T10:00:00Z"), updatedAt: new Date("2026-12-03T10:00:00Z"), ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveMcpToken).mockResolvedValue({ ok: true, userId: "u1", tokenName: "pm-prep", scopes: ["jobs:write"], expiresAt: new Date("2027-01-01") });
  vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: true, remaining: 99, resetIn: 3_600_000 });
});

describe("Tasks API auth and limits", () => {
  it("rejects a missing or bad token before anything else", async () => {
    vi.mocked(resolveMcpToken).mockResolvedValue({ ok: false, status: 401, error: "Invalid token" });
    expect((await GET(req("GET", "/api/v1/tasks"))).status).toBe(401);
    expect(db.task.findMany).not.toHaveBeenCalled();
  });

  it("needs the jobs:write scope", async () => {
    vi.mocked(resolveMcpToken).mockResolvedValue({ ok: true, userId: "u1", tokenName: "x", scopes: ["questions:write"], expiresAt: new Date("2027-01-01") });
    expect((await POST(req("POST", "/api/v1/tasks", { title: "Hi there" }))).status).toBe(403);
  });

  it("answers 429 with Retry-After over the rate limit", async () => {
    vi.mocked(checkMcpRateLimit).mockReturnValue({ allowed: false, remaining: 0, resetIn: 30_500 });
    const res = await PUT(req("PUT", "/api/v1/tasks/batch", { tasks: [{ externalKey: "a", title: "Task A" }] }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("31");
  });
});

describe("GET /api/v1/tasks", () => {
  it("lists only the caller's tasks with filters and a next page", async () => {
    db.task.findMany.mockResolvedValue([row(), row({ id: "t2" }), row({ id: "t3" })]);
    const res = await GET(req("GET", "/api/v1/tasks?status=needs-attention,complete&externalKeyPrefix=plan:&limit=2&offset=4"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(db.task.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", status: { in: ["needs-attention", "complete"] }, externalKey: { startsWith: "plan:" } });
    expect(body.tasks).toHaveLength(2);
    expect(body.nextOffset).toBe(6);
    expect(body.tasks[0].dueDate).toBe("2026-12-05T12:00:00.000Z");
  });

  it("rejects an unknown status filter", async () => {
    expect((await GET(req("GET", "/api/v1/tasks?status=done"))).status).toBe(400);
  });
});

describe("POST /api/v1/tasks", () => {
  it("creates a task with defaults and a date-only due date", async () => {
    db.task.findFirst.mockResolvedValue(null);
    db.task.create.mockResolvedValue(row({ status: "in-progress" }));
    const res = await POST(req("POST", "/api/v1/tasks", { title: "  Read chapter 7 ", externalKey: "plan:1", dueDate: "2026-12-05", description: "" }));
    expect(res.status).toBe(201);
    const data = db.task.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ title: "Read chapter 7", status: "in-progress", priority: 5, percentComplete: 0, externalKey: "plan:1", userId: "u1", description: null });
    expect(data.dueDate.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  });

  it("reports an existing externalKey as a duplicate instead of saving twice", async () => {
    db.task.findFirst.mockResolvedValue({ id: "t9", title: "Old" });
    const res = await POST(req("POST", "/api/v1/tasks", { title: "Again", externalKey: "plan:1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).duplicateOf).toEqual({ id: "t9", title: "Old" });
    expect(db.task.create).not.toHaveBeenCalled();
  });

  it("validates fields and JSON", async () => {
    expect((await POST(req("POST", "/api/v1/tasks", "{"))).status).toBe(400);
    const res = await POST(req("POST", "/api/v1/tasks", { title: "Ok title", status: "done", priority: 11 }));
    expect(res.status).toBe(400);
    expect((await res.json()).issues.map((i: { path: string }) => i.path).sort()).toEqual(["priority", "status"]);
    expect((await POST(req("POST", "/api/v1/tasks", { description: "no title" }))).status).toBe(400);
  });
});

describe("PATCH /api/v1/tasks/{id}", () => {
  const ctx = { params: Promise.resolve({ id: "t1" }) };
  it("changes only the sent fields; complete sets 100%", async () => {
    db.task.findFirst.mockResolvedValue({ id: "t1" });
    db.task.update.mockResolvedValue(row({ status: "complete", percentComplete: 100 }));
    const res = await PATCH(req("PATCH", "/api/v1/tasks/t1", { status: "complete" }), ctx);
    expect(res.status).toBe(200);
    expect(db.task.update.mock.calls[0][0]).toMatchObject({ where: { id: "t1", userId: "u1" }, data: { status: "complete", percentComplete: 100 } });
  });

  it("404s a task the caller doesn't own", async () => {
    db.task.findFirst.mockResolvedValue(null);
    expect((await PATCH(req("PATCH", "/api/v1/tasks/t1", { status: "complete" }), ctx)).status).toBe(404);
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("needs at least one field", async () => {
    expect((await PATCH(req("PATCH", "/api/v1/tasks/t1", {}), ctx)).status).toBe(400);
  });
});

describe("PUT /api/v1/tasks/batch", () => {
  it("creates new keys and updates existing ones in one transaction", async () => {
    db.task.findMany.mockResolvedValue([{ id: "t1", externalKey: "plan:1" }]);
    db.task.create.mockResolvedValue({ id: "t2" });
    const res = await PUT(req("PUT", "/api/v1/tasks/batch", { tasks: [
      { externalKey: "plan:1", status: "complete" },
      { externalKey: "plan:2", title: "Mock interview", status: "needs-attention", dueDate: "2026-12-06" },
    ] }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ created: 1, updated: 1 });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.task.update.mock.calls[0][0]).toMatchObject({ where: { id: "t1", userId: "u1" }, data: { status: "complete", percentComplete: 100 } });
    expect(db.task.create.mock.calls[0][0].data).toMatchObject({ title: "Mock interview", externalKey: "plan:2", status: "needs-attention", userId: "u1" });
  });

  it("needs a title for a new key and rejects repeated keys", async () => {
    db.task.findMany.mockResolvedValue([]);
    const res = await PUT(req("PUT", "/api/v1/tasks/batch", { tasks: [{ externalKey: "x", status: "complete" }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).issues[0].path).toBe("tasks.0.title");
    const dup = await PUT(req("PUT", "/api/v1/tasks/batch", { tasks: [{ externalKey: "x", title: "One A" }, { externalKey: "x", title: "One B" }] }));
    expect(dup.status).toBe(400);
  });

  it("caps a batch at 200 items", async () => {
    const tasks = Array.from({ length: 201 }, (_, i) => ({ externalKey: `k${i}`, title: `Task ${i}` }));
    expect((await PUT(req("PUT", "/api/v1/tasks/batch", { tasks }))).status).toBe(400);
  });
});
