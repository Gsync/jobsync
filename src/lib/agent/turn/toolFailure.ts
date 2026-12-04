type ToolOutput = {
  validationError?: string;
  error?: string;
  saveError?: string;
  status?: string;
  reason?: string;
  items?: unknown;
};

const FAILED_STATUSES = ["generation_failed", "unreadable"];

function unsavedQuestions(items: unknown): string | undefined {
  if (!Array.isArray(items)) return undefined;
  const unsaved = items.filter((item) => item.status === "failed" || item.status === "invalid");
  if (unsaved.length === 0) return undefined;
  return `${unsaved.length} of ${items.length} questions were not saved`;
}

// Tools return most failures as a result, so a span needs them read back
export function toolFailure(output: unknown): string | undefined {
  if (typeof output !== "object" || output === null) return undefined;
  const { validationError, error, saveError, status, reason, items } = output as ToolOutput;
  const message = validationError ?? error ?? saveError;
  if (message !== undefined) return message;
  if (status !== undefined && FAILED_STATUSES.includes(status)) return reason;
  return unsavedQuestions(items);
}
