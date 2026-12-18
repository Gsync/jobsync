import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { APP_CONSTANTS } from "@/lib/constants";
import { log } from "@/lib/telemetry";
import { resolveApiKey } from "@/lib/api-key-resolver";
import { aiBaseUrlProblem, checkedAiBaseUrl, isRedirect, REDIRECTED } from "@/lib/ai/baseUrl";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // The registry's default credential means Ollama always has a URL
    const baseUrl = (await resolveApiKey(session.user.id, "ollama"))!;
    const problem = aiBaseUrlProblem(baseUrl);
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 });
    }
    const response = await fetch(`${checkedAiBaseUrl(baseUrl)}/api/tags`, {
      redirect: "manual",
      signal: AbortSignal.timeout(APP_CONSTANTS.AI_OLLAMA_LIST_TIMEOUT_MS),
    });

    if (isRedirect(response)) {
      return NextResponse.json({ error: REDIRECTED }, { status: 400 });
    }
    if (!response.ok) {
      return NextResponse.json(
        { error: "Failed to fetch Ollama models" },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    log.warn("Ollama tags unreachable", {
      provider: "ollama",
      error: String(error),
    });
    return NextResponse.json(
      { error: "Cannot connect to Ollama service" },
      { status: 502 },
    );
  }
}
