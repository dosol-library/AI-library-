// ai-office/server/store.mjs
// JSON 파일 기반 저장소. 쓰기는 직렬화되고 원자적(임시파일 → rename)입니다.
// Cloudflare D1 로 옮길 때는 이 파일의 함수들만 SQL 로 바꾸면 됩니다.

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DB_PATH, DATA_DIR, config } from './config.mjs';
import { ROOM, AGENTS, initialMessages } from './seed.mjs';

let db = null;
let writeChain = Promise.resolve();

export const newId = (prefix = 'm') =>
  `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;

function fresh() {
  return {
    version: 1,
    room: { ...ROOM },
    owner: { ...config.roomOwner },
    agents: AGENTS.map((a) => ({ ...a })),
    messages: initialMessages(config.roomOwner.name),
    checkins: [],
    createdAt: new Date().toISOString(),
  };
}

export function load() {
  if (db) return db;
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(DB_PATH)) {
    try {
      db = JSON.parse(readFileSync(DB_PATH, 'utf8'));
    } catch {
      // 깨진 파일은 옆에 백업해 두고 새로 시작합니다.
      renameSync(DB_PATH, `${DB_PATH}.broken-${Date.now()}`);
      db = fresh();
    }
  } else {
    db = fresh();
  }
  // 마이그레이션 여지: 필드 보정
  db.checkins ||= [];
  db.agents ||= [];
  db.messages ||= [];
  persist();
  return db;
}

export function persist() {
  writeChain = writeChain.then(async () => {
    const text = JSON.stringify(db, null, 2);
    const tmp = `${DB_PATH}.${process.pid}.tmp`;
    writeFileSync(tmp, text);
    renameSync(tmp, DB_PATH);
  }).catch((err) => {
    console.error('[store] 저장 실패:', err.message);
  });
  return writeChain;
}

export function getState({ limit = 80 } = {}) {
  const database = load();
  const agents = database.agents
    .filter((a) => a.active !== false)
    .map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      color: a.color,
      accent: a.accent,
      kind: a.kind || 'ai',
      status: a.status || 'offline',
      bubble: a.bubble || '',
      seat: a.seat,
      updatedAt: a.updatedAt || null,
    }));
  const counts = { online: 0, away: 0, offline: 0 };
  for (const a of agents) counts[a.status] = (counts[a.status] || 0) + 1;

  const today = new Date().toISOString().slice(0, 10);
  const checkins = database.checkins.filter((c) => c.at.slice(0, 10) === today);

  return {
    room: database.room,
    owner: database.owner,
    agents,
    counts,
    messages: database.messages.slice(-limit),
    checkins: { date: today, items: checkins, count: checkins.length },
    serverTime: new Date().toISOString(),
  };
}

export function addMessage({ authorId, authorName, kind, text, image }) {
  const database = load();
  const message = {
    id: newId('m'),
    authorId,
    authorName,
    kind,
    text: String(text || ''),
    image: image || null,
    at: new Date().toISOString(),
  };
  database.messages.push(message);
  if (database.messages.length > config.maxMessages) {
    database.messages = database.messages.slice(-config.maxMessages);
  }
  persist();
  return message;
}

export function setAgentStatus(id, { status, bubble }) {
  const database = load();
  const agent = database.agents.find((a) => a.id === id);
  if (!agent) return null;
  if (status && ['online', 'away', 'offline'].includes(status)) agent.status = status;
  if (typeof bubble === 'string') agent.bubble = bubble.slice(0, 160);
  agent.updatedAt = new Date().toISOString();
  persist();
  return agent;
}

export function setAgentConfig(id, patch = {}) {
  const database = load();
  const agent = database.agents.find((a) => a.id === id);
  if (!agent) return null;
  for (const key of ['name', 'role', 'color', 'accent', 'bubble', 'seat', 'active']) {
    if (key in patch) agent[key] = patch[key];
  }
  agent.updatedAt = new Date().toISOString();
  persist();
  return agent;
}

export function addAgent({ name, role = '', color = '#FFC9B5', accent = null, seat = null }) {
  const database = load();
  const id = newId('agent');
  const used = new Set(database.agents.map((a) => a.seat));
  const freeSeat =
    seat ||
    ['desk-b1', 'desk-b2', 'desk-b3', 'desk-l1', 'desk-l2'].find((s) => !used.has(s)) ||
    null;
  const agent = {
    id,
    name: String(name).slice(0, 20),
    role: String(role).slice(0, 40),
    color,
    accent: accent || color,
    kind: 'ai',
    status: 'online',
    bubble: '새로 합류했어요! 잘 부탁드립니다 🙌',
    seat: freeSeat,
    active: true,
    updatedAt: new Date().toISOString(),
  };
  database.agents.push(agent);
  persist();
  return agent;
}

export function addCheckin(name) {
  const database = load();
  const record = { id: newId('c'), name, at: new Date().toISOString() };
  database.checkins.push(record);
  persist();
  return record;
}
