// Table search: every word typed has to appear somewhere in the row's text,
// in any order ("lampu rs" finds a lampu request for an RS project).
export function matchesSearch(query: string, fields: (string | null | undefined)[]): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fields.filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}
