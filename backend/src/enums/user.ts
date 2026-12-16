export const USER_ROLES = ['customer', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** pending: waiting for the admin's approval (only when SIGNUP_MODE=approval). */
export const USER_STATUSES = ['active', 'pending', 'blocked'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const PLATFORMS = ['android', 'web'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SIGNUP_MODES = ['open', 'approval'] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];
