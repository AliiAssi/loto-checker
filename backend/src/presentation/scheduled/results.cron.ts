import { CRONS } from '../../core/crons';
import type { Bindings } from '../../core/env';
import { type ContainerFactory, buildContainer } from '../../core/providers';

/** Entry point for Cloudflare Cron Triggers. Each run does a small, bounded amount of work. */
export async function handleScheduled(
  controller: Pick<ScheduledController, 'cron' | 'scheduledTime'>,
  env: Bindings,
  makeContainer: ContainerFactory = buildContainer,
): Promise<void> {
  const container = makeContainer(env);
  const logger = container.resolve('logger').child('cron');
  const polling = container.resolve('resultsPollingService');
  const now = new Date(controller.scheduledTime);
  try {
    switch (controller.cron) {
      case CRONS.EVENING_POLL:
      case CRONS.MORNING_CATCH_UP: {
        const report = await polling.poll(now);
        logger.info('poll done', {
          cron: controller.cron,
          targets: report.targets,
          outcomes: report.outcomes.map((o) => `${o.drawNumber}:${o.outcome}`),
        });
        break;
      }
      case CRONS.NIGHTLY_MAINTENANCE: {
        const report = await polling.maintain(now);
        logger.info('maintenance done', {
          calendarEntries: report.calendarEntries,
          backfilled: report.backfilled.map((o) => `${o.drawNumber}:${o.outcome}`),
          prunedChecks: report.prunedChecks,
        });
        break;
      }
      default:
        logger.warn('unknown cron trigger', { cron: controller.cron });
    }
  } catch (err) {
    logger.error('scheduled run failed', { cron: controller.cron, error: (err as Error).message });
    throw err;
  }
}
