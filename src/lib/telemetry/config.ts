// Read once, at module load. That is what makes "disabled" genuinely free:
// startSpan and log return immediately, no queue exists, fetch is never
// referenced. Nothing else in the app reads process.env for telemetry.

function parseHeaders(raw: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of (raw ?? "").split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    // First "=" only: an Authorization value is base64 and carries its own.
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    headers[trimmed.slice(0, separator).trim()] = trimmed
      .slice(separator + 1)
      .trim();
  }
  return headers;
}

function readEndpoint(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

const otlpEndpoint = readEndpoint(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);
const phoenixEndpoint = readEndpoint(process.env.PHOENIX_COLLECTOR_ENDPOINT);

export const OPENOBSERVE_ENABLED = otlpEndpoint.length > 0;
export const METRICS_ENABLED = OPENOBSERVE_ENABLED && process.env.OTEL_METRICS_ENABLED === "true";
export const METRICS_URL = METRICS_ENABLED ? `${otlpEndpoint}/v1/metrics` : "";
export const PHOENIX_ENABLED = phoenixEndpoint.length > 0;
export const TELEMETRY_ENABLED = OPENOBSERVE_ENABLED || PHOENIX_ENABLED;

// Two independent stages: content capture has no effect without an endpoint.
export const CAPTURE_CONTENT =
  TELEMETRY_ENABLED && process.env.OTEL_CAPTURE_CONTENT === "true";

export const SERVICE_NAME = process.env.OTEL_SERVICE_NAME || "jobsync";

// The base/suffix split is the OTel convention, and is what keeps the backend
// swappable for Seq, Tempo or SigNoz by changing one URL.
export const TRACES_URL = OPENOBSERVE_ENABLED ? `${otlpEndpoint}/v1/traces` : "";
export const LOGS_URL = OPENOBSERVE_ENABLED ? `${otlpEndpoint}/v1/logs` : "";

// Phoenix forbids these three characters in a project name, encoded or not.
const phoenixProject = encodeURIComponent(SERVICE_NAME.replace(/[/?#]/g, "-"));

export const PHOENIX_URL = PHOENIX_ENABLED
  ? `${phoenixEndpoint}/v1/projects/${phoenixProject}/spans`
  : "";

const phoenixKey = (process.env.PHOENIX_API_KEY ?? "").trim();

export const PHOENIX_HEADERS: Record<string, string> = phoenixKey
  ? { Authorization: `Bearer ${phoenixKey}` }
  : {};

export const OTLP_HEADERS = parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS);
