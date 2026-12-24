import { ActivityService } from '../application/services/activity.service';
import { AdminService } from '../application/services/admin.service';
import { AccountService, AuthService } from '../application/services/auth.service';
import { DrawIngestService } from '../application/services/draw-ingest.service';
import { MatchingService } from '../application/services/matching.service';
import { NotificationService } from '../application/services/notification.service';
import { PickService } from '../application/services/pick.service';
import { ResultsPollingService } from '../application/services/results-polling.service';
import { ScanService } from '../application/services/scan.service';
import { TicketResultsService } from '../application/services/ticket-results.service';
import { TicketService } from '../application/services/ticket.service';
import { VisionConsensusService } from '../application/services/vision-consensus.service';
import { ZeedPrizeRepairService } from '../application/services/zeed-prize-repair.service';
import { GitHubRunVerifier } from '../infrastructure/clients/github/github-run.verifier';
import { GoogleIdTokenVerifier } from '../infrastructure/clients/google/google-id-token.verifier';
import { FetchHttpClient } from '../infrastructure/clients/http-client';
import { ExpoPushClient } from '../infrastructure/clients/push/expo-push.client';
import {
  LebanonLotoZeedSource,
  LebanonLottoSource,
  LotoLibanaisSource,
  LotteryGuruSource,
} from '../infrastructure/clients/results/results-sources';
import { buildVisionProviders } from '../infrastructure/clients/vision/provider-chain';
import {
  D1DrawCalendarRepository,
  D1DrawCheckRepository,
  D1DrawRepository,
} from '../infrastructure/repositories/d1/draw.repository';
import { D1PickRepository } from '../infrastructure/repositories/d1/pick.repository';
import { D1ProviderHealthRepository } from '../infrastructure/repositories/d1/provider-health.repository';
import { D1TicketRepository, D1TicketResultRepository } from '../infrastructure/repositories/d1/ticket.repository';
import {
  D1ActivityRepository,
  D1AdminRepository,
  D1UsageRepository,
} from '../infrastructure/repositories/d1/usage-activity-admin.repository';
import {
  D1AuthAttemptRepository,
  D1SessionRepository,
  D1UserRepository,
} from '../infrastructure/repositories/d1/user.repository';
import { Pbkdf2PasswordHasher } from '../application/services/password-hasher';
import { loadConfig } from './config';
import { Container } from './container';
import type { Bindings } from './env';
import { createLogger } from './logging';
import type { AppContainer, Registry } from './registry';

// Bindings live here, like ai-services' core/providers.py: interfaces → implementations.

export function registerCore(container: AppContainer, env: Bindings): void {
  container.singleton('config', () => loadConfig(env));
  container.singleton('logger', () => createLogger('api'));
  container.singleton('db', () => {
    if (!env.DB) throw new Error('D1 binding "DB" is missing (see wrangler.toml)');
    return env.DB;
  });
}

export function registerClients(container: AppContainer): void {
  container.singleton('httpClient', (c) => new FetchHttpClient(c.resolve('config').results.fetchTimeoutMs));
  container.singleton('primarySource', (c) => new LebanonLottoSource(c.resolve('httpClient')));
  container.singleton('zeedDividendsSource', (c) => new LebanonLottoSource(c.resolve('httpClient')));
  container.singleton('smallZeedPrizesSource', (c) => new LebanonLotoZeedSource(c.resolve('httpClient')));
  container.singleton('drawsIndexSource', (c) => new LebanonLottoSource(c.resolve('httpClient')));
  container.singleton('secondarySource', (c) => new LotoLibanaisSource(c.resolve('httpClient')));
  container.singleton('tieBreakerSource', (c) => new LotteryGuruSource(c.resolve('httpClient')));
  container.singleton('visionProviders', (c) => {
    const { chain, keys, timeoutMs } = c.resolve('config').vision;
    const { providers, missingKeys } = buildVisionProviders(chain, keys, timeoutMs);
    if (missingKeys.length > 0) c.resolve('logger').warn('vision models skipped (no API key)', { missingKeys });
    return providers;
  });
  container.singleton(
    'googleVerifier',
    (c) => new GoogleIdTokenVerifier({ audiences: c.resolve('config').api.googleClientIds }),
  );
  container.singleton('githubRunVerifier', (c) => new GitHubRunVerifier(c.resolve('config').picks));
  container.singleton('passwordHasher', (c) => {
    const { pepper, iterations } = c.resolve('config').api.password;
    return pepper ? new Pbkdf2PasswordHasher({ pepper, iterations }) : null;
  });
  container.singleton('pushSender', (c) => {
    const api = c.resolve('config').api;
    return new ExpoPushClient({ timeoutMs: api.pushTimeoutMs, ...(api.expoAccessToken ? { accessToken: api.expoAccessToken } : {}) });
  });
}

