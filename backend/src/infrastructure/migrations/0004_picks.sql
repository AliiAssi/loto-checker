-- The predictor's numbers, one row per draw, for the admin dashboard and one push per draw.
CREATE TABLE picks (
  draw_number  INTEGER PRIMARY KEY,
  main_json    TEXT NOT NULL,
  price_lbp    INTEGER NOT NULL,             -- what one ticket costs
  outlook_json TEXT,                         -- how much the draw pays back; NULL while its jackpot is not announced
  created_at   TEXT NOT NULL,
  sent_at      TEXT,                         -- NULL until a phone gets it
  sent_to_json TEXT NOT NULL DEFAULT '[]'    -- one user ID per phone that got it
);
