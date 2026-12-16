import type { Platform, UserRole, UserStatus } from '../../enums/user';

export interface User {
  id: string;
  /** null for email + password accounts that never used Google. */
  googleSub: string | null;
  /** Lower-case. */
  email: string;
  /** True once Google confirmed the email (password sign-ups can't prove it). */
  emailVerified: boolean;
  /** PBKDF2 hash; null for Google-only accounts. */
  passwordHash: string | null;
  name: string;
  pictureUrl: string | null;
  role: UserRole;
  status: UserStatus;
  notify: boolean;
  privacyAcceptedAt: string | null;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface Session {
  tokenHash: string;
  userId: string;
  platform: Platform;
  pushToken: string | null;
  createdAt: string;
  lastUsedAt: string;
}

export interface UserRow {
  id: string;
  google_sub: string | null;
  email: string;
  email_verified: number;
  password_hash: string | null;
  name: string;
  picture_url: string | null;
  role: UserRole;
  status: UserStatus;
  notify: number;
  privacy_accepted_at: string | null;
  created_at: string;
  last_seen_at: string | null;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  platform: Platform;
  push_token: string | null;
  created_at: string;
  last_used_at: string;
}

export function toUser(r: UserRow): User {
  return {
    id: r.id,
    googleSub: r.google_sub,
    email: r.email,
    emailVerified: r.email_verified === 1,
    passwordHash: r.password_hash,
    name: r.name,
    pictureUrl: r.picture_url,
    role: r.role,
    status: r.status,
    notify: r.notify === 1,
    privacyAcceptedAt: r.privacy_accepted_at,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
  };
}

export function toSession(r: SessionRow): Session {
  return {
    tokenHash: r.token_hash,
    userId: r.user_id,
    platform: r.platform,
    pushToken: r.push_token,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  };
}
