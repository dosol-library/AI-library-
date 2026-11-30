-- migrations/0001_init.sql
-- AI 비서 오피스 — Cloudflare D1 초기 스키마
--   적용(원격): npx wrangler d1 migrations apply doongi-office-db --remote
--   적용(로컬): npx wrangler d1 migrations apply doongi-office-db --local
--
-- server/store.mjs 의 db.json 구조를 그대로 옮긴 것입니다.
--   room        → worker/config.mjs 의 ROOM 상수 (방 설정은 코드에 고정)
--   owner       → worker/config.mjs 의 roomOwner 상수
--   agents      → agents
--   messages    → messages
--   checkins[]  → checkins(하루 집계) + checkin_events(건별 기록)

CREATE TABLE IF NOT EXISTS agents (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT '',
  color      TEXT NOT NULL DEFAULT '#FFC9B5',
  accent     TEXT NOT NULL DEFAULT '#FFC9B5',
  kind       TEXT NOT NULL DEFAULT 'ai',       -- 'pickle' | 'ai'
  voice      TEXT NOT NULL DEFAULT 'polite',
  status     TEXT NOT NULL DEFAULT 'offline',  -- 'online' | 'away' | 'offline'
  bubble     TEXT NOT NULL DEFAULT '',
  seat       TEXT,                             -- 'desk-b1' … (room.js 의 SEATS)
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  is_ai       INTEGER NOT NULL DEFAULT 0,      -- 1이면 AI(비서·오피스)가 쓴 글
  kind        TEXT NOT NULL DEFAULT 'agent',   -- 'user' | 'agent' | 'system' (화면 분기용)
  text        TEXT NOT NULL DEFAULT '',
  image       TEXT,                            -- data:image/*;base64,… (최대 7MB)
  created_at  TEXT NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages (created_at);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS checkins (
  date             TEXT PRIMARY KEY,           -- YYYY-MM-DD
  count            INTEGER NOT NULL DEFAULT 0,
  first_checkin_at TEXT,
  last_checkin_at  TEXT
);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS checkin_events (
  id   TEXT PRIMARY KEY,
  date TEXT NOT NULL,                          -- checkins.date
  name TEXT NOT NULL,
  at   TEXT NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_checkin_events_date ON checkin_events (date);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS meta (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
