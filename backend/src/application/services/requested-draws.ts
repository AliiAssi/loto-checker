import { ValidationError } from '../exceptions';

/** The draws an admin request asked for, refusing more than one request can handle. */
export function requestedDraws(from: number, to: number, max: number): number[] {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
    throw new ValidationError('from and to must be draw numbers with from ≤ to');
  }
  if (to - from + 1 > max) {
    throw new ValidationError(`at most ${max} draws per request (to stay within the Workers subrequest limit)`);
  }
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
