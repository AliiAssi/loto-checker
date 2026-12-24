// The backend API. Response types come straight from the backend (type-only imports, erased
// at build time), so the app and the API can't drift apart.
import * as SecureStore from 'expo-secure-store';

import type {
  AuthConfigDto,
  ConfirmTicketInput,
  NextPickDto,
  ScanOutcomeDto,
  SignInResult,
  TicketDetailDto,
  TicketSummaryDto,
  UserDto,
} from '../../../backend/src/application/dto/api.dto';

export type { AuthConfigDto, NextPickDto, ScanOutcomeDto, SignInResult, TicketDetailDto, TicketSummaryDto, UserDto };

// Released apps and updates always use the live API, so a forgotten setting can't point them elsewhere.
const LIVE_API_URL = 'https://ticket-checker-api.ticket-checker-backend.workers.dev';
// In development: EXPO_PUBLIC_API_URL (see .env.example), or the computer as the Android emulator sees it.
const DEV_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8787').replace(/\/$/, '');
export const API_URL = __DEV__ ? DEV_API_URL : LIVE_API_URL;

const TOKEN_KEY = 'loto.session';
let cachedToken: string | null | undefined;

/** The session token lives in the phone's secure storage (encrypted by Android). */
export const session = {
  async get(): Promise<string | null> {
    if (cachedToken === undefined) cachedToken = await SecureStore.getItemAsync(TOKEN_KEY);
    return cachedToken;
  },
  async set(token: string): Promise<void> {
    cachedToken = token;
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  },
  async clear(): Promise<void> {
    cachedToken = null;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};

/** An API error, with the Arabic text to show. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly messageAr: string | null,
    readonly details: unknown,
  ) {
    super(message);
  }

  get offline(): boolean {
    return this.status === 0;
  }

  get display(): string {
    if (this.messageAr) return this.messageAr;
    if (this.offline) return 'ما في إنترنت. تأكّد من الاتصال وجرّب مرة تانية.';
    return 'صار في خطأ. جرّب مرة تانية.';
  }
}

async function request<T>(path: string, init: { method?: string; json?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = await session.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
      signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Network error', null, null);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error ?? {};
    if (res.status === 401) await session.clear();
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `HTTP ${res.status}`, e.messageAr ?? null, e.details);
  }
  return body as T;
}

export const api = {
  health: () => request<{ ok: boolean }>('/health', { timeoutMs: 8_000 }),
  authConfig: () => request<AuthConfigDto>('/v1/auth/config'),
  signUp: (input: { name: string; email: string; password: string; acceptedPrivacy: boolean }) =>
    request<SignInResult>('/v1/auth/signup', { method: 'POST', json: { ...input, platform: 'android' } }),
  logIn: (input: { email: string; password: string }) =>
    request<SignInResult>('/v1/auth/login', { method: 'POST', json: { ...input, platform: 'android' } }),
  /** `acceptedPrivacy` is needed only the first time: without it, a new account gets a 400. */
  google: (idToken: string, acceptedPrivacy: boolean) =>
    request<SignInResult>('/v1/auth/google', { method: 'POST', json: { idToken, platform: 'android', acceptedPrivacy } }),
  logOut: () => request<{ ok: true }>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserDto; scansToday: number; scanLimitPerDay: number }>('/v1/me'),
  updateMe: (patch: { name?: string; notify?: boolean }) => request<{ user: UserDto }>('/v1/me', { method: 'PATCH', json: patch }),
  /** null for accounts that get no suggested numbers. */
  nextPick: () => request<{ pick: NextPickDto | null }>('/v1/pick'),
  setPushToken: (pushToken: string | null) => request<{ ok: true }>('/v1/push-token', { method: 'POST', json: { pushToken } }),

  /** Reading a photo can take ~20 s when a model is slow: allow up to a minute. */
  scan: (imageBase64: string) =>
    request<ScanOutcomeDto>('/v1/scan', { method: 'POST', json: { imageBase64, mimeType: 'image/jpeg' }, timeoutMs: 60_000 }),
  tickets: (before?: string) =>
    request<{ tickets: TicketSummaryDto[]; nextBefore: string | null }>(`/v1/tickets${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  ticket: (id: string) => request<{ ticket: TicketDetailDto }>(`/v1/tickets/${id}`),
  confirm: (id: string, input: ConfirmTicketInput) =>
    request<{ ticket: TicketDetailDto }>(`/v1/tickets/${id}/confirm`, { method: 'POST', json: input }),
};
