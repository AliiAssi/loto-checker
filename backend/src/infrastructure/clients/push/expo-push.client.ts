import type { IPushSender, PushMessage, PushSendResult } from '../../clients_interfaces/identity-push.interface';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100; // Expo accepts at most 100 messages per request

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/** Sends through Expo's push service (which forwards to FCM for Android). */
export class ExpoPushClient implements IPushSender {
  constructor(
    private readonly o: { url?: string; accessToken?: string; timeoutMs: number; fetchImpl?: typeof fetch },
  ) {}

  async send(messages: PushMessage[]): Promise<PushSendResult[]> {
    const results: PushSendResult[] = [];
    for (let i = 0; i < messages.length; i += BATCH) {
      const batch = messages.slice(i, i + BATCH);
      const payload = batch.map((m) => ({ ...m, sound: 'default', priority: 'high', channelId: 'results' }));
      try {
        const res = await (this.o.fetchImpl ?? fetch)(this.o.url ?? EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(this.o.accessToken ? { Authorization: `Bearer ${this.o.accessToken}` } : {}),
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.o.timeoutMs),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { data?: ExpoTicket[] };
        batch.forEach((m, j) => {
          const ticket = body.data?.[j];
          const error = ticket?.status === 'ok' ? undefined : (ticket?.details?.error ?? ticket?.message ?? 'no answer');
          results.push({
            to: m.to,
            ok: ticket?.status === 'ok',
            ...(error ? { error } : {}),
            deviceGone: ticket?.details?.error === 'DeviceNotRegistered',
          });
        });
      } catch (err) {
        for (const m of batch) results.push({ to: m.to, ok: false, error: (err as Error).message, deviceGone: false });
      }
    }
    return results;
  }
}
