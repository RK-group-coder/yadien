/** Label-only matching: never treats a typed query as a new option value. */
export function normalizeSearch(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
}
function oneEditAway(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}
export function searchScore(label: string, query: string): number {
  const text = normalizeSearch(label), needle = normalizeSearch(query);
  if (!needle) return 0;
  if (text === needle) return 0;
  if (text.startsWith(needle)) return 1;
  if (text.includes(needle)) return 2;
  const terms = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean);
  if (terms.length > 1 && terms.every((term) => text.includes(term))) return 3;
  let index = 0;
  for (const char of text) if (char === needle[index]) index++;
  if (index === needle.length) return 4;
  // Typo tolerance is limited to Latin words, not phone numbers or short Chinese names.
  if (/^[a-z]{4,}$/.test(needle) && label.toLowerCase().split(/[^a-z]+/).some((word) => oneEditAway(word, needle))) return 5;
  return Infinity;
}
