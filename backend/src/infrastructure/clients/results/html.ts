// Small, regex-based HTML helpers. The results pages are simple server-rendered HTML, and
// targeted regexes keep parsing well under the Workers free plan's 10 ms CPU budget.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const hex = entity[1] === 'x' || entity[1] === 'X';
      const code = hex ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Visible text of an HTML fragment, with whitespace collapsed. */
export function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every <table> whose class attribute contains className (or every table). Tables aren't nested here. */
export function findTables(html: string, className?: string): string[] {
  const pattern = className
    ? new RegExp(`<table[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>[\\s\\S]*?</table>`, 'gi')
    : /<table[\s\S]*?<\/table>/gi;
  return html.match(pattern) ?? [];
}

/** The text of each cell, row by row. */
export function tableRows(tableHtml: string): string[][] {
  const rows = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  return rows.map((row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => textOf(m[1] ?? '')));
}

/** "7,485,516,500" → 7485516500. null for anything that isn't a whole number. */
export function parseGroupedInt(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}(,\d{3})+$|^\d+$/.test(trimmed)) return null;
  return Number(trimmed.replace(/,/g, ''));
}

/** The first `limit` capture groups of a global regex, as strings. */
export function firstCaptures(html: string, pattern: RegExp, limit: number): string[] {
  const out: string[] = [];
  for (const match of html.matchAll(pattern)) {
    out.push(match[1] ?? '');
    if (out.length === limit) break;
  }
  return out;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/** ("Dec", "10", "2026") → "2026-12-10". null for an unknown month. */
export function isoDate(monthName: string, day: string, year: string): string | null {
  const month = MONTHS[monthName.slice(0, 3).toLowerCase()];
  if (!month) return null;
  return `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
}
