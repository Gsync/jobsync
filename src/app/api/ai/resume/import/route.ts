import "server-only";

import { auth } from "@/auth";
import { NextRequest, NextResponse } from "next/server";
import { streamText, Output } from "ai";
import path from "path";
import fs from "fs";
import { getModel } from "@/lib/ai/providers";
import { checkRateLimit } from "@/lib/ai/rate-limiter";
import { preprocessText } from "@/lib/ai";
import { extractText } from "@/lib/ai/import/extract-text";
import { ResumeImportSchema } from "@/models/resumeImport.schema";
import { AiModel } from "@/models/ai.model";
import prisma from "@/lib/db";
import { APP_CONSTANTS, TEMPERATURES } from "@/lib/constants";
import { isResumeFilePath } from "@/lib/resumeFiles";
import {
  RESUME_IMPORT_SYSTEM_PROMPT,
  buildResumeImportPrompt,
} from "@/lib/ai/prompts/resume-import";
import {
  contentAttrs,
  genAiRequestAttrs,
  genAiResponseAttrs,
  inputSizeAttrs,
  log,
  runInSpan,
  startSpan,
  SURFACES,
} from "@/lib/telemetry";
import { startAiCall } from "@/lib/aiUsage/tracker";

export const POST = async (req: NextRequest) => {
  const session = await auth();
  const userId = session?.user?.id;

  if (!session || !userId) {
    return NextResponse.json({ message: "Not Authenticated" }, { status: 401 });
  }

  const rateLimit = checkRateLimit(userId);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded. Try again in ${Math.ceil(rateLimit.resetIn / 1000)} seconds.`,
      },
      { status: 429 },
    );
  }

  let body: { resumeId: string; selectedModel: AiModel };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }
  const { resumeId, selectedModel } = body;

  if (!resumeId || !selectedModel?.provider || !selectedModel?.model) {
    return NextResponse.json(
      { error: "resumeId, provider, and model are required" },
      { status: 400 },
    );
  }

  // Look up the file scoped to this user — never trust client-supplied paths
  const resume = await prisma.resume.findUnique({
    where: { id: resumeId, profile: { userId } },
    select: { File: { select: { filePath: true } } },
  });

  if (!resume?.File?.filePath) {
    return NextResponse.json(
      { error: "No file attached to this resume. Please re-attach the file." },
      { status: 400 },
    );
  }

  // UPLOADS_DIR also holds backups, and dev.db on older installs
  if (!isResumeFilePath(resume.File.filePath)) {
    return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  }
  const resolvedPath = path.resolve(resume.File.filePath);

  if (!fs.existsSync(resolvedPath)) {
    return NextResponse.json(
      { error: "File not found on disk. Please re-attach the file." },
      { status: 400 },
    );
  }

  const buf = fs.readFileSync(resolvedPath);

  const extractResult = await extractText(buf);
  if (!extractResult.success) {
    return NextResponse.json(
      { error: extractResult.error.message, code: extractResult.error.code },
      { status: 422 },
    );
  }

  const { text, truncated } = extractResult.data;

  const preprocessResult = await preprocessText(text);
  if (!preprocessResult.success) {
    return NextResponse.json(
      {
        error: preprocessResult.error.message,
        code: preprocessResult.error.code,
      },
      { status: 422 },
    );
  }

  try {
    const model = await getModel(
      selectedModel.provider,
      selectedModel.model,
      userId,
    );

    const controller = new AbortController();
    // A named reason is what tells "timed out" from "client went away".
    const timer = setTimeout(
      () => controller.abort(new DOMException("Resume import timed out", "TimeoutError")),
      APP_CONSTANTS.AI_RESUME_IMPORT_TIMEOUT_MS,
    );

    // Stop generation if the client disconnects (navigates away, closes tab,
    // or aborts the fetch) — otherwise the model keeps running in the
    // background until it finishes or hits the timeout.
    req.signal.addEventListener("abort", () => controller.abort());

    // Only onError carries the provider's message — the error thrown from
    // partialOutputStream is a generic "No output generated".
    let streamErrorMessage: string | undefined;

    const importSpan = startSpan("resume.import", {
      ...genAiRequestAttrs({
        provider: selectedModel.provider,
        model: selectedModel.model,
        temperature: TEMPERATURES.SCORING,
        numCtx: APP_CONSTANTS.AI_OLLAMA_NUM_CTX,
        surface: SURFACES.RESUME_IMPORT,
        system: RESUME_IMPORT_SYSTEM_PROMPT,
        prompt: preprocessResult.data.normalizedText,
      }),
      ...inputSizeAttrs({
        resumeChars: preprocessResult.data.normalizedText.length,
        // The flag extract-text.ts already computes at its 50,000-char and
        // 5-page limits — did the model see the whole document?
        truncated,
      }),
      "jobsync.user_id": userId,
      "jobsync.resume_id": resumeId,
    });

    const importUsage = startAiCall({
      userId,
      feature: "resume_import",
      provider: selectedModel.provider,
      model: selectedModel.model,
      numCtx: APP_CONSTANTS.AI_OLLAMA_NUM_CTX,
    });

    const result = runInSpan(importSpan, () =>
      streamText({
        model,
        output: Output.object({ schema: ResumeImportSchema }),
        instructions: RESUME_IMPORT_SYSTEM_PROMPT,
        prompt: buildResumeImportPrompt(preprocessResult.data.normalizedText),
        temperature: TEMPERATURES.SCORING,
        abortSignal: controller.signal,
        providerOptions: {
          // Ollama ignores the top-level temperature the provider sends
          ollama: { options: { num_ctx: APP_CONSTANTS.AI_OLLAMA_NUM_CTX, temperature: TEMPERATURES.SCORING } },
          // OpenAI, OpenRouter and OpenAI-compatible default to strict
          // json_schema, which rejects any object whose `required` omits a key
          // — this schema is optional-by-design throughout. Non-strict passes
          // it as guidance.
          openai: { strictJsonSchema: false },
          openaiCompatible: { strictJsonSchema: false, chat_template_kwargs: { enable_thinking: false } },
        },
        onEnd: ({ usage, finishReason, text }) => {
          clearTimeout(timer);
          void importUsage.finish({ usage, finishReason });
          importSpan.end({
            ...genAiResponseAttrs({ usage, finishReason }),
            ...contentAttrs({ output: text }),
          });
        },
        onError: ({ error }) => {
          clearTimeout(timer);
          void importUsage.finish({ error, abortedBy: controller.signal });
          log.error("Resume import stream error", { error: String(error) });
          streamErrorMessage = error instanceof Error ? error.message : undefined;
          importSpan.setError(error);
          importSpan.end();
        },
        onAbort: () => {
          clearTimeout(timer);
          void importUsage.finish({ abortedBy: controller.signal });
          // An abort ends the stream without an error, so name the deadline.
          if (controller.signal.reason?.name === "TimeoutError") {
            streamErrorMessage = `AI request timed out after ${APP_CONSTANTS.AI_RESUME_IMPORT_TIMEOUT_MS / 1000} seconds. Please try again.`;
            importSpan.setError(controller.signal.reason);
          }
          importSpan.end();
        },
      }),
    );

    // Stream partialOutputStream (not textStream): the SDK parses the model's
    // output regardless of whether the provider used json or tool-call mode, so
    // this is non-empty even when textStream is. Each value is a full snapshot
    // of the object so far — emit as NDJSON so the client reads the latest
    // complete line. Truncation is known pre-generation, so it rides a header.
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const partial of result.partialOutputStream) {
            importUsage.markFirstToken();
            controller.enqueue(encoder.encode(JSON.stringify(partial) + "\n"));
          }
        } catch (err) {
          // Abort/network errors: close cleanly so the client salvages the
          // last complete snapshot. onError already logged it.
          log.error("Resume import stream interrupted", {
            error: String(err),
          });
        } finally {
          // The 200 and headers are committed before the provider is called,
          // so a failure can only reach the client in-band as a final line.
          if (streamErrorMessage) {
            controller.enqueue(
              encoder.encode(
                JSON.stringify({ __error: streamErrorMessage }) + "\n",
              ),
            );
          }
          controller.close();
        }
      },
      cancel() {
        // Reader released (client gone) — abort the in-flight generation.
        clearTimeout(timer);
        controller.abort();
      },
    });

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "x-resume-import-truncated": String(truncated),
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI request failed";

    if (message.includes("fetch failed") || message.includes("ECONNREFUSED")) {
      return NextResponse.json(
        {
          error: `Cannot connect to AI service. Please ensure the service is running.`,
        },
        { status: 503 },
      );
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
};
