// The backend API. Types come straight from the backend (type-only imports), so the web app
// and the API can't drift apart.
import type {
  AuthConfigDto,
  ConfirmTicketInput,
  NextPickDto,
  PicksDto,
  ScanOutcomeDto,
  SignInResult,
  TicketDetailDto,
  TicketSummaryDto,
  UserDto,
} from '../../../backend/src/application/dto/api.dto';
import type { ActivityEntry } from '../../../backend/src/infrastructure/models/activity.model';

export type {
  AuthConfigDto,
  NextPickDto,
  PicksDto,
  ScanOutcomeDto,
  SignInResult,
  TicketDetailDto,
  TicketSummaryDto,
  UserDto,
  ActivityEntry,
};

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const TOKEN_KEY = 'loto.session';

export const session = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

/** An API error, with the Arabic text to show when the server gives one. */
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

  /** What to show the customer. */
  get display(): string {
    if (this.messageAr) return this.messageAr;
    if (this.status === 0) return 'ما في اتصال بالإنترنت. تأكّد من الاتصال وجرّب مرة تانية.';
    return 'صار في خطأ. جرّب مرة تانية.';
  }
}

async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  const token = session.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...rest, headers, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) });
  } catch {
    throw new ApiError(0, 'offline', 'Network error', null, null);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error ?? {};
    if (res.status === 401) session.clear();
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? res.statusText, e.messageAr ?? null, e.details);
  }
  return body as T;
}

export const api = {
  authConfig: () => request<AuthConfigDto>('/v1/auth/config'),
  signUp: (input: { name: string; email: string; password: string; acceptedPrivacy: boolean }) =>
    request<SignInResult>('/v1/auth/signup', { method: 'POST', json: { ...input, platform: 'web' } }),
  logIn: (input: { email: string; password: string }) =>
    request<SignInResult>('/v1/auth/login', { method: 'POST', json: { ...input, platform: 'web' } }),
  google: (idToken: string, acceptedPrivacy: boolean) =>
    request<SignInResult>('/v1/auth/google', { method: 'POST', json: { idToken, platform: 'web', acceptedPrivacy } }),
  logOut: () => request<{ ok: true }>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserDto; scansToday: number; scanLimitPerDay: number }>('/v1/me'),
  updateMe: (patch: { name?: string }) => request<{ user: UserDto }>('/v1/me', { method: 'PATCH', json: patch }),
  /** null for accounts that get no suggested numbers. */
  nextPick: () => request<{ pick: NextPickDto | null }>('/v1/pick'),

  scan: (imageBase64: string) => request<ScanOutcomeDto>('/v1/scan', { method: 'POST', json: { imageBase64, mimeType: 'image/jpeg' } }),
  tickets: (before?: string) =>
    request<{ tickets: TicketSummaryDto[]; nextBefore: string | null }>(`/v1/tickets${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  ticket: (id: string) => request<{ ticket: TicketDetailDto }>(`/v1/tickets/${id}`),
  confirm: (id: string, input: ConfirmTicketInput) =>
    request<{ ticket: TicketDetailDto }>(`/v1/tickets/${id}/confirm`, { method: 'POST', json: input }),
  deleteTicket: (id: string) => request<{ ok: true }>(`/v1/tickets/${id}`, { method: 'DELETE' }),

  admin: {
    overview: () => request<Record<string, any>>('/v1/admin/overview'),
    users: () => request<{ users: Record<string, any>[] }>('/v1/admin/users?limit=100'),
    setStatus: (id: string, status: 'active' | 'blocked') =>
      request<{ user: UserDto }>(`/v1/admin/users/${id}/status`, { method: 'POST', json: { status } }),
    activity: () => request<{ activity: ActivityEntry[] }>('/v1/admin/activity?limit=100'),
    wins: () => request<{ wins: Record<string, any>[] }>('/v1/admin/wins?limit=100'),
    picks: () => request<PicksDto>('/v1/admin/picks'),
    problems: () => request<Record<string, any>>('/v1/admin/problems'),
  },
};
