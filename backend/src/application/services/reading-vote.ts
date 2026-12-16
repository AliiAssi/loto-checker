import type { TicketReading } from '../dto/ticket-reading.dto';

// Comparing and voting between model readings. Pure functions, so they're easy to test.

/** Same lines regardless of the order the lines were listed in. */
export function linesKey(lines: readonly (readonly number[])[]): string {
  return JSON.stringify(lines.map((l) => [...l].sort((a, b) => a - b)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

const COMPARED: { field: string; key: (r: TicketReading) => string }[] = [
  { field: 'is_loto_ticket', key: (r) => String(r.isLotoTicket) },
  { field: 'legible', key: (r) => String(r.legible) },
  { field: 'draw_number', key: (r) => String(r.drawNumber) },
  { field: 'sales_point', key: (r) => String(r.salesPoint) },
  { field: 'draw_date', key: (r) => String(r.drawDate) },
  { field: 'sale_date', key: (r) => String(r.saleDate) },
  { field: 'zeed', key: (r) => String(r.zeed) },
  { field: 'draw_range', key: (r) => JSON.stringify(r.drawRange) },
  { field: 'lines', key: (r) => linesKey(r.lines) },
];

/** Fields on which two readings differ. */
export function disagreements(a: TicketReading, b: TicketReading): string[] {
  return COMPARED.filter(({ key }) => key(a) !== key(b)).map(({ field }) => field);
}

/** The value at least two readings share; otherwise the first reading's value, not agreed. */
function vote<T>(values: T[], key: (v: T) => string): { value: T; agreed: boolean } {
  const first = values[0] as T;
  if (values.length === 1) return { value: first, agreed: true };
  const counts = new Map<string, { value: T; n: number }>();
  for (const value of values) {
    const k = key(value);
    const entry = counts.get(k);
    if (entry) entry.n++;
    else counts.set(k, { value, n: 1 });
  }
  let best = { value: first, n: 0 };
  for (const entry of counts.values()) if (entry.n > best.n) best = entry;
  return best.n >= 2 ? { value: best.value, agreed: true } : { value: first, agreed: false };
}

/** Cells of the chosen lines that some other reading saw differently, e.g. "lines[0][2]". */
export function differingCells(chosen: number[][], others: number[][][]): string[] {
  const cells = new Set<string>();
  for (const other of others) {
    if (linesKey(other) === linesKey(chosen)) continue;
    if (other.length !== chosen.length) cells.add('lines');
    chosen.forEach((line, i) => {
      // Compare with the other reading's most similar line.
      let best: number[] = [];
      for (const candidate of other) {
        const overlap = candidate.filter((n) => line.includes(n)).length;
        if (overlap > best.filter((n) => line.includes(n)).length) best = candidate;
      }
      if (best.length !== line.length) cells.add(`lines[${i}]`);
      line.forEach((n, j) => {
        if (!best.includes(n)) cells.add(`lines[${i}][${j}]`);
      });
    });
  }
  return [...cells];
}

export interface VoteResult {
  reading: TicketReading;
  /** Fields without a majority. */
  uncertain: string[];
}

/**
 * Combine readings field by field. The first reading should be the most usable one: its
 * values are kept where there's no majority (and those fields are reported as uncertain).
 */
export function voteReadings(readings: TicketReading[]): VoteResult {
  const first = readings[0];
  if (!first) throw new Error('voteReadings needs at least one reading');
  const uncertain: string[] = [];
  const pick = <T>(field: string | null, get: (r: TicketReading) => T, key: (v: T) => string = (v) => JSON.stringify(v)) => {
    const result = vote(readings.map(get), key);
    if (!result.agreed && field) uncertain.push(field);
    return result.value;
  };

  const lines = pick(null, (r) => r.lines, linesKey);
  const linesAgreed = vote(readings.map((r) => r.lines), linesKey).agreed;
  if (!linesAgreed) {
    uncertain.push(...differingCells(lines, readings.map((r) => r.lines).filter((l) => l !== lines)));
  }

  const reading: TicketReading = {
    isLotoTicket: pick('is_loto_ticket', (r) => r.isLotoTicket),
    legible: pick('legible', (r) => r.legible),
    drawNumber: pick('draw_number', (r) => r.drawNumber),
    salesPoint: pick('sales_point', (r) => r.salesPoint),
    drawDate: pick('draw_date', (r) => r.drawDate),
    saleDate: pick('sale_date', (r) => r.saleDate),
    drawRange: pick('draw_range', (r) => r.drawRange),
    lines,
    zeed: pick('zeed', (r) => r.zeed),
    serial: readings.map((r) => r.serial).find((s) => s !== null) ?? null,
    flags: pick(null, (r) => r.flags, (f) => JSON.stringify([...f].sort())),
    modelUncertain: [...new Set(readings.flatMap((r) => r.modelUncertain))],
    notes: first.notes,
  };
  return { reading, uncertain };
}
