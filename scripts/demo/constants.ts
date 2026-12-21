export const DEMO_USER = {
  name: "Demo User",
  email: "demo@example.com",
} as const;

export const DEMO_READ_ONLY_MESSAGE = "Changes aren't saved in the demo.";
export const DEMO_UNAVAILABLE_MESSAGE = "Not available in the demo.";

// Fixed on purpose: an address in a setting could point at a real database
export const DEMO_DB = {
  host: "127.0.0.1",
  port: 5432,
  name: "jobsync_demo",
  ownerRole: "postgres",
  readerRole: "jobsync_demo_reader",
} as const;

export function demoDatabaseUrl(role: "owner" | "reader", password: string): string {
  const user = role === "owner" ? DEMO_DB.ownerRole : DEMO_DB.readerRole;
  return `postgres://${user}:${encodeURIComponent(password)}@${DEMO_DB.host}:${DEMO_DB.port}/${DEMO_DB.name}`;
}
