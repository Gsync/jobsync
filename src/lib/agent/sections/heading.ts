export function normalizeHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[\s:.!?—–-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}
