export const CHIP_MAX_WORDS = 4;
export const CHIP_MAX_CHARS = 32;

// A lone "&" or "/" is not a word
function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function chipsFit(items: readonly { text: string }[]): boolean {
  if (items.length === 0) return false;
  return items.every(
    (i) => wordCount(i.text) <= CHIP_MAX_WORDS && i.text.length <= CHIP_MAX_CHARS,
  );
}
