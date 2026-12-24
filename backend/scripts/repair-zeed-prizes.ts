// Read the 4/3/2-digit Zeed prizes missing from stored draws, and correct the ticket results that
// were checked with other amounts. Without --apply it only shows what would change.
//
//   node scripts/repair-zeed-prizes.ts --from 2416 --to 2477 [--apply] [--url http://127.0.0.1:8787] [--pause 5]
//
// ADMIN_TOKEN comes from the environment, or from backend/.dev.vars for local runs.
// The endpoint accepts at most BACKFILL_MAX_PER_REQUEST (8) draws per call; the script pauses
// between calls (default 5 s) to go easy on lebanon-loto.com. It is safe to run again.
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { ZeedPrizeRepairReport } from '../src/application/services_interfaces/zeed-prize-repair.service.interface';

const CHUNK = 8;
const USAGE = 'usage: node scripts/repair-zeed-prizes.ts --from <draw> --to <draw> [--apply] [--url <api url>]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readOptions() {
  try {
    // Strict: a mistyped option stops the script instead of being ignored.
    return parseArgs({
      options: {
        from: { type: 'string' },
        to: { type: 'string' },
        apply: { type: 'boolean', default: false },
        url: { type: 'string', default: 'http://127.0.0.1:8787' },
        pause: { type: 'string', default: '5' },
      },
    }).values;
  } catch (err) {
    return fail(`${(err as Error).message}\n${USAGE}`);
  }
}

function adminToken(): string {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  const devVars = new URL('../.dev.vars', import.meta.url);
  if (existsSync(devVars)) {
    const line = readFileSync(devVars, 'utf8').split('\n').find((l) => l.startsWith('ADMIN_TOKEN='));
    if (line) return line.slice('ADMIN_TOKEN='.length).trim();
  }
  return fail('Set ADMIN_TOKEN in the environment (or in backend/.dev.vars).');
}

const lbp = (amount: number | null) => (amount === null ? 'unknown' : amount.toLocaleString('en-US'));

const options = readOptions();
const from = Number(options.from);
const to = Number(options.to);
if (!Number.isInteger(from) || !Number.isInteger(to) || from > to) fail(USAGE);
const url = options.url.replace(/\/$/, '');
const token = adminToken();

console.log(options.apply ? `Repairing ${url}` : `Checking ${url}. Nothing is changed without --apply.`);
const draws: ZeedPrizeRepairReport['draws'] = [];
for (let start = from; start <= to; start += CHUNK) {
  if (start > from) await new Promise((resolve) => setTimeout(resolve, Number(options.pause) * 1000));
  const end = Math.min(start + CHUNK - 1, to);
  const res = await fetch(`${url}/admin/repair-zeed-prizes?from=${start}&to=${end}&apply=${options.apply}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch((err: Error) => fail(`draws ${start}–${end}: ${(err.cause as Error | undefined)?.message ?? err.message}`));
  if (!res.ok) fail(`draws ${start}–${end}: HTTP ${res.status} ${await res.text()}`);
  for (const draw of ((await res.json()) as ZeedPrizeRepairReport).draws) {
    draws.push(draw);
    const p = draw.zeedPrizes;
    const amounts = p && draw.amounts !== 'unknown' ? `: ${lbp(p[4])} / ${lbp(p[3])} / ${lbp(p[2])}` : '';
    console.log(`${draw.drawNumber} ${draw.amounts}${amounts}${draw.reason ? ` (${draw.reason})` : ''}`);
    for (const r of draw.results) console.log(`    ticket ${r.ticketId}: ${lbp(r.beforeLbp)} → ${lbp(r.afterLbp)}`);
  }
}

const count = (amounts: string) => draws.filter((d) => d.amounts === amounts).length;
const results = draws.reduce((sum, d) => sum + d.results.length, 0);
console.log(
  `\n${draws.length} draws: ${count('read')} read now, ${count('known')} already known, ` +
    `${count('unknown')} still unknown, ${count('not_stored')} not stored. ` +
    `${results} ticket results ${options.apply ? 'corrected' : 'would change'}.`,
);
