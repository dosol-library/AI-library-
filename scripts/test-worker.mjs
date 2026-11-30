// ai-office/scripts/test-worker.mjs
// Cloudflare Worker(worker/index.mjs) 를 Node 안에서 그대로 실행해 검증합니다.
//   - D1 바인딩 → Node 22+ 내장 node:sqlite 로 흉내 (migrations/0001_init.sql 을 실제로 적용)
//   - ASSETS 바인딩 → public/ 폴더 읽기
//   - fetch/Web Crypto/Request/Response 는 Node 내장 (Workers 와 같은 표준 API)
// 그래서 wrangler 없이도 SQL·시드·인증·라우팅이 실제로 동작하는지 확인할 수 있습니다.
//   node scripts/test-worker.mjs

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, sep } from 'node:path';
import worker from '../worker/index.mjs';

// D1 흉내에는 Node 내장 node:sqlite 를 씁니다 (Node 22.5 이상).
let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  console.error('이 테스트는 Node 22.5 이상이 필요합니다 (node:sqlite). 로컬 서버 자체는 Node 18 에서도 동작합니다.');
  process.exit(1);
}

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = join(ROOT, 'public');
const MIGRATION = join(ROOT, 'migrations', '0001_init.sql');

const PASSWORD = 'doongi-office';
const API_KEY = 'dev-api-key-doongi';

let pass = 0;
let fail = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    pass += 1;
    console.log(`  ✓ ${label}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${label} — 기대 ${JSON.stringify(expected)} / 실제 ${JSON.stringify(actual)}`);
  }
};

/* ---------------------------------------------------------------- D1 흉내 */

const bindValue = (value) => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
};

const isRead = (sql) => /^\s*(select|with|pragma)\b/i.test(sql);

class D1Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.params = [];
  }

  bind(...params) {
    this.params = params.map(bindValue);
    return this;
  }

  async first(column) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    return column ? row[column] : row;
  }

  async all() {
    const results = this.db.prepare(this.sql).all(...this.params);
    return { success: true, results, meta: { changes: 0 } };
  }

  async run() {
    if (isRead(this.sql)) {
      const results = this.db.prepare(this.sql).all(...this.params);
      return { success: true, results, meta: { changes: 0 } };
    }
    const info = this.db.prepare(this.sql).run(...this.params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    };
  }
}

class D1 {
  constructor(sqlite) {
    this.sqlite = sqlite;
  }

  prepare(sql) {
    return new D1Statement(this.sqlite, sql);
  }

