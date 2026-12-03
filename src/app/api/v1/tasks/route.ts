// Fork addition (anishTPM): GET lists your tasks, POST adds one. See wiki/api.md → Tasks API.
import prisma from "@/lib/db";
import { log } from "@/lib/telemetry";
import { ApiV1CreateTaskSchema, ApiV1ListTasksSchema } from "@/models/apiV1.schema";
import { changes, fail, guard, invalid, readJson, TASK_PATH, TASK_SELECT, toApiTask, zodIssues } from "@/lib/apiV1/tasks";

export async function GET(req: Request): Promise<Response> {
  try {
    const g = await guard(req);
    if (!g.ok) return g.response;
    const params = Object.fromEntries(new URL(req.url).searchParams);
    const parsed = ApiV1ListTasksSchema.safeParse(params);
    if (!parsed.success) return invalid(zodIssues(parsed.error));
    const { status, externalKeyPrefix, limit, offset } = parsed.data;
    const rows = await prisma.task.findMany({
      where: {
        userId: g.userId,
        ...(status && { status: { in: status } }),
        ...(externalKeyPrefix && { externalKey: { startsWith: externalKeyPrefix } }),
      },
      select: TASK_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: offset,
      take: limit + 1, // one extra row tells us whether another page exists
    });
    return Response.json({
      tasks: rows.slice(0, limit).map(toApiTask),
      nextOffset: rows.length > limit ? offset + limit : null,
    });
  } catch (error) {
    log.error("[API v1] list tasks failed", { error: String(error) });
    return fail("Failed to list tasks", 500);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const g = await guard(req);
    if (!g.ok) return g.response;
    const json = await readJson(req);
    if (!json.ok) return invalid([{ path: "", message: "Body must be valid JSON" }]);
    const parsed = ApiV1CreateTaskSchema.safeParse(json.body);
    if (!parsed.success) return invalid(zodIssues(parsed.error));
    const { externalKey, ...f } = parsed.data;
    if (!f.title) return invalid([{ path: "title", message: "title is required" }]);

    if (externalKey) {
      const existing = await prisma.task.findFirst({ where: { userId: g.userId, externalKey }, select: { id: true, title: true } });
      if (existing) {
        return Response.json({ created: false, duplicateOf: existing, taskPath: TASK_PATH }, { status: 409 });
      }
    }
    const task = await prisma.task.create({
      data: { status: "in-progress", priority: 5, percentComplete: 0, ...changes(f), title: f.title, externalKey: externalKey ?? null, userId: g.userId },
      select: TASK_SELECT,
    });
    return Response.json({ created: true, task: toApiTask(task), taskPath: TASK_PATH }, { status: 201 });
  } catch (error) {
    log.error("[API v1] add task failed", { error: String(error) });
    return fail("Failed to save task", 500);
  }
}
