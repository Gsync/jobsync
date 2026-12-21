import type { Session } from "next-auth";
import { DEMO_USER } from "./mode";

const SESSION_MS = 24 * 60 * 60 * 1000;

export async function demoAuth(): Promise<Session> {
  const id = process.env.DEMO_USER_ID;
  if (!id) throw new Error("DEMO_USER_ID is not set");
  return {
    user: { id, ...DEMO_USER },
    expires: new Date(Date.now() + SESSION_MS).toISOString(),
  };
}
