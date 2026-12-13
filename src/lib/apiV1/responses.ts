import type { z } from "zod";
import type { SettingsSection } from "@/components/settings/SettingsSidebar";
import type {
  ApiV1Issue,
  ApiV1RateLimited,
  ApiV1ValidationError,
} from "@/models/apiV1.schema";

export const jobPath = (id: string) => `/dashboard/myjobs/${id}`;
export const resumePath = (id: string) => `/dashboard/profile/resume/${id}`;
export const PROFILE_PATH = "/dashboard/profile";
export const settingsPath = (tab: SettingsSection) => `/dashboard/settings?tab=${tab}`;

export function invalid(issues: ApiV1Issue[]): Response {
  return Response.json(
    { error: "Invalid request", issues } satisfies ApiV1ValidationError,
    { status: 400 },
  );
}

export function rateLimited(resetIn: number): Response {
  const retryAfterSeconds = Math.max(1, Math.ceil(resetIn / 1000));
  return Response.json(
    { error: "Rate limit exceeded", retryAfterSeconds } satisfies ApiV1RateLimited,
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

export async function readJson(
  req: Request,
): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await req.json() };
  } catch {
    return { ok: false };
  }
}

export function zodIssues(error: z.ZodError): ApiV1Issue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}
