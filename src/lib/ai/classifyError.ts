import { APICallError, RetryError } from "ai";
import { MissingCredentialError } from "./tools/errors";

export type AiErrorKind =
  | "aborted"
  | "timeout"
  | "missingCredential"
  | "unreachable"
  | "rateLimited"
  | "authRejected"
  | "modelUnavailable"
  | "contextExceeded"
  | "toolsUnsupported"
  | "other";

export type AiErrorClass = {
  kind: AiErrorKind;
  status?: number;
  retryAfterSeconds?: number;
};

const UNREACHABLE_RE = /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i;
const CONTEXT_RE =
  /context length|context size|context window|maximum number of tokens|exceeds the available context|tokens to keep/i;
// OpenRouter phrases this as a 404 from its tool-compatibility routing step
const TOOLS_RE =
  /does not support tools|no endpoints found that support tool|tool (use|calling) (is )?not supported|no tools support/i;

// A retryable status arrives wrapped: the SDK exhausts its retries and throws
// a RetryError whose lastError carries the provider's status code.
function apiCallErrorOf(error: unknown): APICallError | undefined {
  if (RetryError.isInstance?.(error)) return apiCallErrorOf(error.lastError);
  if (APICallError.isInstance?.(error)) return error;
  return undefined;
}

function retryAfterOf(error: APICallError | undefined): number | undefined {
  const headers = error?.responseHeaders ?? {};
  const key = Object.keys(headers).find((k) => k.toLowerCase() === "retry-after");
  const value = key ? headers[key].trim() : "";
  return /^\d+$/.test(value) ? Number(value) : undefined;
}

function kindOf(error: unknown, apiError: APICallError | undefined): AiErrorKind {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const status = apiError?.statusCode;
  const name = error instanceof Error ? error.name : "";

  if (error instanceof MissingCredentialError) return "missingCredential";
  if (name === "TimeoutError") return "timeout";
  if (name === "AbortError" || /aborted|abort signal/i.test(message)) return "aborted";
  if (UNREACHABLE_RE.test(message)) return "unreachable";
  // Ollama's {"error": "..."} misses the provider schema: message is "Bad Request"
  if (CONTEXT_RE.test(`${message}\n${apiError?.responseBody ?? ""}`)) return "contextExceeded";
  if (status === 429) return "rateLimited";
  if (TOOLS_RE.test(message)) return "toolsUnsupported";
  if (status === 401 || status === 403) return "authRejected";
  if (status === 404) return "modelUnavailable";
  return "other";
}

/** First match wins; callers map the kind to their own wording. */
export function classifyAiError(error: unknown): AiErrorClass {
  const apiError = apiCallErrorOf(error);
  const status = apiError?.statusCode;
  const retryAfterSeconds = retryAfterOf(apiError);
  return {
    kind: kindOf(error, apiError),
    ...(status !== undefined && { status }),
    ...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
  };
}
