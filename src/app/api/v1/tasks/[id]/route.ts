// Fork addition (anishTPM): PATCH changes one of your tasks by its JobSync id. Only the fields you send change.
import prisma from "@/lib/db";
import { log } from "@/lib/telemetry";
import { ApiV1UpdateTaskSchema } from "@/models/apiV1.schema";
import { changes, fail, guard, invalid, readJson, TASK_PATH, TASK_SELECT, toApiTask, zodIssues } from "@/lib/apiV1/tasks";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const g = await guard(req);
    if (!g.ok) return g.response;
    const { id } = await ctx.params;
    const json = await readJson(req);
    if (!json.ok) return invalid([{ path: "", message: "Body must be valid JSON" }]);
    const parsed = ApiV1UpdateTaskSchema.safeParse(json.body);
    if (!parsed.success) return invalid(zodIssues(parsed.error));

    const owned = await prisma.task.findFirst({ where: { id, userId: g.userId }, select: { id: true } });
    if (!owned) return fail("Task not found", 404);
    const task = await prisma.task.update({ where: { id, userId: g.userId }, data: changes(parsed.data), select: TASK_SELECT });
    return Response.json({ task: toApiTask(task), taskPath: TASK_PATH });
  } catch (error) {
    log.error("[API v1] update task failed", { error: String(error) });
    return fail("Failed to update task", 500);
  }
}
