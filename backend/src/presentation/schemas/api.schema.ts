import { z } from 'zod';
import { ACTIVITY_TYPES } from '../../enums/activity-type';
import { PLATFORMS, USER_STATUSES } from '../../enums/user';

/** A photo: base64, with or without a "data:image/...;base64," prefix. */
export const imageBodySchema = z.object({
  imageBase64: z
    .string()
    .min(100)
    .transform((s) => s.replace(/^data:image\/[a-z]+;base64,/, '')),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
});

export const googleSignInSchema = z.object({
  idToken: z.string().min(20),
  platform: z.enum(PLATFORMS),
  acceptedPrivacy: z.boolean().default(false),
});

const email = z.email().transform((e) => e.trim().toLowerCase());

export const passwordSignUpSchema = z.object({
  name: z.string().trim().min(1).max(60),
  email,
  password: z.string().min(8, 'at least 8 characters').max(128),
  platform: z.enum(PLATFORMS).default('web'),
  acceptedPrivacy: z.boolean().default(false),
});

export const passwordSignInSchema = z.object({
  email,
  password: z.string().min(1).max(128),
  platform: z.enum(PLATFORMS).default('web'),
});

export const devSessionSchema = z.object({
  email: z.email(),
  name: z.string().min(1).max(60).default('Dev user'),
  platform: z.enum(PLATFORMS).default('android'),
});

export const updateMeSchema = z
  .object({ name: z.string().trim().min(1).max(60).optional(), notify: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.notify !== undefined, 'nothing to update');

export const pushTokenSchema = z.object({
  pushToken: z
    .string()
    .regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, 'not an Expo push token')
    .nullable(),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const confirmTicketSchema = z.object({
  drawNumber: z.number().int().positive(),
  lines: z.array(z.array(z.number().int())).min(1).max(20),
  zeed: z.string().nullable(),
  salesPoint: z.number().int().positive().nullable().optional(),
  drawDate: isoDate.nullable().optional(),
  drawRange: z.object({ from: z.number().int().positive(), to: z.number().int().positive() }).nullable().optional(),
});

export const ticketListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  before: z.string().optional(),
});

export const adminUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(USER_STATUSES).optional(),
});

export const adminUserStatusSchema = z.object({ status: z.enum(USER_STATUSES) });

export const adminActivityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  beforeId: z.coerce.number().int().positive().optional(),
  type: z.enum(ACTIVITY_TYPES).optional(),
  userId: z.string().optional(),
});

export const adminWinsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  draw: z.coerce.number().int().positive().optional(),
});
