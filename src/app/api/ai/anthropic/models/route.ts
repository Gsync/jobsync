import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { resolveApiKey } from "@/lib/api-key-resolver";
import { fetchAnthropicModels } from "@/lib/ai/provider-registry.server";
import { log } from "@/lib/telemetry";

export async function GET() {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const apiKey = await resolveApiKey(userId, "anthropic");
    if (!apiKey) {
      return NextResponse.json(
        { error: "Anthropic API key not configured" },
        { status: 500 },
      );
    }

    const response = await fetchAnthropicModels(apiKey);
    if (!response.ok) {
      return NextResponse.json(
        { error: "Failed to fetch Anthropic models" },
        { status: response.status },
      );
    }

    return NextResponse.json(await response.json());
  } catch (error) {
    log.error("Error fetching models", {
      provider: "anthropic",
      error: String(error),
    });
    return NextResponse.json(
      { error: "Failed to fetch Anthropic models" },
      { status: 500 },
    );
  }
}
