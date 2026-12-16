// Backfill many past draws through the Worker's admin endpoint, a few at a time.
//
//   node scripts/backfill.ts --from 2415 --to 2474 [--url http://127.0.0.1:8787] [--pause 20]
//
// ADMIN_TOKEN comes from the environment, or from backend/.dev.vars for local runs.
// The endpoint accepts at most BACKFILL_MAX_PER_REQUEST (8) draws per call, and the script
// pauses between calls (default 20 s) because loto-libanais.com throttles bursts.
import { existsSync, readFileSync } from 'node:fs';

const CHUNK = 8;

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : fallback;
  if (value === undefined) {
    console.error('usage: node scripts/backfill.ts --from <draw> --to <draw> [--url <worker url>]');
    process.exit(1);
  }
  return value;
}

function adminToken(): string {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  const devVars = new URL('../.dev.vars', import.meta.url);
  if (existsSync(devVars)) {
    const line = readFileSync(devVars, 'utf8').split('\n').find((l) => l.startsWith('ADMIN_TOKEN='));
    if (line) return line.slice('ADMIN_TOKEN='.length).trim();
  }
  console.error('Set ADMIN_TOKEN in the environment (or in backend/.dev.vars).');
  process.exit(1);
}

const from = Number(arg('from'));
const to = Number(arg('to'));
const url = arg('url', 'http://127.0.0.1:8787').replace(/\/$/, '');
const pauseMs = Number(arg('pause', '20')) * 1000;
const token = adminToken();

for (let start = from; start <= to; start += CHUNK) {
  if (start > from) await new Promise((resolve) => setTimeout(resolve, pauseMs));
  const end = Math.min(start + CHUNK - 1, to);
  const res = await fetch(`${url}/admin/backfill?from=${start}&to=${end}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as { outcomes?: { drawNumber: number; outcome: string }[]; error?: unknown };
  if (!res.ok) {
    console.error(`draws ${start}–${end}: HTTP ${res.status}`, JSON.stringify(body.error));
    process.exit(1);
  }
  console.log((body.outcomes ?? []).map((o) => `${o.drawNumber}: ${o.outcome}`).join('\n'));
}
