// SQLite schema (prototype). Timestamps are milliseconds since the epoch.
// Message text is never stored in sms_log (privacy); see docs/DESIGN.md section 12.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY,
  phone_enc        BLOB NOT NULL,
  phone_hash       TEXT NOT NULL UNIQUE,
  wiki             TEXT NOT NULL,
  ui_lang          TEXT NOT NULL DEFAULT 'en',
  wm_username      TEXT,
  oauth_access_enc BLOB,
  oauth_refresh_enc BLOB,
  oauth_expires_at INTEGER,
  pin_hash         TEXT,
  trust_level      INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  stopped_at       INTEGER
);

CREATE TABLE IF NOT EXISTS link_codes (
  code       TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state        TEXT NOT NULL,
  context_json TEXT NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sent_pages (
  id             INTEGER PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wiki           TEXT NOT NULL,
  title          TEXT NOT NULL,
  rev_id         INTEGER NOT NULL,
  section_id     INTEGER NOT NULL,
  page_no        INTEGER NOT NULL,
  page_count     INTEGER NOT NULL,
  sentences_json TEXT NOT NULL,
  anchors_json   TEXT,
  sent_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sent_pages_user ON sent_pages(user_id, sent_at);

CREATE TABLE IF NOT EXISTS pending_actions (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  diff_preview TEXT,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS drafts (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wiki       TEXT NOT NULL,
  title      TEXT NOT NULL,
  parts_json TEXT NOT NULL,
  refs_json  TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS edits_log (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wiki       TEXT NOT NULL,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL,
  base_rev   INTEGER,
  new_rev    INTEGER,
  result     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sms_log (
  id         INTEGER PRIMARY KEY,
  direction  TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  segments   INTEGER NOT NULL,
  encoding   TEXT NOT NULL,
  gateway    TEXT NOT NULL,
  gateway_id TEXT,
  status     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;