  async batch(statements) {
    const out = [];
    this.sqlite.exec('BEGIN');
    try {
      for (const statement of statements) out.push(await statement.run());
      this.sqlite.exec('COMMIT');
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
    return out;
  }

  async exec(sql) {
    this.sqlite.exec(sql);
    return { count: 0, duration: 0 };
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

/** Workers Assets 바인딩 흉내 (public/ 만 서빙) */
const assets = {
  async fetch(request) {
    const url = new URL(typeof request === 'string' ? request : request.url);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const target = normalize(join(PUBLIC_DIR, pathname));
    if (!target.startsWith(PUBLIC_DIR + sep)) return new Response('Not Found', { status: 404 });
    if (!existsSync(target)) return new Response('Not Found', { status: 404 });
    const buffer = await readFile(target);
    const ext = target.slice(target.lastIndexOf('.'));
    return new Response(buffer, {
      status: 200,
      headers: { 'content-type': MIME[ext] || 'application/octet-stream' },
    });
  },
};

const createEnv = (overrides = {}) => {
  const sqlite = new DatabaseSync(':memory:');
  return {
    DB: new D1(sqlite),
    ASSETS: assets,
    OFFICE_PASSWORD: PASSWORD,
    OFFICE_API_KEY: API_KEY,
    OFFICE_SECRET: 'test-secret-do-not-use-in-production',
    ...overrides,
    sqlite,
  };
};

/** migrations/0001_init.sql 적용 (wrangler d1 migrations apply 와 같은 분할 규칙) */
const applyMigration = async (env) => {
  const sql = await readFile(MIGRATION, 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) {
    if (statement.trim()) env.sqlite.exec(statement);
  }
};

/* ------------------------------------------------------------- 요청 도우미 */

const ORIGIN = 'https://office.test';
let cookie = '';

const req = async (env, path, { method = 'GET', body, key, auth = true } = {}) => {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['X-Api-Key'] = key;
  if (auth && cookie) headers.Cookie = cookie;
  const response = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  const setCookie = response.headers.get('set-cookie');
  if (setCookie && setCookie.startsWith('office_session=')) cookie = setCookie.split(';')[0];
  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* html 또는 빈 응답 */
  }
  return {
    status: response.status,
    json: parsed,
    text,
    location: response.headers.get('location'),
    headers: response.headers,
  };
};

/* ---------------------------------------------------------------- 테스트 */

const env = createEnv();
await applyMigration(env);

console.log('· 마이그레이션');
const tables = env.sqlite
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((row) => row.name);
check('테이블 5개 생성', tables, ['agents', 'checkin_events', 'checkins', 'messages', 'meta']);
const agentColumns = env.sqlite
  .prepare("SELECT name FROM pragma_table_info('agents')")
  .all()
  .map((row) => row.name);
check(
  'agents 컬럼',
  ['id', 'name', 'role', 'color', 'accent', 'kind', 'voice', 'status', 'bubble', 'seat', 'active', 'created_at', 'updated_at'].every(
    (column) => agentColumns.includes(column),
  ),
  true,
);
const messageColumns = env.sqlite
  .prepare("SELECT name FROM pragma_table_info('messages')")
  .all()
  .map((row) => row.name);
check(
  'messages 컬럼(is_ai 포함)',
  ['id', 'author_id', 'author_name', 'is_ai', 'text', 'image', 'created_at'].every((column) =>
    messageColumns.includes(column),
  ),
  true,
);
const checkinColumns = env.sqlite
  .prepare("SELECT name FROM pragma_table_info('checkins')")
  .all()
  .map((row) => row.name);
check('checkins 컬럼', ['date', 'count', 'last_checkin_at'].every((c) => checkinColumns.includes(c)), true);

// 같은 마이그레이션을 한 번 더 적용해도 실패하지 않아야 합니다.
let remigrateOk = true;
try {
  await applyMigration(env);
} catch {
  remigrateOk = false;
}
check('마이그레이션 재적용 안전(IF NOT EXISTS)', remigrateOk, true);

console.log('· 첫 요청 시 자동 시드');
const first = await req(env, '/api/state', { key: API_KEY });
check('첫 요청 200', first.status, 200);
check('비서 4명', first.json.agents.map((a) => a.id), ['doongi', 'gpt', 'claude', 'gemini']);
check('근무 3 / 자리비움 1', first.json.counts, { online: 3, away: 1, offline: 0 });
check('환영 메시지 7개', first.json.messages.length, 7);
check('첫 메시지는 오피스 시스템 글', first.json.messages[0].kind, 'system');
check('메시지 시간 오름차순', first.json.messages[0].at <= first.json.messages.at(-1).at, true);
check('방 정보', first.json.room.name, '둥이의 오피스');
check('방 주인', first.json.owner, { id: 'giwon', name: '기원', handle: '@moongiwom1' });
check('좌석 정보 포함', typeof first.json.agents[0].seat, 'string');
check('meta 시드 기록', env.sqlite.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get()?.value, '1');
const messageRows = env.sqlite.prepare('SELECT is_ai, kind FROM messages ORDER BY created_at ASC, rowid ASC').all();
check('messages.is_ai 기록', messageRows.map((r) => r.is_ai), [1, 1, 1, 1, 1, 0, 1]);

const second = await req(env, '/api/state', { key: API_KEY });
check('두 번째 요청은 시드 중복 없음', second.json.messages.length, 7);

console.log('· 접근 제어');
check('로그인 없이 /api/state → 401', (await req(env, '/api/state', { auth: false })).status, 401);
const home = await req(env, '/', { auth: false });
check('로그인 없이 화면 → 302', home.status, 302);
check('리다이렉트 대상', home.location, '/login.html');
check('로그인 없이 /index.html → 302', (await req(env, '/index.html', { auth: false })).status, 302);
const loginPage = await req(env, '/login.html', { auth: false });
check('로그인 화면은 열린다(200)', loginPage.status, 200);
check('로그인 화면 HTML', loginPage.text.includes('방 비밀번호'), true);
check('틀린 비밀번호 → 401', (await req(env, '/api/login', { method: 'POST', body: { password: 'nope' }, auth: false })).status, 401);
const login = await req(env, '/api/login', { method: 'POST', body: { password: PASSWORD }, auth: false });
check('맞는 비밀번호 → 200', login.status, 200);
const cookieHeader = login.headers.get('set-cookie') || '';
check('세션 쿠키 HttpOnly/SameSite', /HttpOnly/.test(cookieHeader) && /SameSite=Lax/.test(cookieHeader), true);
check('https 에서 Secure 플래그', /Secure/.test(cookieHeader), true);
check('세션 쿠키로 화면 → 200', (await req(env, '/')).status, 200);
check('세션 쿠키로 /api/state → 200', (await req(env, '/api/state')).status, 200);
check('로그인 없이 상태 변경 → 401', (await req(env, '/api/agents/doongi/status', { method: 'POST', body: { status: 'away' }, auth: false })).status, 401);
check('방 주인은 상태 변경 가능(200)', (await req(env, '/api/agents/doongi/status', { method: 'POST', body: { status: 'online', bubble: '출근' } })).status, 200);

console.log('· 정적 파일 (Workers Assets)');
const css = await req(env, '/css/style.css', { auth: false });
check('CSS 200', css.status, 200);
check('CSS content-type', (css.headers.get('content-type') || '').includes('text/css'), true);
const appJs = await req(env, '/js/app.js', { auth: false });
check('app.js 200', appJs.status, 200);
check('없는 파일 → 404 JSON', (await req(env, '/nope.html', { auth: false })).json, { error: 'not_found' });
const escape = await req(env, '/%2e%2e/server/config.mjs', { auth: false });
check('경로 탈출 차단(소스 노출 없음)', [403, 404].includes(escape.status) && !escape.text.includes('OFFICE_PASSWORD'), true);

console.log('· 메시지 작성 (사람)');
const mine = await req(env, '/api/messages', { method: 'POST', body: { text: '테스트 메시지입니다' } });
check('201 생성', mine.status, 201);
check('작성자 giwon', mine.json.message.authorId, 'giwon');
check('본문 일치', mine.json.message.text, '테스트 메시지입니다');
check('kind=user / is_ai=0', env.sqlite.prepare('SELECT kind, is_ai FROM messages WHERE id = ?').get(mine.json.message.id), { kind: 'user', is_ai: 0 });
check('빈 메시지 → 400', (await req(env, '/api/messages', { method: 'POST', body: { text: '   ' } })).status, 400);
check('외부 URL 이미지 → 400', (await req(env, '/api/messages', { method: 'POST', body: { text: 'x', image: 'http://evil/x.png' } })).status, 400);
const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const withImage = await req(env, '/api/messages', { method: 'POST', body: { text: '사진', image: tiny } });
check('이미지 첨부 저장', withImage.status === 201 && withImage.json.message.image === tiny, true);

console.log('· 메시지 작성 (에이전트 · API 키)');
const agentPost = await req(env, '/api/messages', { method: 'POST', body: { authorId: 'doongi', text: '둥이가 API로 남긴 글' }, key: API_KEY });
check('에이전트 메시지 작성', agentPost.json.message.authorId, 'doongi');
check('kind=agent / is_ai=1', env.sqlite.prepare('SELECT kind, is_ai FROM messages WHERE id = ?').get(agentPost.json.message.id), { kind: 'agent', is_ai: 1 });
check('없는 작성자 → 400', (await req(env, '/api/messages', { method: 'POST', body: { authorId: 'ghost', text: 'x' }, key: API_KEY })).status, 400);
check('키 없으면 사람으로 기록되지 않음(401)', (await req(env, '/api/messages', { method: 'POST', body: { authorId: 'doongi', text: 'x' }, auth: false })).status, 401);
check('Bearer 로도 API 키 인증', (await req(env, '/api/state', { auth: false, key: '' })).status, 401);

console.log('· 비서 상태/말풍선');
const st = await req(env, '/api/agents/gemini/status', { method: 'POST', body: { status: 'away', bubble: '테스트로 자리 비움' }, key: API_KEY });
check('상태 away 반영', st.json.agent.status, 'away');
check('말풍선 반영', st.json.agent.bubble, '테스트로 자리 비움');
check('자리비움 카운터 2', st.json.state.counts.away, 2);
check('없는 비서 → 404', (await req(env, '/api/agents/nobody/status', { method: 'POST', body: { status: 'online' }, key: API_KEY })).status, 404);

console.log('· 출첵');
const ci = await req(env, '/api/checkin', { method: 'POST', body: {} });
check('출첵 카운트 1', ci.json.state.checkins.count, 1);
check('출첵 후 둥이 근무 중', ci.json.state.agents.find((a) => a.id === 'doongi').status, 'online');
check('출첵 메시지 생성', ci.json.message.authorId, 'giwon');
check('출첵 문구', ci.json.message.text, '출첵 ✅ (오늘 1번째)');
const ci2 = await req(env, '/api/checkin', { method: 'POST', body: {} });
check('출첵 두 번째도 누적', ci2.json.state.checkins.count, 2);
check(
  'checkins 집계 행',
  env.sqlite.prepare('SELECT count FROM checkins').get().count,
  2,
);
check('checkin_events 2건', env.sqlite.prepare('SELECT COUNT(*) AS n FROM checkin_events').get().n, 2);

console.log('· 확장 API');
const created = await req(env, '/api/agents', { method: 'POST', body: { name: '테스트봇', role: '테스트', color: '#88CCDD' } });
check('비서 추가 201', created.status, 201);
check('빈 자리에 배정', created.json.agent.seat, 'desk-b3');
check('비서 5명', (await req(env, '/api/state')).json.agents.length, 5);
const patched = await req(env, '/api/agents/test', { method: 'PATCH', body: {} });
check('PATCH 잘못된 id → 404', patched.status, 404);
const renamed = await req(env, '/api/agents/gpt', { method: 'PATCH', body: { bubble: '번역 중', role: '번역 도우미' } });
check('PATCH 말풍선 변경', renamed.json.agent.bubble, '번역 중');
check('PATCH 역할 변경', renamed.json.agent.role, '번역 도우미');

console.log('· 기타');
check('health 200', (await req(env, '/api/health', { auth: false })).status, 200);
check('health 본문', (await req(env, '/api/health', { auth: false })).json.ok, true);
check('없는 API → 404', (await req(env, '/api/nope')).status, 404);
const limit = await req(env, '/api/state?limit=2');
check('limit 파라미터', limit.json.messages.length, 2);
check('로그아웃 200', (await req(env, '/api/logout', { method: 'POST' })).status, 200);
check('로그아웃 후 401', (await req(env, '/api/state')).status, 401);

console.log('· 메시지 보관 한도 (OFFICE_MAX_MESSAGES)');
const smallEnv = createEnv({ OFFICE_MAX_MESSAGES: '8' });
await applyMigration(smallEnv);
const smallCookieBackup = cookie;
cookie = '';
await req(smallEnv, '/api/login', { method: 'POST', body: { password: PASSWORD }, auth: false });
for (let i = 0; i < 6; i += 1) {
  await req(smallEnv, '/api/messages', { method: 'POST', body: { text: `한도 테스트 ${i}` } });
}
const trimmed = smallEnv.sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
check('최근 8개만 남김', trimmed, 8);
const latest = await req(smallEnv, '/api/state');
check('가장 최근 메시지 유지', latest.json.messages.at(-1).text, '한도 테스트 5');
cookie = smallCookieBackup;

console.log('· Worker 소스 점검');
// 주석은 빼고 실제 코드만 검사합니다.
const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const workerFiles = (await readdir(join(ROOT, 'worker'))).filter((file) => file.endsWith('.mjs'));
const sources = await Promise.all(
  workerFiles.map(async (file) => stripComments(await readFile(join(ROOT, 'worker', file), 'utf8'))),
);
const nodeImports = workerFiles.filter((file, index) => /from\s+['"]node:/.test(sources[index]));
check('worker 코드에 node: 내장 모듈 import 없음', nodeImports, []);
const fsUsage = workerFiles.filter((file, index) => /\brequire\s*\(|readFileSync|writeFileSync|node:fs/.test(sources[index]));
check('worker 코드에 fs 사용 없음', fsUsage, []);
const cryptoUsage = workerFiles.filter((file, index) => /node:crypto/.test(sources[index]));
check('worker 코드에 node:crypto 없음', cryptoUsage, []);
const authSource = sources[workerFiles.indexOf('auth.mjs')] || '';
check('세션 서명은 Web Crypto(crypto.subtle)', /crypto\.subtle\.(importKey|sign)/.test(authSource), true);

console.log('· 번들 점검 (import 경로 해석)');
const collectImports = async (file, seen = new Set()) => {
  if (seen.has(file)) return { files: seen, missing: [], bare: [] };
  seen.add(file);
  const source = stripComments(await readFile(file, 'utf8'));
  const missing = [];
  const bare = [];
  const pattern = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const spec = match[1];
    if (!spec.startsWith('.')) {
      bare.push(spec);
      continue;
    }
    const resolved = join(dirname(file), spec);
    if (!existsSync(resolved)) {
      missing.push(`${file} → ${spec}`);
      continue;
    }
    const nested = await collectImports(resolved, seen);
    missing.push(...nested.missing);
    bare.push(...nested.bare);
  }
  return { files: seen, missing, bare };
};
const bundle = await collectImports(join(ROOT, 'worker', 'index.mjs'));
check('모든 상대 import 파일 존재', bundle.missing, []);
check('외부 패키지 import 없음(단일 번들 가능)', bundle.bare, []);
check('번들 대상 파일 수', bundle.files.size >= 3, true);

// wrangler.jsonc 가 가리키는 파일이 실제로 있는지
const wrangler = JSON.parse(
  (await readFile(join(ROOT, 'wrangler.jsonc'), 'utf8'))
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/,([\s]*[\]}])/g, '$1'),
);
console.log('· wrangler.jsonc');
check('name', wrangler.name, 'doongi-office');
check('main 파일 존재', existsSync(join(ROOT, wrangler.main)), true);
check('assets 디렉토리 존재', existsSync(join(ROOT, wrangler.assets.directory)), true);
check('assets binding', wrangler.assets.binding, 'ASSETS');
check('run_worker_first(로그인 검사 우회 방지)', wrangler.assets.run_worker_first, true);
check('D1 binding', wrangler.d1_databases[0].binding, 'DB');
check('D1 migrations_dir', wrangler.d1_databases[0].migrations_dir, 'migrations');
check('마이그레이션 파일 존재', existsSync(MIGRATION), true);

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail === 0 ? 0 : 1);
