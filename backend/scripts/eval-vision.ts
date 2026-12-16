// Accuracy of each vision model, and of the full consensus pipeline, on real ticket photos.
//
//   npx tsx scripts/eval-vision.ts                     # every model in VISION_PROVIDERS, original photos
//   npx tsx scripts/eval-vision.ts --variants          # + degraded copies (rotated, tilted, dark, blurry, low-res)
//   npx tsx scripts/eval-vision.ts --consensus         # + the full two-model pipeline per image
//   npx tsx scripts/eval-vision.ts --providers groq:qwen/qwen3.8-27b,gemini:gemini-3.5-flash-lite
//
// Photos and their expected readings: tests/fixtures/tickets/ + expected.json (git-ignored).
// API keys: environment or backend/.dev.vars. Re-run whenever the prompt or the models change,
// and use the results to choose the VISION_PROVIDERS order.
import { existsSync, readFileSync } from 'node:fs';
import { Jimp, JimpMime } from 'jimp';
import type { TicketReading } from '../src/application/dto/ticket-reading.dto';
import { VisionConsensusService } from '../src/application/services/vision-consensus.service';
import { normalizeReading } from '../src/application/services/ticket-reading.normalizer';
import { DEFAULT_VISION_PROVIDERS, loadConfig } from '../src/core/config';
import { createLogger } from '../src/core/logging';
import type { IVisionProvider, VisionImage } from '../src/infrastructure/clients_interfaces/vision-provider.interface';
import { buildVisionProviders, parseVisionChain } from '../src/infrastructure/clients/vision/provider-chain';
import type { ProviderHealth } from '../src/infrastructure/models/provider-health.model';

const TICKETS = new URL('../tests/fixtures/tickets/', import.meta.url);
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

