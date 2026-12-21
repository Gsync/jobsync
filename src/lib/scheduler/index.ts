import cron, { ScheduledTask } from "node-cron";
import { SCHEDULER_CONSTANTS } from "@/lib/constants";
import db from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { runAutomation, AutomationAlreadyRunningError } from "@/lib/scraper";
import { calculateNextRunAt } from "@/lib/scraper/schedule";
import { ATS_BOARDS, type JobBoard } from "@/models/automation.model";
import { countAutomationRun, countInterruptedRun, liveRunsAtCleanupStart, log } from "@/lib/telemetry";
import { pruneNotifications } from "@/lib/notifications/prune";
import { pruneAiCalls } from "@/lib/aiUsage/prune";
import { isDemoMode } from "@/lib/demo/mode";

let scheduledTask: ScheduledTask | null = null;
let pruneTask: ScheduledTask | null = null;

// Both prunes log and swallow their own errors.
async function runPrunes() {
  const now = new Date();
  await pruneNotifications(now);
  await pruneAiCalls(now);
}

async function runDueAutomations() {
  const now = new Date();
  log.info("[Scheduler] Checking for due automations", {
    "scheduler.checked_at": now.toISOString(),
  });

  try {
    const dueAutomations = await db.automation.findMany({
      where: {
        status: "active",
        nextRunAt: { lte: now },
        // Rows left on a retired board never fire; the UI offers only delete.
        jobBoard: { in: ATS_BOARDS },
      },
      include: {
        resume: true,
      },
    });

    if (dueAutomations.length === 0) {
      log.info("[Scheduler] No automations due to run");
      return;
    }

    log.info("[Scheduler] Found automations to run", {
      "scheduler.due_count": dueAutomations.length,
    });

    for (const automation of dueAutomations) {
      if (!automation.resume) {
        log.info("[Scheduler] Skipping automation - no resume", {
          "automation.id": automation.id,
          "automation.name": automation.name,
        });
        await db.automationRun.create({
          data: {
            automationId: automation.id,
            status: "failed",
            errorMessage: "resume_missing",
            completedAt: new Date(),
          },
        });
        countAutomationRun("failed");
        continue;
      }

      // Skip if a run (manual or scheduled) is already in flight for this
      // automation. Logger/cancel state is keyed by automationId, so overlapping
      // runs would clobber each other.
      const activeRun = await db.automationRun.findFirst({
        where: {
          automationId: automation.id,
          status: { in: ["running", "cancelling"] },
        },
        select: { id: true },
      });
      if (activeRun) {
        log.info("[Scheduler] Skipping automation - run already in progress", {
          "automation.id": automation.id,
          "automation.name": automation.name,
        });
        continue;
      }

      try {
        log.info("[Scheduler] Running automation", {
          "automation.id": automation.id,
          "automation.name": automation.name,
        });
        const result = await runAutomation({
          id: automation.id,
          userId: automation.userId,
          name: automation.name,
          jobBoard: automation.jobBoard as JobBoard,
          keywords: automation.keywords,
          location: automation.location,
          sourceConfig: automation.sourceConfig,
          resumeId: automation.resumeId,
          matchThreshold: automation.matchThreshold,
          scheduleHour: automation.scheduleHour,
          nextRunAt: automation.nextRunAt,
          lastRunAt: automation.lastRunAt,
          status: automation.status as "active" | "paused",
          createdAt: automation.createdAt,
          updatedAt: automation.updatedAt,
        });
        log.info("[Scheduler] Automation completed", {
          "automation.id": automation.id,
          "automation.name": automation.name,
          "run.status": result.status,
          "run.jobs_saved": result.jobsSaved,
        });
      } catch (error) {
        if (error instanceof AutomationAlreadyRunningError) {
          log.info("[Scheduler] Skipping automation - run already in progress", {
            "automation.id": automation.id,
            "automation.name": automation.name,
          });
          continue;
        }
        const message = error instanceof Error ? error.message : "Unknown error";
        log.error("[Scheduler] Automation failed", {
          "automation.id": automation.id,
          "automation.name": automation.name,
          error: message,
        });
      }
    }
  } catch (error) {
    log.error("[Scheduler] Error running due automations", {
      error: String(error),
    });
  }
}

