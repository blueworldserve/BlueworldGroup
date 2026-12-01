const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** 5 -> "Five", 12 -> "12". */
export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** 5 -> "Five brands", 1 -> "One brand". */
export function brandsPhrase(n: number): string {
  return `${countWord(n)} ${n === 1 ? "brand" : "brands"}`;
}