// ---- settings and keys -------------------------------------------------------------------
const devVars: Record<string, string> = {};
const devVarsFile = new URL('../.dev.vars', import.meta.url);
if (existsSync(devVarsFile)) {
  for (const line of readFileSync(devVarsFile, 'utf8').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0 && !line.startsWith('#')) devVars[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
}
const env = { ...devVars, ...process.env } as Record<string, string>;
const config = loadConfig({ ...env, VISION_PROVIDERS: option('providers') ?? env.VISION_PROVIDERS ?? DEFAULT_VISION_PROVIDERS });
const { providers, missingKeys } = buildVisionProviders(config.vision.chain, config.vision.keys, 60_000);
if (missingKeys.length) console.warn('skipped (no key):', missingKeys.join(', '));

// Free tiers are rate-limited: pause between calls to the same provider.
const PACE_MS: Record<string, number> = { groq: 7_000, gemini: 5_000, openrouter: 4_000 };

// ---- photos ------------------------------------------------------------------------------
interface Expected {
  is_loto_ticket: boolean;
  draw_number: number | null;
  sales_point: number | null;
  draw_date: string | null;
  sale_date: string | null;
  lines: number[][];
  zeed: string | null;
  serial: string | null;
  ticket_flags: string[];
}
interface Case {
  name: string;
  image: VisionImage;
  expected: Expected;
}

const expectedFile = JSON.parse(readFileSync(new URL('expected.json', TICKETS), 'utf8')) as {
  tickets: { file: string; expected: Expected }[];
};

async function variants(file: string, expected: Expected): Promise<Case[]> {
  const source = await Jimp.read(new URL(file, TICKETS).pathname);
  const encode = async (img: typeof source, quality = 70): Promise<VisionImage> => ({
    base64: Buffer.from(await img.getBuffer(JimpMime.jpeg, { quality })).toString('base64'),
    mimeType: 'image/jpeg',
  });
  const fit = (img: typeof source, longEdge: number) =>
    img.width >= img.height ? img.resize({ w: longEdge }) : img.resize({ h: longEdge });
  const make: [string, () => Promise<VisionImage>][] = [
    ['rotated-90', () => encode(source.clone().rotate(90))],
    ['tilted-8deg', () => encode(source.clone().rotate(8))],
    ['dark', () => encode(source.clone().brightness(0.45))],
    ['blurry', () => encode(source.clone().blur(3))],
    ['low-res-800', () => encode(fit(source.clone(), 800), 50)],
    ['app-resize-q70', () => encode(fit(source.clone(), 1600), 70)],
  ];
  const out: Case[] = [];
  for (const [label, build] of make) out.push({ name: `${file} [${label}]`, image: await build(), expected });
  return out;
}

const cases: Case[] = [];
for (const { file, expected } of expectedFile.tickets) {
  const bytes = readFileSync(new URL(file, TICKETS));
  cases.push({ name: file, image: { base64: bytes.toString('base64'), mimeType: 'image/jpeg' }, expected });
  if (flag('variants')) cases.push(...(await variants(file, expected)));
}

// ---- scoring -----------------------------------------------------------------------------
const FIELDS = ['draw_number', 'sales_point', 'draw_date', 'sale_date', 'lines', 'zeed', 'flags', 'serial'] as const;
type Field = (typeof FIELDS)[number];
const CRITICAL: Field[] = ['draw_number', 'lines', 'zeed'];
const VALUE: Record<Field, (r: TicketReading) => unknown> = {
  draw_number: (r) => r.drawNumber,
  sales_point: (r) => r.salesPoint,
  draw_date: (r) => r.drawDate,
  sale_date: (r) => r.saleDate,
  lines: (r) => r.lines,
  zeed: (r) => r.zeed,
  flags: (r) => r.flags,
  serial: (r) => r.serial,
};

function score(r: TicketReading, e: Expected): Record<Field, boolean> {
  const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
  return {
    draw_number: r.drawNumber === e.draw_number,
    sales_point: r.salesPoint === e.sales_point,
    draw_date: r.drawDate === e.draw_date,
    sale_date: r.saleDate === e.sale_date,
    lines: JSON.stringify(r.lines) === JSON.stringify(e.lines),
    zeed: r.zeed === e.zeed,
    flags: JSON.stringify(r.flags) === JSON.stringify(e.ticket_flags),
    serial: norm(r.serial) === norm(e.serial),
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (n: number, d: number) => (d === 0 ? '–' : `${Math.round((100 * n) / d)}%`);

// ---- 1. each model on its own ------------------------------------------------------------
interface ModelStats {
  calls: number;
  failures: string[];
  ms: number[];
  correct: Record<Field, number>;
  allCritical: number;
  mistakes: string[];
}

async function evalModel(p: IVisionProvider): Promise<ModelStats> {
  const s: ModelStats = {
    calls: 0,
    failures: [],
    ms: [],
    correct: Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>,
    allCritical: 0,
    mistakes: [],
  };
  for (const [i, c] of cases.entries()) {
    if (i > 0) await sleep(PACE_MS[p.provider] ?? 5_000);
    s.calls++;
    const res = await p.read(c.image);
    if (!res.ok) {
      s.failures.push(`${c.name}: ${res.kind}`);
      continue;
    }
    s.ms.push(res.ms);
    const n = normalizeReading(res.content);
    if (!n.ok) {
      s.failures.push(`${c.name}: unusable answer (${n.error.slice(0, 80)})`);
      continue;
    }
    const ok = score(n.reading, c.expected);
    for (const f of FIELDS) if (ok[f]) s.correct[f]++;
    if (CRITICAL.every((f) => ok[f])) s.allCritical++;
    const wrong = FIELDS.filter((f) => !ok[f]);
    if (wrong.length) {
      s.mistakes.push(`${c.name}: ${wrong.map((f) => `${f}=${JSON.stringify(VALUE[f](n.reading))}`).join(', ')}`);
    }
  }
  return s;
}

console.log(`\nEvaluating ${providers.length} models on ${cases.length} images (prompt ${(await import('../src/infrastructure/clients/vision/prompt')).TICKET_PROMPT_VERSION})...\n`);
const byProvider = new Map<string, IVisionProvider[]>();
for (const p of providers) byProvider.set(p.provider, [...(byProvider.get(p.provider) ?? []), p]);
const stats = new Map<string, ModelStats>();
// Different providers run in parallel; models of the same provider one after another.
await Promise.all(
  [...byProvider.values()].map(async (group) => {
    for (const p of group) stats.set(p.slotId, await evalModel(p));
  }),
);

const header = ['model', 'answered', 'all critical ✓', ...FIELDS, 'median ms'];
const rows = providers.map((p) => {
  const s = stats.get(p.slotId) as ModelStats;
  const answered = s.calls - s.failures.length;
  const median = [...s.ms].sort((a, b) => a - b)[Math.floor(s.ms.length / 2)] ?? 0;
  return [p.slotId, `${answered}/${s.calls}`, pct(s.allCritical, s.calls), ...FIELDS.map((f) => pct(s.correct[f], answered)), String(median)];
});
console.log(`| ${header.join(' | ')} |\n|${header.map(() => '---').join('|')}|`);
for (const r of rows) console.log(`| ${r.join(' | ')} |`);
for (const p of providers) {
  const s = stats.get(p.slotId) as ModelStats;
  for (const line of [...s.failures.map((f) => `failed: ${f}`), ...s.mistakes.map((m) => `wrong: ${m}`)]) {
    console.log(`  ${p.slotId} ${line}`);
  }
}

// ---- 2. the full consensus pipeline ------------------------------------------------------
if (flag('consensus')) {
  const memoryHealth = new Map<string, ProviderHealth>();
  const service = new VisionConsensusService({
    providers,
    health: {
      all: async () => new Map(memoryHealth),
      recordFailure: async () => {},
      recordSuccess: async () => {},
    },
    calendar: {
      all: async () => [
        { number: 2473, date: '2026-12-07' },
        { number: 2474, date: '2026-12-10' },
      ],
      upsertMany: async () => {},
    },
    draws: { latest: async () => null } as never,
    config,
    logger: createLogger('eval', () => {}),
  });
  let accepted = 0;
  let acceptedWrong = 0;
  let confirm = 0;
  let other = 0;
  console.log('\nConsensus pipeline:');
  for (const [i, c] of cases.entries()) {
    if (i > 0) await sleep(8_000);
    const started = Date.now();
    const result = await service.read(c.image, new Date('2026-12-14T12:30:00Z'));
    const ms = Date.now() - started;
    if (result.kind !== 'reading') {
      other++;
      console.log(`  ${c.name}: ${result.kind} (${ms} ms)`);
      continue;
    }
    const ok = score(result.reading, c.expected);
    const criticalOk = CRITICAL.every((f) => ok[f]);
    if (result.agreed) {
      accepted++;
      if (!criticalOk) acceptedWrong++;
    } else confirm++;
    console.log(
      `  ${c.name}: ${result.agreed ? 'ACCEPTED' : `CONFIRM [${result.uncertainFields.join(', ')}]`} · critical fields ${criticalOk ? 'correct' : 'WRONG'} · ${result.readingsUsed} models · ${ms} ms`,
    );
  }
  console.log(
    `\n  accepted without asking: ${accepted}/${cases.length} · accepted but wrong: ${acceptedWrong} · sent to confirm screen: ${confirm} · retake/unavailable: ${other}`,
  );
}
