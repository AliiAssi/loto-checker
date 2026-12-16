export interface ProviderHealth {
  slotId: string;
  cooldownUntil: string | null;
  consecutiveFailures: number;
  lastError: string | null;
  lastSuccessAt: string | null;
  updatedAt: string;
}

export interface ProviderHealthRow {
  slot_id: string;
  cooldown_until: string | null;
  consecutive_failures: number;
  last_error: string | null;
  last_success_at: string | null;
  updated_at: string;
}
