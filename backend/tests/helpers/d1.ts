import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../src/infrastructure/migrations/', import.meta.url));

/** The SQL statements of every migration, in order (comments stripped). */
export function migrationStatements(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .flatMap((file) =>
      readFileSync(MIGRATIONS_DIR + file, 'utf8')
        .split('\n')
        .map((line) => line.replace(/--.*$/, ''))
        .join('\n')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean),
    );
}

export interface TestD1 {
  db: D1Database;
  reset(): Promise<void>;
  dispose(): Promise<void>;
}

/** A real local D1 (the same SQLite engine as production, via Miniflare) with all migrations applied. */
export async function createTestD1(): Promise<TestD1> {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: 'test',
          compatibilityDate: '2026-12-01',
          manifest: {
            mainModule: 'index.js',
            modules: {
              'index.js': { type: 'esm', contents: 'export default { fetch() { return new Response("ok"); } }' },
            },
          },
          env: { DB: { type: 'd1', id: 'test-db' } },
        },
      },
    ],
  });
  const db = (await mf.getD1Database('DB')) as unknown as D1Database;
  const statements = migrationStatements();
  await db.batch(statements.map((s) => db.prepare(s)));
  const tables = statements
    .map((s) => /^CREATE TABLE (\w+)/i.exec(s)?.[1])
    .filter((t): t is string => Boolean(t));
  return {
    db,
    reset: async () => {
      await db.batch(tables.map((t) => db.prepare(`DELETE FROM ${t}`)));
    },
    dispose: () => mf.dispose(),
  };
}
