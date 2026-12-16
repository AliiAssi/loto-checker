-- Vision pipeline: which AI models are failing, so scans skip them for a while.
CREATE TABLE provider_health (
  slot_id              TEXT PRIMARY KEY,              -- "provider:model", e.g. "groq:qwen/qwen3.8-27b"
  cooldown_until       TEXT,                          -- skip this model until then (ISO time), or NULL
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_error           TEXT,
  last_success_at      TEXT,
  updated_at           TEXT NOT NULL
);
