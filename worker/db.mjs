// ai-office/worker/db.mjs
// D1(SQLite) 저장소 — server/store.mjs 의 함수들을 같은 모양으로 옮긴 것입니다.
// Worker 코드이므로 node:fs / node:crypto 를 쓰지 않습니다(file/crypto 없음).

import { AGENTS, initialMessages } from '../server/seed.mjs';

const SEED_KEY = 'seed_version';
const SEED_VERSION = '1';
const SEATS = ['desk-b1', 'desk-b2', 'desk-b3', 'desk-l1', 'desk-l2'];
const STATUSES = ['online', 'away', 'offline'];

// D1 바인딩(같은 Worker 인스턴스 안에서는 env.DB 객체가 동일)별로 시드 완료를 표시합니다.
// 여러 DB(로컬·테스트)를 한 프로세스에서 다룰 때도 각자 시드되도록 WeakMap 을 씁니다.
const seedState = new WeakMap();
export const newId = (prefix = 'm') => {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
};

/** 지금 날짜 (store.mjs 와 동일하게 UTC 기준 YYYY-MM-DD) */
export const today = () => new Date().toISOString().slice(0, 10);

const mapAgent = (row) => ({
  id: row.id,
  name: row.name,
  role: row.role,
  color: row.color,
  accent: row.accent,
  kind: row.kind || 'ai',
  status: row.status || 'offline',
  bubble: row.bubble || '',
  seat: row.seat,
  updatedAt: row.updated_at || null,
});

const mapMessage = (row) => ({
  id: row.id,
  authorId: row.author_id,
  authorName: row.author_name,
  kind: row.kind,
  text: row.text,
  image: row.image || null,
  at: row.created_at,
});

/**
 * 최초 요청 시 시드 (둥이·지피티·클로드·제미나이 + 환영 메시지).
 * 모든 INSERT 가 OR IGNORE 라 동시 요청이 겹쳐도 중복되지 않습니다.
 */
