// Callers append a fixed API path; a "?" or "#" would cancel it
export function aiBaseUrlProblem(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `Invalid URL: ${value}`;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "The URL must start with http:// or https://.";
  }
  if (/[?#]/.test(value)) return 'The URL cannot contain "?" or "#".';
  if (url.username || url.password) {
    return "The URL cannot contain a user name or password.";
  }
}

export const REDIRECTED = "The server redirected to another address. Save the final address instead.";
export const isRedirect = (res: Response) => res.status >= 300 && res.status < 400;

export function checkedAiBaseUrl(value: string): string {
  const problem = aiBaseUrlProblem(value);
  if (problem) throw new Error(problem);
  return value.replace(/\/+$/, "");
}
