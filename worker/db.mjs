// ai-office/worker/db.mjs
// D1(SQLite) 저장소 — server/store.mjs 의 함수들을 같은 모양으로 옮긴 것입니다.
// Worker 코드이므로 node:fs / node:crypto 를 쓰지 않습니다(file/crypto 없음).

import { AGENTS, DASHBOARD_ITEMS, DASHBOARD_SUMMARY, SECTION_KEYS, SECTIONS, STATUSES } from '../server/seed.mjs';

const SEED_KEY = 'seed_version';
const SEED_VERSION = '2';
const SUMMARY_KEY = 'summary';

export const SECTION_ORDER = SECTIONS.map((section) => section.key);

// D1 바인딩(같은 Worker 인스턴스 안에서는 env.DB 객체가 동일)별로 시드 완료를 표시합니다.
const seedState = new WeakMap();

export const newId = (prefix = 'di') => {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
};

/** 오늘 날짜 — 기원 님 기준(Asia/Seoul) YYYY-MM-DD */
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const nowIso = () => new Date().toISOString();

export const agentStatuses = ['online', 'away', 'offline'];

export const mapAgent = (row) =>
  row
    ? {
        id: row.id,
        name: row.name,
        role: row.role,
        color: row.color,
        accent: row.accent,
        kind: row.kind || 'pickle',
        status: row.status || 'offline',
        bubble: row.bubble || '',
        updatedAt: row.updated_at || null,
      }
    : null;

