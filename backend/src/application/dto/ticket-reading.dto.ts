import type { ValidationIssue } from '../../domain/validate';
import type { VisionFailureKind } from '../../infrastructure/clients_interfaces/vision-provider.interface';

/** One model's reading of a ticket photo, normalized. */
export interface TicketReading {
  isLotoTicket: boolean;
  legible: boolean;
  drawNumber: number | null;
  salesPoint: number | null;
  /** The draw date printed at the top ("Lundi 14/12/26"). */
  drawDate: string | null;
  /** The sale date printed next to "Date". */
  saleDate: string | null;
  drawRange: { from: number; to: number } | null;
  /** Each line sorted ascending (tickets print them descending); line order as printed. */
  lines: number[][];
  zeed: string | null;
  serial: string | null;
  /** Words after the serial, upper-cased (e.g. "NON"). */
  flags: string[];
  /** Fields the model itself said it wasn't sure about (informational). */
  modelUncertain: string[];
  notes: string;
}

export interface ProviderAttempt {
  slotId: string;
  outcome: 'read' | 'failed' | 'skipped_cooldown' | 'unusable_answer';
  ms?: number;
  failure?: VisionFailureKind;
  message?: string;
}

export type ScanReadingResult =
  | {
      kind: 'reading';
      /** The values chosen by majority (or the first model's when there was none). */
      reading: TicketReading;
      /** Fields to highlight on the confirm screen, e.g. "lines[0][2]", "zeed", "draw_number". */
      uncertainFields: string[];
      issues: ValidationIssue[];
      /** True when at least two models agreed on everything and every check passed: no confirm screen. */
      agreed: boolean;
      readingsUsed: number;
      attempts: ProviderAttempt[];
    }
  | { kind: 'retake'; reason: 'not_a_ticket' | 'illegible'; attempts: ProviderAttempt[] }
  | { kind: 'unavailable'; attempts: ProviderAttempt[] };
