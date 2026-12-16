import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../../src/core/config';

describe('loadConfig', () => {
  it('uses safe defaults when nothing is set', () => {
    const config = loadConfig({});
    expect(config.rules).toEqual({ systemPayout: 'all_combinations', zeedCumulative: false });
    expect(config.zeedFixedPrizesLbp).toEqual({ 4: 20_000_000, 3: 1_600_000, 2: 160_000 });
    expect(config.usdRate).toBe(89_500);
    expect(config.validation).toEqual({ windowBehind: 60, windowAhead: 20, maxDrawsPerTicket: 20, knownFlags: ['NON'] });
  });

  it('reads string vars the way wrangler passes them', () => {
    const config = loadConfig({
      APP_VERSION: '1.2.3',
      SYSTEM_PAYOUT: 'best_combination_only',
      ZEED_CUMULATIVE: 'true',
      ZEED_PRIZE_4_LBP: '25000000',
      USD_RATE: '90000',
      KNOWN_TICKET_FLAGS: 'non, oui ,',
    });
    expect(config.appVersion).toBe('1.2.3');
    expect(config.rules).toEqual({ systemPayout: 'best_combination_only', zeedCumulative: true });
    expect(config.zeedFixedPrizesLbp[4]).toBe(25_000_000);
    expect(config.usdRate).toBe(90_000);
    expect(config.validation.knownFlags).toEqual(['NON', 'OUI']);
  });

  it('rejects bad values with a clear list of problems', () => {
    try {
      loadConfig({ SYSTEM_PAYOUT: 'sometimes', USD_RATE: '-5' });
      expect.unreachable('loadConfig should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const problems = (err as ConfigError).problems.join(' | ');
      expect(problems).toContain('SYSTEM_PAYOUT');
      expect(problems).toContain('USD_RATE');
    }
  });

  it('caches the parsed config per env object', () => {
    const env = { APP_VERSION: '9.9.9' };
    expect(loadConfig(env)).toBe(loadConfig(env));
  });
});