const parseMeta = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const mapItem = (row) => ({
  id: row.id,
  section: row.section,
  title: row.title,
  note: row.note || '',
  meta: parseMeta(row.meta),
  status: STATUSES.includes(row.status) ? row.status : 'todo',
  sortOrder: Number(row.sort_order || 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const summaryRow = (row) => {
  const value = parseMeta(row?.value);
  return {
    weather: typeof value.weather === 'string' ? value.weather : '',
    highlight: typeof value.highlight === 'string' ? value.highlight : '',
    updatedAt: value.updatedAt || null,
  };
};

/**
 * 최초 요청 시 시드.
 *  · agents 는 도솔 한 명만 남깁니다(예전 둥이·지피티·클로드·제미나이는 정리).
 *  · dashboard_items 는 고정 id + INSERT OR IGNORE 라 여러 번 실행해도 중복되지 않습니다.
 *  · summary 는 이미 값이 있으면 건드리지 않습니다(도솔이 갱신한 요약 보존).
 */
export async function ensureSeed(env) {
  if (seedState.get(env.DB)) return;
  const marker = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(SEED_KEY).first();
  if (marker && marker.value === SEED_VERSION) {
    seedState.set(env.DB, true);
    return;
  }

  const now = nowIso();
  const statements = [
    env.DB.prepare("DELETE FROM agents WHERE id <> 'dosol'"),
    ...AGENTS.map((agent) =>
      env.DB.prepare(
        `INSERT INTO agents
           (id, name, role, color, accent, kind, voice, status, bubble, seat, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           role = excluded.role,
           color = excluded.color,
           accent = excluded.accent,
           kind = excluded.kind,
           voice = excluded.voice,
           status = excluded.status,
           bubble = excluded.bubble,
           seat = excluded.seat,
           active = 1,
           updated_at = excluded.updated_at`,
      ).bind(
        agent.id,
        agent.name,
        agent.role || '',
        agent.color || '#E53935',
        agent.accent || agent.color || '#FF8A65',
        agent.kind || 'pickle',
        agent.voice || 'polite',
        agent.status || 'online',
        agent.bubble || '',
        agent.seat || null,
        now,
        now,
      ),
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO meta (key, value, updated_at) VALUES (?, ?, ?)`,
    ).bind(SUMMARY_KEY, JSON.stringify(DASHBOARD_SUMMARY), now),
  ];

  for (const item of DASHBOARD_ITEMS) {
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO dashboard_items
           (id, section, title, note, meta, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        item.id,
        item.section,
        item.title,
        item.note || '',
        JSON.stringify(item.meta || {}),
        STATUSES.includes(item.status) ? item.status : 'todo',
        Number(item.sort_order || 0),
        now,
        now,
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

/** 대시보드 한 화면에 필요한 모든 것: 도솔 상태 · 오늘 요약 · 5개 섹션 항목 · 오늘 출첵 */
export async function getDashboard(env, cfg) {
  await ensureSeed(env);
  const date = today();
  const [agentRow, itemsResult, summaryResult, eventsResult, countRow] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM agents WHERE id = 'dosol'"),
    env.DB.prepare(
      `SELECT * FROM dashboard_items
        ORDER BY CASE section
                   WHEN 'today' THEN 0 WHEN 'schedule' THEN 1 WHEN 'shopping' THEN 2
                   WHEN 'living' THEN 3 WHEN 'errands' THEN 4 ELSE 9 END,
                 sort_order ASC, created_at ASC, rowid ASC`,
    ),
    env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(SUMMARY_KEY),
    env.DB.prepare('SELECT id, at FROM checkin_events WHERE date = ? ORDER BY at ASC, rowid ASC').bind(date),
    env.DB.prepare('SELECT count, first_checkin_at, last_checkin_at FROM checkins WHERE date = ?').bind(date),
  ]);

  const agent = mapAgent((agentRow.results || [])[0] || null);
  const items = (itemsResult.results || []).map(mapItem);
  const counts = Object.fromEntries(SECTION_ORDER.map((key) => [key, 0]));
  const remaining = Object.fromEntries(SECTION_ORDER.map((key) => [key, 0]));
  for (const item of items) {
    counts[item.section] = (counts[item.section] || 0) + 1;
    if (item.status !== 'done') remaining[item.section] = (remaining[item.section] || 0) + 1;
  }

  const events = (eventsResult.results || []).map((row) => ({ id: row.id, at: row.at }));
  const count = Number(countRow.results?.[0]?.count || events.length || 0);

  return {
    room: cfg.room,
    owner: cfg.roomOwner,
    agent,
    counts: { online: agent?.status === 'online' ? 1 : 0, away: agent?.status === 'away' ? 1 : 0, offline: agent?.status === 'offline' ? 1 : 0 },
    summary: summaryRow(summaryResult.results?.[0] || null),
    sections: SECTIONS,
    items,
    sectionCounts: counts,
    sectionRemaining: remaining,
    checkins: {
      date,
      count,
      items: events,
      firstAt: countRow.results?.[0]?.first_checkin_at || events[0]?.at || null,
      lastAt: countRow.results?.[0]?.last_checkin_at || events.at(-1)?.at || null,
    },
    serverTime: nowIso(),
  };
}

export async function getAgent(env, id) {
  await ensureSeed(env);
  const row = await env.DB.prepare('SELECT * FROM agents WHERE id = ?').bind(id).first();
  return mapAgent(row);
}

export async function setAgentStatus(env, id, { status, bubble } = {}) {
  const current = await env.DB.prepare('SELECT id FROM agents WHERE id = ?').bind(id).first();
  if (!current) return null;
  const nextStatus = agentStatuses.includes(status) ? status : null;
  const nextBubble = typeof bubble === 'string' ? bubble.slice(0, 160) : null;
  await env.DB.prepare(
    `UPDATE agents
        SET status = COALESCE(?, status),
            bubble = COALESCE(?, bubble),
            active = 1,
            updated_at = ?
      WHERE id = ?`,
  )
    .bind(nextStatus, nextBubble, nowIso(), id)
    .run();
  return getAgent(env, id);
}

/** 다음 정렬값 — 같은 섹션의 마지막 항목 +10 */
async function nextSortOrder(env, section) {
  const row = await env.DB.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM dashboard_items WHERE section = ?',
  )
    .bind(section)
    .first();
  return Number(row?.max_order || 0) + 10;
}

export async function addItem(env, input = {}) {
  const section = SECTION_KEYS.includes(input.section) ? input.section : null;
  if (!section) return null;
  const title = String(input.title || '').trim().slice(0, 160);
  if (!title) return null;
  const status = STATUSES.includes(input.status) ? input.status : 'todo';
  const note = String(input.note || '').slice(0, 1200);
  const meta = input.meta && typeof input.meta === 'object' ? input.meta : {};
  const sortOrder = Number.isFinite(Number(input.sortOrder ?? input.sort_order))
    ? Number(input.sortOrder ?? input.sort_order)
    : await nextSortOrder(env, section);
  const now = nowIso();
  const item = {
    id: newId('di'),
    section,
    title,
    note,
    meta,
    status,
    sortOrder,
    createdAt: now,
    updatedAt: now,
  };
  await env.DB.prepare(
    `INSERT INTO dashboard_items (id, section, title, note, meta, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(item.id, item.section, item.title, item.note, JSON.stringify(item.meta), item.status, item.sortOrder, now, now)
    .run();
  return item;
}

const ITEM_PATCH_FIELDS = ['section', 'title', 'note', 'meta', 'status', 'sort_order'];

export async function updateItem(env, id, patch = {}) {
  const row = await env.DB.prepare('SELECT * FROM dashboard_items WHERE id = ?').bind(id).first();
  if (!row) return null;
  const next = mapItem(row);
  if ('section' in patch && SECTION_KEYS.includes(patch.section)) next.section = patch.section;
  if ('title' in patch) {
    const title = String(patch.title || '').trim().slice(0, 160);
    if (!title) return null;
    next.title = title;
  }
  if ('note' in patch) next.note = String(patch.note || '').slice(0, 1200);
  if ('meta' in patch) {
    const meta = typeof patch.meta === 'string' ? parseMeta(patch.meta) : patch.meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
    next.meta = meta;
  }
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status)) return null;
    next.status = patch.status;
  }
  if ('sort_order' in patch || 'sortOrder' in patch) {
    const value = Number(patch.sort_order ?? patch.sortOrder);
    if (Number.isFinite(value)) next.sortOrder = value;
  }
  const now = nowIso();
  await env.DB.prepare(
    `UPDATE dashboard_items
        SET section = ?, title = ?, note = ?, meta = ?, status = ?, sort_order = ?, updated_at = ?
      WHERE id = ?`,
  )
    .bind(next.section, next.title, next.note, JSON.stringify(next.meta), next.status, next.sortOrder, now, id)
    .run();
  const updated = await env.DB.prepare('SELECT * FROM dashboard_items WHERE id = ?').bind(id).first();
  return updated ? mapItem(updated) : null;
}

export async function deleteItem(env, id) {
  const row = await env.DB.prepare('SELECT id FROM dashboard_items WHERE id = ?').bind(id).first();
  if (!row) return false;
  await env.DB.prepare('DELETE FROM dashboard_items WHERE id = ?').bind(id).run();
  return true;
}

/** 오늘 한눈에 요약(날씨·한 줄 브리핑) 갱신 — 도솔이 API 키로 호출합니다. */
export async function setSummary(env, patch = {}) {
  const row = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(SUMMARY_KEY).first();
  const current = summaryRow(row);
  const next = { ...current };
  if (typeof patch.weather === 'string') next.weather = patch.weather.trim().slice(0, 300);
  if (typeof patch.highlight === 'string') next.highlight = patch.highlight.trim().slice(0, 300);
  next.updatedAt = typeof patch.updatedAt === 'string' && patch.updatedAt ? patch.updatedAt : nowIso();
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(SUMMARY_KEY, JSON.stringify(next), now)
    .run();
  return next;
}

/** 출첵 1건 기록 + 하루 집계 갱신. 반환값: { record, count } */
export async function addCheckin(env, name) {
  const date = today();
  const at = nowIso();
  const id = newId('c');
  const previous = await env.DB.prepare('SELECT count FROM checkins WHERE date = ?').bind(date).first();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO checkin_events (id, date, name, at) VALUES (?, ?, ?, ?)').bind(id, date, name, at),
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

/** 오늘 출첵 기록만 따로 (출첵 직후 응답에 쓰려고) */
export async function getTodayCheckin(env) {
  const date = today();
  const [events, row] = await env.DB.batch([
    env.DB.prepare('SELECT id, at FROM checkin_events WHERE date = ? ORDER BY at ASC, rowid ASC').bind(date),
    env.DB.prepare('SELECT count, first_checkin_at, last_checkin_at FROM checkins WHERE date = ?').bind(date),
  ]);
  const items = (events.results || []).map((event) => ({ id: event.id, at: event.at }));
  return {
    date,
    count: Number(row.results?.[0]?.count || items.length || 0),
    items,
    firstAt: row.results?.[0]?.first_checkin_at || items[0]?.at || null,
    lastAt: row.results?.[0]?.last_checkin_at || items.at(-1)?.at || null,
  };
}

export { ITEM_PATCH_FIELDS, SECTION_KEYS, STATUSES, SUMMARY_KEY, SEED_VERSION };
