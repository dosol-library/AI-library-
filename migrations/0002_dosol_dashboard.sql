-- migrations/0002_dosol_dashboard.sql
-- 「도솔의 비서실」 — 1인 비서 도솔 + 5개 생활 대시보드 섹션
--   적용(원격): npx wrangler d1 migrations apply doongi-office-db --remote
--   적용(로컬): npx wrangler d1 migrations apply doongi-office-db --local
--
--  · dashboard_items : 섹션별 할 일/메모/심부름 (section · status · sort_order)
--  · meta['summary'] : 오늘 한눈에 요약(날씨·한 줄 브리핑) — 도솔이 PUT /api/dashboard/summary 로 갱신
--  · agents          : 기존 4명(doongi/gpt/claude/gemini)을 지우고 dosol 한 명만 남깁니다.
--  · 시드 항목 자체는 첫 API 요청 때 server/seed.mjs 기준으로 들어갑니다(ensureSeed, OR IGNORE).
--    그래서 아래에서 seed_version 표시를 지워 두어 다음 요청에서 새 시드가 적용되게 합니다.

CREATE TABLE IF NOT EXISTS dashboard_items (
  id         TEXT PRIMARY KEY,
  section    TEXT NOT NULL CHECK (section IN ('today', 'schedule', 'shopping', 'living', 'errands')),
  title      TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  meta       TEXT NOT NULL DEFAULT '{}',          -- JSON: {emoji, badge, tone, due, today}
  status     TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_dashboard_items_section ON dashboard_items (section, sort_order, created_at);

--> statement-breakpoint
DELETE FROM agents WHERE id <> 'dosol';

--> statement-breakpoint
INSERT INTO agents (id, name, role, color, accent, kind, voice, status, bubble, seat, active, created_at, updated_at)
VALUES (
  'dosol',
  '도솔',
  '기원 님의 전담 비서',
  '#E53935',
  '#FF8A65',
  'pickle',
  'polite',
  'online',
  '기원 님 일정과 생활 챙기는 중이에요!',
  'desk-b2',
  1,
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
)
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  role = excluded.role,
  color = excluded.color,
  accent = excluded.accent,
  kind = excluded.kind,
  status = 'online',
  bubble = excluded.bubble,
  seat = excluded.seat,
  active = 1,
  updated_at = excluded.updated_at;

--> statement-breakpoint
INSERT OR IGNORE INTO meta (key, value, updated_at)
VALUES (
  'summary',
  '{"weather":"대전 맑음 · 아침 2° / 낮 9° · 미세먼지 보통","highlight":"오늘 챙길 일정과 생활 항목을 한 장에 모았어요","updatedAt":null}',
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
);

--> statement-breakpoint
-- 새 시드(대시보드 항목·도솔)가 첫 요청에서 적용되도록 표시를 지웁니다.
DELETE FROM meta WHERE key = 'seed_version';
