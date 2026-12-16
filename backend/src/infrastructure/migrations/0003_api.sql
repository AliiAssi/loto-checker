-- API: customers, sessions, tickets, results, limits, activity.

-- Customers sign in with Google, or with an email and password (or both, once linked).
-- role 'admin' comes from the ADMIN_EMAILS secret, and only for Google-verified emails.
CREATE TABLE users (
  id                  TEXT PRIMARY KEY,
  google_sub          TEXT UNIQUE,                        -- NULL for email + password accounts
  email               TEXT NOT NULL UNIQUE,               -- lower-case
  email_verified      INTEGER NOT NULL DEFAULT 0,         -- 1 once Google has confirmed the email
  password_hash       TEXT,                               -- PBKDF2; NULL for Google-only accounts
  name                TEXT NOT NULL,
  picture_url         TEXT,
  role                TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'blocked')),
  notify              INTEGER NOT NULL DEFAULT 1,
  privacy_accepted_at TEXT,
  created_at          TEXT NOT NULL,
  last_seen_at        TEXT
);

-- Failed password logins per email, to slow down guessing.
CREATE TABLE auth_attempts (
  key          TEXT PRIMARY KEY,
  window_start TEXT NOT NULL,
  failures     INTEGER NOT NULL DEFAULT 0
);

-- One row per signed-in device. Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  platform     TEXT NOT NULL CHECK (platform IN ('android', 'web')),
  push_token   TEXT,
  created_at   TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions (user_id);

-- A scanned ticket. Photos stay on the phone; only what was read is kept.
-- verified = the models agreed on everything, or the customer confirmed the numbers.
CREATE TABLE tickets (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status          TEXT NOT NULL CHECK (status IN ('needs_confirm', 'waiting_draw', 'checked', 'error')),
  verified        INTEGER NOT NULL DEFAULT 0,
  draw_from       INTEGER,
  draw_to         INTEGER,
  draw_date       TEXT,
  sale_date       TEXT,
  zeed            TEXT,
  sales_point     INTEGER,
  serial          TEXT,
  flags_json      TEXT NOT NULL DEFAULT '[]',
  uncertain_json  TEXT NOT NULL DEFAULT '[]',
  extraction_json TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_tickets_user ON tickets (user_id, created_at);
CREATE INDEX idx_tickets_waiting ON tickets (status, draw_from, draw_to);

CREATE TABLE ticket_lines (
  ticket_id    TEXT NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  idx          INTEGER NOT NULL,
  numbers_json TEXT NOT NULL,
  PRIMARY KEY (ticket_id, idx)
);

-- One result per ticket per draw (a ticket can cover several draws).
CREATE TABLE ticket_results (
  ticket_id        TEXT NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  draw_number      INTEGER NOT NULL,
  draw_status      TEXT NOT NULL CHECK (draw_status IN ('confirmed', 'single_source')),
  verdict          TEXT NOT NULL,
  won              INTEGER NOT NULL,
  total_lbp        INTEGER,
  total_known      INTEGER NOT NULL,
  result_json      TEXT NOT NULL,
  checked_at       TEXT NOT NULL,
  notified_at      TEXT,
  notified_verdict TEXT,
  PRIMARY KEY (ticket_id, draw_number)
);
CREATE INDEX idx_ticket_results_draw ON ticket_results (draw_number, won);

-- Scan limits, per customer per Beirut day and for everyone (protects the free AI quotas).
CREATE TABLE scan_usage (
  user_id TEXT NOT NULL,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE global_usage (
  day   TEXT PRIMARY KEY,
  scans INTEGER NOT NULL DEFAULT 0
);

-- What customers do, for the admin dashboard.
CREATE TABLE activity (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT,
  type         TEXT NOT NULL,
  payload_json TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_activity_created ON activity (created_at);
CREATE INDEX idx_activity_user ON activity (user_id, created_at);
CREATE INDEX idx_activity_type ON activity (type, created_at);
