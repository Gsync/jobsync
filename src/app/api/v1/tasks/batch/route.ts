// Fork addition (anishTPM): PUT creates or updates up to 200 tasks by your externalKey, all or nothing,
// and counts once against the rate limit. Built for syncing a plan from another tool.
import prisma from "@/lib/db";
import { log } from "@/lib/telemetry";
import { ApiV1BatchTasksSchema } from "@/models/apiV1.schema";
import { changes, fail, guard, invalid, readJson, TASK_PATH } from "@/lib/apiV1/tasks";

export async function PUT(req: Request): Promise<Response> {
  try {
    const g = await guard(req);
    if (!g.ok) return g.response;
    const json = await readJson(req);
    if (!json.ok) return invalid([{ path: "", message: "Body must be valid JSON" }]);
    const parsed = ApiV1BatchTasksSchema.safeParse(json.body);
    if (!parsed.success) return invalid(parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    const items = parsed.data.tasks;

    const existing = await prisma.task.findMany({
      where: { userId: g.userId, externalKey: { in: items.map((t) => t.externalKey) } },
      select: { id: true, externalKey: true },
    });
    const idOf = new Map(existing.map((t) => [t.externalKey, t.id]));
    const missingTitle = items.findIndex((t) => !idOf.has(t.externalKey) && !t.title);
    if (missingTitle >= 0) return invalid([{ path: `tasks.${missingTitle}.title`, message: "title is required for a new task" }]);

    const results = await prisma.$transaction(async (tx) => {
      const out: { externalKey: string; id: string; action: "created" | "updated" }[] = [];
      for (const { externalKey, ...f } of items) {
        const id = idOf.get(externalKey);
        if (id) {
          await tx.task.update({ where: { id, userId: g.userId }, data: changes(f) });
          out.push({ externalKey, id, action: "updated" });
        } else {
          const t = await tx.task.create({
            data: { status: "in-progress", priority: 5, percentComplete: 0, ...changes(f), title: f.title!, externalKey, userId: g.userId },
            select: { id: true },
          });
          out.push({ externalKey, id: t.id, action: "created" });
        }
      }
      return out;
    });
    return Response.json({
      created: results.filter((r) => r.action === "created").length,
      updated: results.filter((r) => r.action === "updated").length,
      results,
      taskPath: TASK_PATH,
    });
  } catch (error) {
    log.error("[API v1] batch tasks failed", { error: String(error) });
    return fail("Failed to save tasks", 500);
  }
}
