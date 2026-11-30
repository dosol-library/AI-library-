// ai-office/server/store.mjs
// JSON 파일 기반 저장소 (로컬 개발용). 쓰기는 직렬화되고 원자적(임시파일 → rename)입니다.
// Cloudflare D1 에서는 worker/db.mjs 가 같은 함수 모양으로 SQL 을 씁니다.

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DB_PATH, DATA_DIR, config } from './config.mjs';
import { ROOM, AGENTS, DASHBOARD_ITEMS, DASHBOARD_SUMMARY, SECTIONS, SECTION_KEYS, STATUSES } from './seed.mjs';

let db = null;
let writeChain = Promise.resolve();

export const newId = (prefix = 'di') =>
  `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;

/** 오늘 날짜 — 기원 님 기준(Asia/Seoul) YYYY-MM-DD */
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const clone = (value) => JSON.parse(JSON.stringify(value));

function fresh() {
  const now = new Date().toISOString();
  return {
    version: 2,
    room: { ...ROOM },
    owner: { ...config.roomOwner },
    agents: clone(AGENTS),
    items: DASHBOARD_ITEMS.map((item) => ({
      ...clone(item),
      createdAt: now,
      updatedAt: now,
    })),
    summary: { ...DASHBOARD_SUMMARY, updatedAt: null },
    checkins: [],
    createdAt: now,
  };
}

/** 예전(둥이 오피스) db.json 도 그대로 열리도록 보정합니다. */
function migrate(database) {
  if (!Array.isArray(database.agents)) database.agents = [];
  database.agents = clone(AGENTS); // 도솔 한 명만
  if (!Array.isArray(database.items) || database.items.length === 0) {
    const now = new Date().toISOString();
    database.items = DASHBOARD_ITEMS.map((item) => ({ ...clone(item), createdAt: now, updatedAt: now }));
  }
  if (!database.summary || typeof database.summary !== 'object') {
    database.summary = { ...DASHBOARD_SUMMARY, updatedAt: null };
  }
  if (!Array.isArray(database.checkins)) database.checkins = [];
  database.version = 2;
  return database;
}

export function load() {
  if (db) return db;
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(DB_PATH)) {
    try {
      db = migrate(JSON.parse(readFileSync(DB_PATH, 'utf8')));
    } catch {
      // 깨진 파일은 옆에 백업해 두고 새로 시작합니다.
      renameSync(DB_PATH, `${DB_PATH}.broken-${Date.now()}`);
      db = fresh();
    }
  } else {
    db = fresh();
  }
  persist();
  return db;
}

export function persist() {
  writeChain = writeChain
    .then(async () => {
      const text = JSON.stringify(db, null, 2);
      const tmp = `${DB_PATH}.${process.pid}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, DB_PATH);
    })
    .catch((err) => {
      console.error('[store] 저장 실패:', err.message);
    });
  return writeChain;
}

const mapAgent = (agent) => ({
  id: agent.id,
  name: agent.name,
  role: agent.role,
  color: agent.color,
  accent: agent.accent,
  kind: agent.kind || 'pickle',
  status: agent.status || 'offline',
  bubble: agent.bubble || '',
  updatedAt: agent.updatedAt || null,
});

const mapItem = (item) => ({
  id: item.id,
  section: item.section,
  title: item.title,
  note: item.note || '',
  meta: item.meta && typeof item.meta === 'object' ? item.meta : {},
  status: STATUSES.includes(item.status) ? item.status : 'todo',
  sortOrder: Number(item.sortOrder ?? item.sort_order ?? 0),
  createdAt: item.createdAt || item.created_at || null,
  updatedAt: item.updatedAt || item.updated_at || null,
});

const sortItems = (items) =>
  items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const sectionDiff = SECTION_KEYS.indexOf(a.item.section) - SECTION_KEYS.indexOf(b.item.section);
      if (sectionDiff !== 0) return sectionDiff;
      const orderDiff = Number(a.item.sortOrder || 0) - Number(b.item.sortOrder || 0);
      if (orderDiff !== 0) return orderDiff;
      return a.index - b.index;
    })
    .map(({ item }) => mapItem(item));

export function getTodayCheckin() {
  const database = load();
  const date = today();
  const items = database.checkins.filter((checkin) => checkin.at.slice(0, 10) === date);
  return {
    date,
    count: items.length,
    items: items.map((checkin) => ({ id: checkin.id, at: checkin.at })),
    firstAt: items[0]?.at || null,
    lastAt: items.at(-1)?.at || null,
  };
}

