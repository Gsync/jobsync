export type Env = Record<string, string | undefined>;

// A list, so nothing else in the container's environment reaches a child
const PASSED_ON = [
  "PATH",
  "HOME",
  "TZ",
  "NODE_ENV",
  "NEXT_TELEMETRY_DISABLED",
  "AUTH_SECRET",
  "ENCRYPTION_KEY",
];

export function childEnv(env: Env): Record<string, string> {
  return Object.fromEntries(
    PASSED_ON.flatMap((name) => {
      const value = env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

export function requireSettings<Name extends string>(env: Env, names: Name[]): Record<Name, string> {
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length > 0) throw new Error(`Demo mode needs these settings: ${missing.join(", ")}.`);
  return Object.fromEntries(names.map((name) => [name, env[name]])) as Record<Name, string>;
}