export function registerRepositories(container: AppContainer): void {
  container.singleton('drawRepository', (c) => new D1DrawRepository(c.resolve('db')));
  container.singleton('drawCalendarRepository', (c) => new D1DrawCalendarRepository(c.resolve('db')));
  container.singleton('drawCheckRepository', (c) => new D1DrawCheckRepository(c.resolve('db')));
  container.singleton('providerHealthRepository', (c) => new D1ProviderHealthRepository(c.resolve('db')));
  container.singleton('userRepository', (c) => new D1UserRepository(c.resolve('db')));
  container.singleton('sessionRepository', (c) => new D1SessionRepository(c.resolve('db')));
  container.singleton('authAttemptRepository', (c) => new D1AuthAttemptRepository(c.resolve('db')));
  container.singleton('ticketRepository', (c) => new D1TicketRepository(c.resolve('db')));
  container.singleton('ticketResultRepository', (c) => new D1TicketResultRepository(c.resolve('db')));
  container.singleton('usageRepository', (c) => new D1UsageRepository(c.resolve('db')));
  container.singleton('activityRepository', (c) => new D1ActivityRepository(c.resolve('db')));
  container.singleton('pickRepository', (c) => new D1PickRepository(c.resolve('db')));
  container.singleton('adminRepository', (c) => new D1AdminRepository(c.resolve('db')));
}

