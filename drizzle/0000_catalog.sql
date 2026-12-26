CREATE TABLE IF NOT EXISTS catalog_edits (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('active','hidden','deleted')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
