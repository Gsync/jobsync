import { APICallError, RetryError } from "ai";
import { classifyAiError } from "@/lib/ai/classifyError";
import { MissingCredentialError } from "@/lib/ai/tools/errors";

const apiCallError = (
  statusCode: number,
  message = "Provider returned error",
  responseHeaders?: Record<string, string>,
) =>
  new APICallError({
    message,
    url: "https://api.example.com/v1/chat",
    requestBodyValues: {},
    statusCode,
    responseHeaders,
  });

const named = (name: string, message = "x") =>
  Object.assign(new Error(message), { name });

const retried = (lastError: unknown) =>
  new RetryError({
    message: "Failed after 3 attempts.",
    reason: "maxRetriesExceeded",
    errors: [lastError],
  });

describe("classifyAiError", () => {
  it.each([
    ["missingCredential", new MissingCredentialError("OpenAI")],
    ["timeout", named("TimeoutError")],
    ["aborted", named("AbortError")],
    ["aborted", new Error("This operation was aborted")],
    ["unreachable", new Error("fetch failed")],
    ["unreachable", new Error("connect ECONNREFUSED 127.0.0.1:11434")],
    ["contextExceeded", new Error("the request exceeds the available context size")],
    ["contextExceeded", apiCallError(400, "Your input exceeds the context window of this model. Please adjust your input and try again.")],
    ["contextExceeded", apiCallError(400, "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).")],
    ["rateLimited", apiCallError(429)],
    ["rateLimited", retried(apiCallError(429))],
    ["toolsUnsupported", apiCallError(404, "qwen does not support tools")],
    ["authRejected", apiCallError(401)],
    ["authRejected", apiCallError(403)],
    ["modelUnavailable", apiCallError(404, "model not found")],
    ["other", new Error("something else")],
    ["other", "a string"],
  ] as const)("classifies %s", (kind, error) => {
    expect(classifyAiError(error).kind).toBe(kind);
  });

  // Ollama's {"error": "..."} misses the provider's error schema
  it("reads a context error from the body when the message is the status text", () => {
    const ollama400 = new APICallError({
      message: "Bad Request",
      url: "http://localhost:11434/api/chat",
      requestBodyValues: {},
      statusCode: 400,
      responseBody: '{"error":"request (22025 tokens) exceeds the available context size (16384 tokens), try increasing it"}',
    });
    expect(classifyAiError(ollama400).kind).toBe("contextExceeded");
  });

  it("returns the status through a RetryError", () => {
    expect(classifyAiError(retried(apiCallError(429))).status).toBe(429);
  });

  it("returns the status even when a message check wins", () => {
    expect(classifyAiError(apiCallError(400, "exceeds the available context")))
      .toEqual({ kind: "contextExceeded", status: 400 });
  });

  it("passes on a whole-seconds Retry-After", () => {
    const error = apiCallError(429, "slow down", { "Retry-After": "7" });
    expect(classifyAiError(error).retryAfterSeconds).toBe(7);
  });

  it.each(["Wed, 21 Oct 2026 07:28:00 GMT", "abc"])(
    "ignores a Retry-After that is not whole seconds (%s)", (value) => {
      const error = apiCallError(429, "slow down", { "retry-after": value });
      expect(classifyAiError(error).retryAfterSeconds).toBeUndefined();
    },
  );
});
