import type { Logger } from '../../core/logging';
import { DrawCalendar, type DrawEntry } from '../../domain/schedule';
import type {
  IDrawCalendarRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';

/** The draws index plus the newest stored draw's date (the index can lag a day behind). */
export async function loadDrawCalendar(
  calendar: IDrawCalendarRepository,
  draws: IDrawRepository,
  logger: Logger,
): Promise<DrawCalendar> {
  const entries = await calendar.all();
  const latest = await draws.latest();
  const merged: DrawEntry[] = [...entries];
  if (latest && !entries.some((e) => e.number === latest.result.drawNumber)) {
    merged.push({ number: latest.result.drawNumber, date: latest.result.drawDate });
  }
  try {
    return new DrawCalendar(merged);
  } catch (err) {
    logger.warn('stored draw date disagrees with the draws index', { error: (err as Error).message });
    return new DrawCalendar(entries);
  }
}