export function startScheduler() {
  if (!SCHEDULER_CONSTANTS.ENABLED) {
    log.info("[Scheduler] Disabled via SCHEDULER_CONSTANTS.ENABLED");
    return;
  }

  if (scheduledTask) {
    log.info("[Scheduler] Already running");
    return;
  }

  const cronExpression = SCHEDULER_CONSTANTS.CRON_EXPRESSION;

  if (!cron.validate(cronExpression)) {
    log.error("[Scheduler] Invalid cron expression", {
      "scheduler.cron": cronExpression,
    });
    return;
  }

  log.info("[Scheduler] Starting", { "scheduler.cron": cronExpression });

  scheduledTask = cron.schedule(cronExpression, runDueAutomations, {
    timezone: process.env.TZ || "UTC",
  });
  pruneTask = cron.schedule(
    SCHEDULER_CONSTANTS.PRUNE_CRON_EXPRESSION,
    runPrunes,
    { timezone: process.env.TZ || "UTC" },
  );

  log.info("[Scheduler] Started successfully");
}

export function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
    pruneTask?.stop();
    pruneTask = null;
    log.info("[Scheduler] Stopped");
  }
}

export function isSchedulerRunning(): boolean {
  return scheduledTask !== null;
}

async function markRunsInterrupted(
  where: Prisma.AutomationRunWhereInput,
): Promise<number> {
  const liveAtStart = liveRunsAtCleanupStart();
  const rows = await db.automationRun.updateManyAndReturn({
    select: { id: true },
    where,
    data: {
      status: "failed",
      errorMessage: "interrupted",
      completedAt: new Date(),
    },
  });
  for (const { id } of rows) countInterruptedRun(id, liveAtStart);
  return rows.length;
}

// Marks any run stuck in "running" past the stale cutoff as failed. A hard kill
// mid-run (deploy/OOM/crash) leaves the run row in "running" forever otherwise.
export async function reapStaleRuns(): Promise<number> {
  const cutoff = new Date(Date.now() - SCHEDULER_CONSTANTS.STALE_RUN_TIMEOUT_MS);
  try {
    const count = await markRunsInterrupted({
      status: "running",
      startedAt: { lt: cutoff },
    });
    if (count > 0) {
      log.info("[Scheduler] Reaped stale running runs", {
        "scheduler.reaped_count": count,
      });
    }
    return count;
  } catch (error) {
    log.error("[Scheduler] Failed to reap stale runs", {
      error: String(error),
    });
    return 0;
  }
}

// Startup only: nothing is working yet, so every unfinished run was cut off.
// Assumes one app copy per database.
export async function clearInterruptedRuns(): Promise<number> {
  if (isDemoMode()) return 0;
  const unfinished = { status: { in: ["running", "cancelling"] } };
  try {
    const due = await db.automation.findMany({
      where: { nextRunAt: { lte: new Date() }, runs: { some: unfinished } },
      select: { id: true, scheduleHour: true },
    });
    // Moved first: a run that crashes the app must not start again each hour.
    for (const { id, scheduleHour } of due) {
      await db.automation.update({
        where: { id },
        data: { nextRunAt: calculateNextRunAt(scheduleHour) },
      });
    }
    const count = await markRunsInterrupted(unfinished);
    if (count > 0) {
      log.info("[Scheduler] Cleared interrupted runs", {
        "scheduler.interrupted_count": count,
      });
    }
    return count;
  } catch (error) {
    log.error("[Scheduler] Failed to clear interrupted runs", {
      error: String(error),
    });
    return 0;
  }
}

// Starts or stops the scheduler based on whether active automations exist
export async function syncSchedulerState() {
  if (isDemoMode()) return;
  await reapStaleRuns();
  const activeCount = await db.automation.count({ where: { status: "active" } });
  if (activeCount > 0) {
    startScheduler();
  } else {
    stopScheduler();
  }
}
