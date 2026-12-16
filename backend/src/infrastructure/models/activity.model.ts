import type { ActivityType } from '../../enums/activity-type';

export interface ActivityEntry {
  id?: number;
  userId: string | null;
  type: ActivityType;
  payload?: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityRow {
  id: number;
  user_id: string | null;
  type: ActivityType;
  payload_json: string | null;
  created_at: string;
}