export function getDashboard() {
  const database = load();
  const agent = mapAgent(database.agents[0]);
  const items = sortItems(database.items);
  const sectionCounts = Object.fromEntries(SECTION_KEYS.map((key) => [key, 0]));
  const sectionRemaining = Object.fromEntries(SECTION_KEYS.map((key) => [key, 0]));
  for (const item of items) {
    sectionCounts[item.section] = (sectionCounts[item.section] || 0) + 1;
    if (item.status !== 'done') sectionRemaining[item.section] = (sectionRemaining[item.section] || 0) + 1;
  }
  const summary = {
    weather: database.summary.weather || '',
    highlight: database.summary.highlight || '',
    updatedAt: database.summary.updatedAt || null,
  };
  return {
    room: database.room,
    owner: database.owner,
    agent,
    counts: {
      online: agent?.status === 'online' ? 1 : 0,
      away: agent?.status === 'away' ? 1 : 0,
      offline: agent?.status === 'offline' ? 1 : 0,
    },
    summary,
    sections: SECTIONS,
    items,
    sectionCounts,
    sectionRemaining,
    checkins: getTodayCheckin(),
    serverTime: new Date().toISOString(),
  };
}

export function getAgent(id) {
  const database = load();
  const agent = database.agents.find((entry) => entry.id === id);
  return agent ? mapAgent(agent) : null;
}

export function setAgentStatus(id, { status, bubble } = {}) {
  const database = load();
  const agent = database.agents.find((entry) => entry.id === id);
  if (!agent) return null;
  if (status && ['online', 'away', 'offline'].includes(status)) agent.status = status;
  if (typeof bubble === 'string') agent.bubble = bubble.slice(0, 160);
  agent.updatedAt = new Date().toISOString();
  persist();
  return mapAgent(agent);
}

function nextSortOrder(section) {
  const database = load();
  const list = database.items.filter((item) => item.section === section);
  return list.reduce((max, item) => Math.max(max, Number(item.sortOrder || 0)), 0) + 10;
}

export function addItem(input = {}) {
  const database = load();
  if (!SECTION_KEYS.includes(input.section)) return null;
  const title = String(input.title || '').trim().slice(0, 160);
  if (!title) return null;
  const now = new Date().toISOString();
  const item = {
    id: newId('di'),
    section: input.section,
    title,
    note: String(input.note || '').slice(0, 1200),
    meta: input.meta && typeof input.meta === 'object' ? clone(input.meta) : {},
    status: STATUSES.includes(input.status) ? input.status : 'todo',
    sortOrder: Number.isFinite(Number(input.sortOrder ?? input.sort_order))
      ? Number(input.sortOrder ?? input.sort_order)
      : nextSortOrder(input.section),
    createdAt: now,
    updatedAt: now,
  };
  database.items.push(item);
  persist();
  return mapItem(item);
}

export function updateItem(id, patch = {}) {
  const database = load();
  const item = database.items.find((entry) => entry.id === id);
  if (!item) return null;
  if ('section' in patch && SECTION_KEYS.includes(patch.section)) item.section = patch.section;
  if ('title' in patch) {
    const title = String(patch.title || '').trim().slice(0, 160);
    if (!title) return null;
    item.title = title;
  }
  if ('note' in patch) item.note = String(patch.note || '').slice(0, 1200);
  if ('meta' in patch) {
    const meta = typeof patch.meta === 'string' ? JSON.parse(patch.meta || '{}') : patch.meta;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
    item.meta = clone(meta);
  }
  if ('status' in patch) {
    if (!STATUSES.includes(patch.status)) return null;
    item.status = patch.status;
  }
  if ('sort_order' in patch || 'sortOrder' in patch) {
    const value = Number(patch.sort_order ?? patch.sortOrder);
    if (Number.isFinite(value)) item.sortOrder = value;
  }
  item.updatedAt = new Date().toISOString();
  persist();
  return mapItem(item);
}

export function deleteItem(id) {
  const database = load();
  const index = database.items.findIndex((entry) => entry.id === id);
  if (index === -1) return false;
  database.items.splice(index, 1);
  persist();
  return true;
}

export function setSummary(patch = {}) {
  const database = load();
  const summary = database.summary || { ...DASHBOARD_SUMMARY };
  if (typeof patch.weather === 'string') summary.weather = patch.weather.trim().slice(0, 300);
  if (typeof patch.highlight === 'string') summary.highlight = patch.highlight.trim().slice(0, 300);
  summary.updatedAt = typeof patch.updatedAt === 'string' && patch.updatedAt ? patch.updatedAt : new Date().toISOString();
  database.summary = summary;
  persist();
  return { weather: summary.weather, highlight: summary.highlight, updatedAt: summary.updatedAt };
}

export function addCheckin(name) {
  const database = load();
  const record = { id: newId('c'), name, at: new Date().toISOString() };
  database.checkins.push(record);
  persist();
  return record;
}

export { SECTION_KEYS, STATUSES };
