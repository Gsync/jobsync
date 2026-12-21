import { randomBytes } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import bcrypt from "bcryptjs";
import JSZip from "jszip";
import db from "@/lib/db";
import { createUserWithDefaults } from "@/lib/accounts/createUser";
import { importBackup } from "@/lib/backup/import";
import { DEMO_AI_CALLS, DEMO_NOTIFICATIONS, resolveDaysAgo } from "../../../demo/events";
import { BCRYPT_ROUNDS } from "../../../scripts/accounts/password";
import { DEMO_USER } from "./mode";
import { daysToShift, shiftBackupData, type DemoMeta } from "./shiftDates";

const readDemoFile = (name: string) => readFile(path.join(process.cwd(), "demo", name), "utf8");

// Never saved or logged, so nobody can sign in as the demo user
async function createDemoUser(): Promise<string> {
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("base64"), BCRYPT_ROUNDS);
  const user = await db.$transaction((tx) =>
    createUserWithDefaults(tx, { ...DEMO_USER, passwordHash }),
  );
  return user.id;
}

async function buildShiftedBackup(now: Date): Promise<Buffer> {
  const meta: DemoMeta = JSON.parse(await readDemoFile("meta.json"));
  const data = JSON.parse(await readDemoFile("data.json"));
  const zip = new JSZip();
  zip.file("manifest.json", await readDemoFile("manifest.json"));
  zip.file("data.json", JSON.stringify(shiftBackupData(data, daysToShift(meta, now))));
  return zip.generateAsync({ type: "nodebuffer" });
}

async function automationIdsByName(userId: string): Promise<(name: string) => string> {
  const automations = await db.automation.findMany({
    where: { userId },
    select: { id: true, name: true },
  });
  return (name) => {
    const matches = automations.filter((automation) => automation.name === name);
    if (matches.length !== 1) {
      throw new Error(`The demo needs exactly one automation named "${name}", found ${matches.length}.`);
    }
    return matches[0].id;
  };
}

async function insertEvents(userId: string, now: Date): Promise<void> {
  const automationId = await automationIdsByName(userId);
  await db.notification.createMany({
    data: DEMO_NOTIFICATIONS.map((item) => {
      const occurredAt = resolveDaysAgo(item.at, now);
      return {
        userId,
        automationId: automationId(item.automation),
        kind: item.kind,
        boardToken: item.kind === "board" ? item.boardToken : null,
        payload: JSON.stringify(item.payload),
        occurredAt,
        createdAt: occurredAt,
        readAt: item.read ? occurredAt : null,
      };
    }),
  });
  await db.aiCall.createMany({
    data: DEMO_AI_CALLS.map(({ at, ...call }) => ({
      ...call,
      userId,
      startedAt: resolveDaysAgo(at, now),
    })),
  });
}

// Fills whatever DATABASE_URL names; only demo-setup.ts may start it
export async function runDemoSetup(now: Date = new Date()): Promise<void> {
  const userId = await createDemoUser();
  await importBackup(await buildShiftedBackup(now), userId, DEMO_USER.email, false);
  await insertEvents(userId, now);
}
