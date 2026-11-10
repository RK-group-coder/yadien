export function normalizeBranchName(name: string | null | undefined, fallback = ''): string {
  if (!name) return fallback;
  const cleaned = name.replace(/信義館/g, '').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}
