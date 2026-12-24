import type { IDrawIngestService } from '../application/services_interfaces/draw-ingest.service.interface';
import type { IDrawPublishedHandler } from '../application/services_interfaces/draw-published-handler.interface';
import type { IMatchingService } from '../application/services_interfaces/matching.service.interface';
import type { IResultsPollingService } from '../application/services_interfaces/results-polling.service.interface';
import type { IVisionConsensusService } from '../application/services_interfaces/vision-consensus.service.interface';
import type { IZeedPrizeRepairService } from '../application/services_interfaces/zeed-prize-repair.service.interface';
import type {
  IAccountService,
  IActivityService,
  IAdminService,
  IAuthService,
  INotificationService,
  IPickService,
  IScanService,
  ITicketService,
} from '../application/services_interfaces/api.services.interface';
import type { IHttpClient } from '../infrastructure/clients/http-client';
import type {
  IGitHubRunVerifier,
  IGoogleIdTokenVerifier,
  IPushSender,
} from '../infrastructure/clients_interfaces/identity-push.interface';
import type {
  IDrawsIndexSource,
  IResultsSource,
  ISmallZeedPrizesSource,
  ITieBreakerSource,
  IZeedDividendsSource,
} from '../infrastructure/clients_interfaces/results-source.interface';
import type { IVisionProvider } from '../infrastructure/clients_interfaces/vision-provider.interface';
import type { IPasswordHasher } from '../application/services/password-hasher';
import type {
  IActivityRepository,
  IAdminRepository,
  IAuthAttemptRepository,
  IPickRepository,
  ISessionRepository,
  ITicketRepository,
  ITicketResultRepository,
  IUsageRepository,
  IUserRepository,
} from '../infrastructure/repositories_interfaces/api.repository.interface';
import type {
  IDrawCalendarRepository,
  IDrawCheckRepository,
  IDrawRepository,
} from '../infrastructure/repositories_interfaces/draw.repository.interface';
import type { IProviderHealthRepository } from '../infrastructure/repositories_interfaces/provider-health.repository.interface';
import type { AppConfig } from './config';
import type { Container } from './container';
import type { Logger } from './logging';

/**
 * Everything the container can resolve. Controllers and jobs depend on these names and
 * interfaces, never on concrete classes.
 */
export interface Registry {
  config: AppConfig;
  logger: Logger;
  db: D1Database;
  httpClient: IHttpClient;

  // Results sites
  primarySource: IResultsSource;
  secondarySource: IResultsSource;
  tieBreakerSource: ITieBreakerSource;
  zeedDividendsSource: IZeedDividendsSource;
  smallZeedPrizesSource: ISmallZeedPrizesSource;
  drawsIndexSource: IDrawsIndexSource;

  // Other outside services
  visionProviders: IVisionProvider[];
  googleVerifier: IGoogleIdTokenVerifier;
  githubRunVerifier: IGitHubRunVerifier;
  pushSender: IPushSender;
  /** null when PASSWORD_PEPPER isn't set. */
  passwordHasher: IPasswordHasher | null;

  // Repositories
  drawRepository: IDrawRepository;
  drawCalendarRepository: IDrawCalendarRepository;
  drawCheckRepository: IDrawCheckRepository;
  providerHealthRepository: IProviderHealthRepository;
  userRepository: IUserRepository;
  sessionRepository: ISessionRepository;
  authAttemptRepository: IAuthAttemptRepository;
  ticketRepository: ITicketRepository;
  ticketResultRepository: ITicketResultRepository;
  usageRepository: IUsageRepository;
  activityRepository: IActivityRepository;
  pickRepository: IPickRepository;
  adminRepository: IAdminRepository;

  // Services
  matchingService: IMatchingService;
  drawPublishedHandler: IDrawPublishedHandler;
  drawIngestService: IDrawIngestService;
  resultsPollingService: IResultsPollingService;
  zeedPrizeRepairService: IZeedPrizeRepairService;
  visionConsensusService: IVisionConsensusService;
  activityService: IActivityService;
  authService: IAuthService;
  accountService: IAccountService;
  ticketService: ITicketService;
  scanService: IScanService;
  notificationService: INotificationService;
  pickService: IPickService;
  adminService: IAdminService;
}

export type AppContainer = Container<Registry>;
