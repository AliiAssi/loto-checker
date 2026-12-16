import { router, usePathname } from 'expo-router';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';

import { ReadingOverlay } from '@/components/ReadingOverlay';
import { ApiError, api } from './api';
import { type Photo, type PhotoSource, keepPhoto, takePhoto } from './photo';

/** Why the last scan didn't give a ticket; the /problem and /retake screens show it. */
export type ScanProblem =
  | { kind: 'permission'; source: PhotoSource }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  | { kind: 'retake'; message: string; tips: string[] };

interface ScanState {
  /** Take or pick a photo, read it, and open the ticket (or the screen that says what went wrong). */
  scan(source: PhotoSource): Promise<void>;
  /** Send the last photo again, e.g. once the internet is back. */
  resend(): Promise<void>;
  problem: ScanProblem | null;
}

const ScanContext = createContext<ScanState | null>(null);

/** One scan flow for every screen with a camera button, with the "reading the ticket" overlay. */
export function ScanProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [reading, setReading] = useState<string | null>(null);
  const [problem, setProblem] = useState<ScanProblem | null>(null);
  const lastPhoto = useRef<Photo | null>(null);
  const busy = useRef(false);

  // From Home the result opens on top; from a problem or ticket screen it takes that screen's
  // place, so "back" always returns to Home.
  const onTop = pathname === '/' || pathname === '/history' || pathname === '/settings';

  const fail = useCallback(
    (p: ScanProblem) => {
      setProblem(p);
      const href = p.kind === 'retake' ? '/retake' : '/problem';
      if (onTop) router.push(href);
      else router.replace(href);
    },
    [onTop],
  );

  const send = useCallback(
    async (photo: Photo) => {
      lastPhoto.current = photo;
      setReading(photo.uri);
      try {
        const outcome = await api.scan(photo.base64);
        if (outcome.kind === 'ticket') {
          await keepPhoto(outcome.ticket.id, photo.uri).catch(() => undefined);
          lastPhoto.current = null;
          const href = `/ticket/${outcome.ticket.id}` as const;
          if (onTop) router.push(href);
          else router.replace(href);
        } else {
          fail({ kind: 'retake', message: outcome.message, tips: outcome.tips });
        }
      } catch (e) {
        if (e instanceof ApiError && e.offline) fail({ kind: 'offline' });
        else fail({ kind: 'error', message: e instanceof ApiError ? e.display : 'ما قدرنا نقرا الورقة. جرّب مرة تانية.' });
      } finally {
        setReading(null);
      }
    },
    [fail, onTop],
  );

  const scan = useCallback(
    async (source: PhotoSource) => {
      if (busy.current) return; // a double tap must not open the camera twice
      busy.current = true;
      try {
        let photo: Photo | null;
        try {
          photo = await takePhoto(source);
        } catch (e) {
          const permission = (e as Error).message === 'permission';
          return fail(permission ? { kind: 'permission', source } : { kind: 'error', message: 'ما قدرنا نفتح الصورة. جرّب مرة تانية.' });
        }
        if (photo) await send(photo);
      } finally {
        busy.current = false;
      }
    },
    [fail, send],
  );

  const resend = useCallback(async () => {
    if (busy.current) return;
    if (!lastPhoto.current) return router.dismissTo('/');
    busy.current = true;
    try {
      await send(lastPhoto.current);
    } finally {
      busy.current = false;
    }
  }, [send]);

  const value = useMemo(() => ({ scan, resend, problem }), [scan, resend, problem]);
  return (
    <ScanContext.Provider value={value}>
      {children}
      <ReadingOverlay photo={reading} />
    </ScanContext.Provider>
  );
}

export function useScan(): ScanState {
  const ctx = useContext(ScanContext);
  if (!ctx) throw new Error('useScan outside ScanProvider');
  return ctx;
}
