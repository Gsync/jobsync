// Fork addition (anishTPM): shared plumbing for the Tasks API routes (/api/v1/tasks…).
// Auth, rate limit and error shapes match POST /api/v1/jobs so clients branch on the same status codes.
import { authenticateApiV1 } from "@/lib/apiV1/auth";
import { checkMcpRateLimit } from "@/lib/mcp/rate-limit";
import type { ApiV1ErrorResponse, ApiV1Task } from "@/models/apiV1.schema";
import type { z } from "zod";

export const TASK_PATH = "/dashboard/tasks";

type Guard = { ok: true; userId: string } | { ok: false; response: Response };

// Every authenticated call counts once against the shared API + MCP budget (100 an hour).
export async function guard(req: Request): Promise<Guard> {
  const auth = await authenticateApiV1(req);
  if (!auth.ok) return auth;
  const limit = checkMcpRateLimit(auth.token.userId);
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(limit.resetIn / 1000));
    return {
      ok: false,
      response: Response.json(
        { error: "Rate limit exceeded", retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
      ),
    };
  }
  return { ok: true, userId: auth.token.userId };
}

export function invalid(issues: { path: string; message: string }[]): Response {
  return Response.json({ error: "Invalid request", issues }, { status: 400 });
}

export function zodIssues(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export function fail(error: string, status: number): Response {
  return Response.json({ error } satisfies ApiV1ErrorResponse, { status });
}

export async function readJson(req: Request): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await req.json() };
  } catch {
    return { ok: false };
  }
}

type TaskRow = {
  id: string; externalKey: string | null; title: string; description: string | null; status: string;
  priority: number; percentComplete: number; dueDate: Date | null; createdAt: Date; updatedAt: Date;
};

export const TASK_SELECT = {
  id: true, externalKey: true, title: true, description: true, status: true,
  priority: true, percentComplete: true, dueDate: true, createdAt: true, updatedAt: true,
} as const;

export function toApiTask(t: TaskRow): ApiV1Task {
  return {
    id: t.id,
    externalKey: t.externalKey,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    percentComplete: t.percentComplete,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

// Only the fields the caller sent change. Marking a task complete without a percentage sets it to 100.
export function changes(f: {
  title?: string; description?: string | null; status?: string; priority?: number; percentComplete?: number; dueDate?: Date | null;
}) {
  const data: Record<string, unknown> = {};
  for (const k of ["title", "description", "status", "priority", "percentComplete", "dueDate"] as const) {
    if (f[k] !== undefined) data[k] = f[k];
  }
  if (f.status === "complete" && f.percentComplete === undefined) data.percentComplete = 100;
  return data;
}
