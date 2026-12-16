import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/** Away this long, the customer isn't in the middle of anything (taking a photo also leaves the app). */
const AWAY_MS = 10 * 60_000;

/**
 * Keep the app up to date without getting in the way. expo-updates already looks for an update
 * each time the app starts. Many people never close an app, so this also looks when they come
 * back after a while. A downloaded update is applied only on such a return, never mid-use.
 */
export function useAppUpdates(): void {
  const { isUpdatePending } = Updates.useUpdates();
  const pending = useRef(false);
  useEffect(() => {
    pending.current = isUpdatePending;
  }, [isUpdatePending]);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    let leftAt: number | null = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = Date.now();
      if (state !== 'active' || leftAt === null) return;
      const away = Date.now() - leftAt;
      leftAt = null;
      if (away < AWAY_MS) return;
      if (pending.current) Updates.reloadAsync().catch(() => undefined);
      else download().catch(() => undefined); // no internet: the next return or start tries again
    });
    return () => sub.remove();
  }, []);
}

async function download(): Promise<void> {
  if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync();
}

/** e.g. "1.0.0 (3f2a91c)": which version and update a phone is running, for support. */
export function appVersion(): string {
  const version = Constants.expoConfig?.version ?? '';
  return Updates.updateId && !Updates.isEmbeddedLaunch ? `${version} (${Updates.updateId.slice(-7)})` : version;
}
