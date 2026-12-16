import type { IDrawPublishedHandler } from '../../src/application/services_interfaces/draw-published-handler.interface';
import type { Bindings } from '../../src/core/env';
import { createLogger } from '../../src/core/logging';
import { buildContainer } from '../../src/core/providers';
import type { AppContainer } from '../../src/core/registry';
import type {
  IPushSender,
  PushMessage,
  PushSendResult,
} from '../../src/infrastructure/clients_interfaces/identity-push.interface';
import type { StoredDraw, StoredDrawStatus } from '../../src/infrastructure/models/draw.model';
import type { FakeHttpClient } from './fixtures';

/** Records draw events instead of acting on them. */
export class RecordingPublishedHandler implements IDrawPublishedHandler {
  readonly events: { drawNumber: number; status: StoredDrawStatus | 'withdrawn'; previousStatus: StoredDrawStatus | null }[] = [];

  async onDrawPublished(draw: StoredDraw, previousStatus: StoredDrawStatus | null): Promise<void> {
    this.events.push({ drawNumber: draw.result.drawNumber, status: draw.status, previousStatus });
  }

  async onDrawWithdrawn(drawNumber: number): Promise<void> {
    this.events.push({ drawNumber, status: 'withdrawn', previousStatus: 'single_source' });
  }
}

/** Records push messages; tokens in `gone` answer DeviceNotRegistered. */
export class FakePushSender implements IPushSender {
  readonly sent: PushMessage[] = [];
  readonly gone = new Set<string>();
  failing = false;

  async send(messages: PushMessage[]): Promise<PushSendResult[]> {
    this.sent.push(...messages);
    return messages.map((m) => {
      const gone = this.gone.has(m.to);
      const ok = !this.failing && !gone;
      return { to: m.to, ok, deviceGone: gone, ...(ok ? {} : { error: gone ? 'DeviceNotRegistered' : 'HTTP 503' }) };
    });
  }
}

export interface TestContainerOptions {
  db: D1Database;
  http: FakeHttpClient;
  env?: Bindings;
  published?: RecordingPublishedHandler;
  push?: IPushSender;
  /** Collects log lines instead of printing them. */
  logs?: string[];
}

/** The real container, with the network replaced: saved pages, a fake push sender, captured logs. */
export function buildTestContainer(options: TestContainerOptions): AppContainer {
  // No pauses between draws in tests (the pacing itself is tested separately).
  const container = buildContainer({ RESULTS_PACING_MS: '0', ...options.env, DB: options.db });
  const logs = options.logs ?? [];
  container.singleton('logger', () => createLogger('test', (line) => logs.push(line)));
  container.singleton('httpClient', () => options.http);
  const push = options.push ?? new FakePushSender();
  container.singleton('pushSender', () => push);
  if (options.published) {
    const handler = options.published;
    container.singleton('drawPublishedHandler', () => handler);
  }
  return container;
}
