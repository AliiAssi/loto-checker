import { z } from 'zod';
import { isValidDate } from '../../domain/schedule';
import type { TicketReading } from '../dto/ticket-reading.dto';

// Models answer in slightly different shapes: numbers as strings ("07"), dates as "14/12/26",
// a line as one string. Accept those, but never guess: anything that can't be read cleanly
// becomes null or is reported, and the consensus then treats it as a disagreement.

function toInt(value: unknown): unknown {
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) return Number(value);
  return value;
}

/** "2026-12-14", "14/12/2026", "14/12/26", "Lundi 14/12/26", "14-12-26" → "2026-12-14"; else null. */
export function toIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return isValidDate(iso[0]) ? iso[0] : null;
  const dmy = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(value);
  if (!dmy) return null;
  const year = dmy[3]?.length === 2 ? `20${dmy[3]}` : dmy[3];
  const date = `${year}-${dmy[2]?.padStart(2, '0')}-${dmy[1]?.padStart(2, '0')}`;
  return isValidDate(date) ? date : null;
}

function toBool(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

const int = z.preprocess(toInt, z.number().int());
const nullableInt = z.preprocess((v) => (v === '' || v === undefined ? null : toInt(v)), z.number().int().nullable());
const line = z.preprocess(
  (v) => (typeof v === 'string' ? (v.match(/\d+/g) ?? []).map(Number) : v),
  z.array(int),
);
const drawRange = z
  .union([
    z.object({ from: int, to: int }),
    z.object({ count: int }),
  ])
  .nullable();

const rawReadingSchema = z.object({
  is_loto_ticket: z.preprocess(toBool, z.boolean()).default(true),
  legible: z.preprocess(toBool, z.boolean()).default(true),
  draw_number: nullableInt.default(null),
  sales_point: nullableInt.default(null),
  draw_date: z.unknown().optional(),
  sale_date: z.unknown().optional(),
  draw_range: drawRange.default(null).catch(null),
  lines: z.array(line).default([]),
  zeed: z.union([z.string(), z.number(), z.null()]).default(null),
  serial: z.union([z.string(), z.number(), z.null()]).default(null).catch(null),
  ticket_flags: z.union([z.array(z.string()), z.string()]).default([]).catch([]),
  uncertain_fields: z.array(z.string()).default([]).catch([]),
  notes: z.string().default('').catch(''),
});

export type NormalizeResult = { ok: true; reading: TicketReading } | { ok: false; error: string };

/** Validate a model's JSON with zod and normalize it into a TicketReading. */
export function normalizeReading(raw: unknown): NormalizeResult {
  const parsed = rawReadingSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  const r = parsed.data;
  const modelUncertain = [...r.uncertain_fields];

  // Zeed must stay a 5-digit string. A number loses leading zeros, so pad it but flag it.
  let zeed: string | null = null;
  if (typeof r.zeed === 'number') {
    zeed = String(r.zeed).padStart(5, '0');
    modelUncertain.push('zeed');
  } else if (typeof r.zeed === 'string') {
    const digits = r.zeed.replace(/\s/g, '');
    zeed = digits === '' || /^null$/i.test(digits) ? null : digits;
  }

  let range: TicketReading['drawRange'] = null;
  if (r.draw_range && 'count' in r.draw_range) {
    if (r.draw_number !== null && r.draw_range.count > 1) {
      range = { from: r.draw_number, to: r.draw_number + r.draw_range.count - 1 };
    }
  } else if (r.draw_range) {
    range = r.draw_range.from === r.draw_range.to ? null : r.draw_range;
  }

  const flags = (Array.isArray(r.ticket_flags) ? r.ticket_flags : [r.ticket_flags])
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);

  return {
    ok: true,
    reading: {
      isLotoTicket: r.is_loto_ticket,
      legible: r.legible,
      drawNumber: r.draw_number,
      salesPoint: r.sales_point,
      drawDate: toIsoDate(r.draw_date),
      saleDate: toIsoDate(r.sale_date),
      drawRange: range,
      lines: r.lines.filter((l) => l.length > 0).map((l) => [...l].sort((a, b) => a - b)),
      zeed,
      serial: r.serial === null ? null : String(r.serial).replace(/\s+/g, ' ').trim() || null,
      flags,
      modelUncertain: [...new Set(modelUncertain)],
      notes: r.notes,
    },
  };
}
