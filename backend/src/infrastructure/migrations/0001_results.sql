-- Results pipeline. Users, tickets and the rest come in later migrations.

-- Published draws only. A draw is 'confirmed' when both results sites agree on the 6 numbers,
-- the bonus and Zeed; 'single_source' when only one site had it ~12 hours after the draw.
-- Confirmed draws never change, so they are never fetched again.
CREATE TABLE draws (
  draw_number      INTEGER PRIMARY KEY,
  draw_date        TEXT    NOT NULL,                -- YYYY-MM-DD, Beirut
  main_json        TEXT    NOT NULL,                -- [6 numbers, ascending]
  bonus            INTEGER NOT NULL,
  zeed             TEXT    NOT NULL,                -- 5 digits
  loto_prizes_json TEXT    NOT NULL,                -- {"T1":{"amountLbp":..,"winners":..},...}
  zeed_prizes_json TEXT    NOT NULL,                -- {"5":..,"4":..,"3":..,"2":..} LBP per winner or null
  zeed_winners     INTEGER,                         -- winners of the 5-digit Zeed prize
  status           TEXT    NOT NULL CHECK (status IN ('confirmed', 'single_source')),
  sources_json     TEXT    NOT NULL,                -- what each site said
  first_seen_at    TEXT    NOT NULL,
  fetched_at       TEXT    NOT NULL,
  confirmed_at     TEXT
);
CREATE INDEX idx_draws_status ON draws (status, draw_number);

-- Draw number <-> date, from the draws index. Holidays move or skip draws, so dates come from here.
CREATE TABLE draw_calendar (
  draw_number INTEGER PRIMARY KEY,
  draw_date   TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- One row per attempt to fetch a draw: for troubleshooting and the admin "problems" view.
CREATE TABLE draw_checks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  draw_number INTEGER NOT NULL,
  checked_at  TEXT    NOT NULL,
  outcome     TEXT    NOT NULL,
  detail_json TEXT
);
CREATE INDEX idx_draw_checks_draw ON draw_checks (draw_number, checked_at);
CREATE INDEX idx_draw_checks_outcome ON draw_checks (outcome, checked_at);