export function registerServices(container: AppContainer): void {
  container.singleton('matchingService', (c) => new MatchingService(c.resolve('config')));
  container.singleton('activityService', (c) => new ActivityService(c.resolve('activityRepository'), c.resolve('logger')));
  container.singleton(
    'notificationService',
    (c) =>
      new NotificationService({
        push: c.resolve('pushSender'),
        sessions: c.resolve('sessionRepository'),
        activity: c.resolve('activityService'),
        logger: c.resolve('logger').child('push'),
      }),
  );
  container.singleton(
    'pickService',
    (c) =>
      new PickService({
        push: c.resolve('pushSender'),
        picks: c.resolve('pickRepository'),
        draws: c.resolve('drawRepository'),
        users: c.resolve('userRepository'),
        sessions: c.resolve('sessionRepository'),
        activity: c.resolve('activityService'),
        matching: c.resolve('matchingService'),
        config: c.resolve('config').picks,
        logger: c.resolve('logger').child('push'),
      }),
  );
  container.singleton(
    'drawPublishedHandler',
    (c) =>
      new TicketResultsService({
        tickets: c.resolve('ticketRepository'),
        results: c.resolve('ticketResultRepository'),
        matching: c.resolve('matchingService'),
        notifications: c.resolve('notificationService'),
        activity: c.resolve('activityService'),
        maxTicketsPerRun: c.resolve('config').api.matchMaxTicketsPerRun,
        logger: c.resolve('logger').child('tickets'),
      }),
  );
  container.singleton(
    'drawIngestService',
    (c) =>
      new DrawIngestService({
        primary: c.resolve('primarySource'),
        secondary: c.resolve('secondarySource'),
        tieBreaker: c.resolve('tieBreakerSource'),
        zeedDividends: c.resolve('zeedDividendsSource'),
        smallZeedPrizes: c.resolve('smallZeedPrizesSource'),
        draws: c.resolve('drawRepository'),
        checks: c.resolve('drawCheckRepository'),
        onPublished: c.resolve('drawPublishedHandler'),
        singleSourceAfterHours: c.resolve('config').results.singleSourceAfterHours,
        logger: c.resolve('logger').child('results'),
      }),
  );
  container.singleton(
    'resultsPollingService',
    (c) =>
      new ResultsPollingService({
        ingest: c.resolve('drawIngestService'),
        draws: c.resolve('drawRepository'),
        calendar: c.resolve('drawCalendarRepository'),
        checks: c.resolve('drawCheckRepository'),
        index: c.resolve('drawsIndexSource'),
        onPublished: c.resolve('drawPublishedHandler'),
        config: c.resolve('config').results,
        logger: c.resolve('logger').child('results'),
      }),
  );
  container.singleton(
    'zeedPrizeRepairService',
    (c) =>
      new ZeedPrizeRepairService({
        draws: c.resolve('drawRepository'),
        results: c.resolve('ticketResultRepository'),
        smallZeedPrizes: c.resolve('smallZeedPrizesSource'),
        matching: c.resolve('matchingService'),
        maxDrawsPerRequest: c.resolve('config').results.backfillMaxPerRequest,
        logger: c.resolve('logger').child('results'),
      }),
  );
  container.singleton(
    'visionConsensusService',
    (c) =>
      new VisionConsensusService({
        providers: c.resolve('visionProviders'),
        health: c.resolve('providerHealthRepository'),
        calendar: c.resolve('drawCalendarRepository'),
        draws: c.resolve('drawRepository'),
        config: c.resolve('config'),
        logger: c.resolve('logger').child('vision'),
      }),
  );
  container.singleton(
    'authService',
    (c) =>
      new AuthService({
        verifier: c.resolve('googleVerifier'),
        hasher: c.resolve('passwordHasher'),
        users: c.resolve('userRepository'),
        sessions: c.resolve('sessionRepository'),
        attempts: c.resolve('authAttemptRepository'),
        activity: c.resolve('activityService'),
        config: c.resolve('config').api,
      }),
  );
  container.singleton(
    'accountService',
    (c) =>
      new AccountService(c.resolve('userRepository'), c.resolve('sessionRepository'), c.resolve('usageRepository'), c.resolve('config').api),
  );
  container.singleton(
    'ticketService',
    (c) =>
      new TicketService({
        tickets: c.resolve('ticketRepository'),
        results: c.resolve('ticketResultRepository'),
        draws: c.resolve('drawRepository'),
        calendar: c.resolve('drawCalendarRepository'),
        matching: c.resolve('matchingService'),
        activity: c.resolve('activityService'),
        config: c.resolve('config'),
        logger: c.resolve('logger').child('tickets'),
      }),
  );
  container.singleton(
    'scanService',
    (c) =>
      new ScanService({
        vision: c.resolve('visionConsensusService'),
        tickets: c.resolve('ticketService'),
        usage: c.resolve('usageRepository'),
        activity: c.resolve('activityService'),
        config: c.resolve('config').api,
      }),
  );
  container.singleton(
    'adminService',
    (c) =>
      new AdminService({
        admin: c.resolve('adminRepository'),
        users: c.resolve('userRepository'),
        sessions: c.resolve('sessionRepository'),
        draws: c.resolve('drawRepository'),
        drawChecks: c.resolve('drawCheckRepository'),
        providerHealth: c.resolve('providerHealthRepository'),
        activity: c.resolve('activityService'),
        picks: c.resolve('pickService'),
        config: c.resolve('config').api,
      }),
  );
}

export type ContainerFactory = (env: Bindings) => AppContainer;

export function buildContainer(env: Bindings): AppContainer {
  const container = new Container<Registry>();
  registerCore(container, env);
  registerClients(container);
  registerRepositories(container);
  registerServices(container);
  return container;
}