export async function ensureSeed(env, cfg) {
  if (seedState.get(env.DB)) return;
  const marker = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(SEED_KEY).first();
  if (marker && marker.value === SEED_VERSION) {
    seedState.set(env.DB, true);
    return;
  }

  const now = new Date().toISOString();
  const statements = AGENTS.map((agent) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO agents
         (id, name, role, color, accent, kind, voice, status, bubble, seat, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).bind(
      agent.id,
      agent.name,
      agent.role || '',
      agent.color || '#FFC9B5',
      agent.accent || agent.color || '#FFC9B5',
      agent.kind || 'ai',
      agent.voice || 'polite',
      agent.status || 'offline',
      agent.bubble || '',
      agent.seat || null,
      now,
      now,
    ),
  );

  for (const message of initialMessages(cfg.roomOwner.name)) {
    const isAi = message.kind === 'agent' || message.kind === 'system' ? 1 : 0;
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO messages
           (id, author_id, author_name, is_ai, kind, text, image, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        message.id,
        message.authorId,
        message.authorName,
        isAi,
        message.kind,
        message.text || '',
        message.image || null,
        message.at,
      ),
    );
  }

  statements.push(
    env.DB.prepare(
      `INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).bind(SEED_KEY, SEED_VERSION, now),
  );

  await env.DB.batch(statements);
  seedState.set(env.DB, true);
}

const clampLimit = (limit) => {
  const value = Number(limit);
  if (!Number.isFinite(value) || value <= 0) return 80;
  return Math.min(Math.floor(value), 300);
};

export async function getState(env, cfg, { limit = 80 } = {}) {
  await ensureSeed(env, cfg);
  const date = today();
  const [agentsResult, messagesResult, eventsResult] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM agents WHERE active = 1 ORDER BY created_at ASC, rowid ASC'),
    env.DB.prepare('SELECT * FROM messages ORDER BY created_at DESC, rowid DESC LIMIT ?').bind(
      clampLimit(limit),
    ),
    env.DB.prepare('SELECT id, name, at FROM checkin_events WHERE date = ? ORDER BY at ASC, rowid ASC').bind(
      date,
    ),
  ]);

  const agents = (agentsResult.results || []).map(mapAgent);
  const counts = { online: 0, away: 0, offline: 0 };
  for (const agent of agents) counts[agent.status] = (counts[agent.status] || 0) + 1;

  const messages = (messagesResult.results || []).map(mapMessage).reverse();
  const items = (eventsResult.results || []).map((row) => ({ id: row.id, name: row.name, at: row.at }));

  return {
    room: cfg.room,
    owner: cfg.roomOwner,
    agents,
    counts,
    messages,
    checkins: { date, items, count: items.length },
    serverTime: new Date().toISOString(),
  };
}

export async function getAgent(env, id) {
  const row = await env.DB.prepare('SELECT * FROM agents WHERE id = ?').bind(id).first();
  return row ? mapAgent(row) : null;
}

async function trimMessages(env, max) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM messages').first();
  const excess = Number(row?.count || 0) - max;
  if (excess <= 0) return;
  // 지울 id 를 먼저 확정한 뒤 삭제합니다.
  // (한 문장에서 같은 테이블을 서브쿼리로 지우면 평가 도중 행이 줄어 과다 삭제될 수 있음)
  const oldest = await env.DB.prepare(
    'SELECT id FROM messages ORDER BY created_at ASC, rowid ASC LIMIT ?',
  )
    .bind(excess)
    .all();
  const ids = (oldest.results || []).map((r) => r.id);
  if (!ids.length) return;
  await env.DB.prepare(`DELETE FROM messages WHERE id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .run();
}

export async function addMessage(env, cfg, { authorId, authorName, kind, text, image }) {
  const message = {
    id: newId('m'),
    authorId,
    authorName,
    kind,
    text: String(text || ''),
    image: image || null,
    at: new Date().toISOString(),
  };
  await env.DB.prepare(
    `INSERT INTO messages (id, author_id, author_name, is_ai, kind, text, image, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      message.id,
      message.authorId,
      message.authorName,
      kind === 'user' ? 0 : 1,
      kind,
      message.text,
      message.image,
      message.at,
    )
    .run();
  await trimMessages(env, cfg.maxMessages);
  return message;
}

export async function setAgentStatus(env, id, { status, bubble } = {}) {
  const current = await env.DB.prepare('SELECT id, bubble FROM agents WHERE id = ?').bind(id).first();
  if (!current) return null;
  const nextStatus = STATUSES.includes(status) ? status : null;
  const nextBubble = typeof bubble === 'string' ? bubble.slice(0, 160) : null;
  await env.DB.prepare(
    `UPDATE agents
        SET status = COALESCE(?, status),
            bubble = COALESCE(?, bubble),
            updated_at = ?
      WHERE id = ?`,
  )
    .bind(nextStatus, nextBubble, new Date().toISOString(), id)
    .run();
  return getAgent(env, id);
}

export async function setAgentConfig(env, id, patch = {}) {
  const row = await env.DB.prepare('SELECT * FROM agents WHERE id = ?').bind(id).first();
  if (!row) return null;
  const next = { ...row };
  for (const key of ['name', 'role', 'color', 'accent', 'bubble', 'seat']) {
    if (key in patch) next[key] = patch[key];
  }
  if ('active' in patch) next.active = patch.active ? 1 : 0;
  await env.DB.prepare(
    `UPDATE agents
        SET name = ?, role = ?, color = ?, accent = ?, bubble = ?, seat = ?, active = ?, updated_at = ?
      WHERE id = ?`,
  )
    .bind(
      next.name,
      next.role,
      next.color,
      next.accent,
      next.bubble,
      next.seat,
      next.active ? 1 : 0,
      new Date().toISOString(),
      id,
    )
    .run();
  return getAgent(env, id);
}

export async function addAgent(env, { name, role = '', color = '#FFC9B5', accent = null, seat = null }) {
  const rows = await env.DB.prepare('SELECT seat FROM agents WHERE seat IS NOT NULL').all();
  const used = new Set((rows.results || []).map((row) => row.seat));
  const freeSeat = seat || SEATS.find((s) => !used.has(s)) || null;
  const now = new Date().toISOString();
  const agent = {
    id: newId('agent'),
    name: String(name).slice(0, 20),
    role: String(role).slice(0, 40),
    color,
    accent: accent || color,
    kind: 'ai',
    status: 'online',
    bubble: '새로 합류했어요! 잘 부탁드립니다 🙌',
    seat: freeSeat,
    active: true,
    updatedAt: now,
  };
  await env.DB.prepare(
    `INSERT INTO agents
       (id, name, role, color, accent, kind, voice, status, bubble, seat, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  )
    .bind(
      agent.id,
      agent.name,
      agent.role,
      agent.color,
      agent.accent,
      agent.kind,
      'polite',
      agent.status,
      agent.bubble,
      agent.seat,
      now,
      now,
    )
    .run();
  return agent;
}

/** 출첵 1건 기록 + 하루 집계 갱신. 반환값: { record, count } */
export async function addCheckin(env, name) {
  const date = today();
  const at = new Date().toISOString();
  const id = newId('c');
  const previous = await env.DB.prepare('SELECT count FROM checkins WHERE date = ?').bind(date).first();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO checkin_events (id, date, name, at) VALUES (?, ?, ?, ?)').bind(
      id,
      date,
      name,
      at,
    ),
    env.DB.prepare(
      `INSERT INTO checkins (date, count, first_checkin_at, last_checkin_at)
       VALUES (?, 1, ?, ?)
       ON CONFLICT(date) DO UPDATE
         SET count = checkins.count + 1,
             last_checkin_at = excluded.last_checkin_at`,
    ).bind(date, at, at),
  ]);
  return { record: { id, name, at }, count: Number(previous?.count || 0) + 1 };
}
