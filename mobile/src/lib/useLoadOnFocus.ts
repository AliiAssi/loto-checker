import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

/**
 * Load when the screen first appears, and again each time it comes back into focus.
 * useFocusEffect alone isn't enough: right after signing in, the router swaps the protected
 * screens without a focus event, and the first load never ran. `load` must be stable (useCallback).
 */
export function useLoadOnFocus(load: () => void): void {
  const appeared = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (appeared.current) load();
    }, [load]),
  );
  useEffect(() => {
    appeared.current = true;
    load();
  }, [load]);
}
