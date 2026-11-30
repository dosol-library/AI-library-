// ai-office/scripts/test-worker.mjs
// Cloudflare Worker(worker/index.mjs) 를 Node 안에서 그대로 실행해 검증합니다.
//   - D1 바인딩 → Node 22+ 내장 node:sqlite 로 흉내 (migrations/*.sql 을 실제로 적용)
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
const MIGRATIONS_DIR = join(ROOT, 'migrations');
const MIGRATIONS = ['0001_init.sql', '0002_dosol_dashboard.sql'];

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

/** migrations/*.sql 적용 (wrangler d1 migrations apply 와 같은 분할 규칙) */
const applyMigrationFile = async (env, file) => {
  const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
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
for (const file of MIGRATIONS) await applyMigrationFile(env, file);

console.log('· 마이그레이션');
const tables = env.sqlite
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((row) => row.name);
check('테이블 6개', tables, ['agents', 'checkin_events', 'checkins', 'dashboard_items', 'messages', 'meta']);

const itemColumns = env.sqlite
  .prepare("SELECT name FROM pragma_table_info('dashboard_items')")
  .all()
  .map((row) => row.name);
check(
  'dashboard_items 컬럼',
  ['id', 'section', 'title', 'note', 'meta', 'status', 'sort_order', 'created_at', 'updated_at'].every((column) =>
    itemColumns.includes(column),
  ),
  true,
);
check(
  '마이그레이션 후 도솔만 남음',
  env.sqlite.prepare('SELECT id, name, role, status FROM agents ORDER BY id').all(),
  [{ id: 'dosol', name: '도솔', role: '기원 님의 전담 비서', status: 'online' }],
);
check('예전 비서 정리 확인(dosol 외 없음)', env.sqlite.prepare("SELECT COUNT(*) AS n FROM agents WHERE id <> 'dosol'").get().n, 0);
check('요약 시드 있음', typeof env.sqlite.prepare("SELECT value FROM meta WHERE key = 'summary'").get()?.value, 'string');
check('마이그레이션은 seed_version 을 비워 둠', env.sqlite.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get() ?? null, null);

// 같은 마이그레이션을 한 번 더 적용해도 실패하지 않아야 합니다.
let remigrateOk = true;
try {
  for (const file of MIGRATIONS) await applyMigrationFile(env, file);
} catch {
  remigrateOk = false;
}
check('마이그레이션 재적용 안전', remigrateOk, true);

console.log('· 첫 요청 시 자동 시드');
const first = await req(env, '/api/dashboard', { key: API_KEY });
check('첫 요청 200', first.status, 200);
check('도솔 한 명', first.json.agent.id, 'dosol');
check('섹션 5개', first.json.sections.map((section) => section.key), ['today', 'schedule', 'shopping', 'living', 'errands']);
check('시드 항목 17개', first.json.items.length, 17);
check('시드 중복 없음(두 번째 요청)', (await req(env, '/api/dashboard', { key: API_KEY })).json.items.length, 17);
check('섹션 카운트', first.json.sectionCounts, { today: 3, schedule: 4, shopping: 3, living: 5, errands: 2 });
check('방 이름', first.json.room.name, '도솔의 비서실');
check('방 주인', first.json.owner, { id: 'giwon', name: '기원', handle: '@moongiwom1' });
check('오늘 출첵 0', first.json.checkins.count, 0);
check('meta 시드 기록', env.sqlite.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get()?.value, '2');
check('민감정보 없는 시드(주소 패턴 없음)', /402호|계룡로|010-/.test(JSON.stringify(first.json.items)), false);

console.log('· 접근 제어');
check('로그인 없이 /api/dashboard → 401', (await req(env, '/api/dashboard', { auth: false })).status, 401);
const home = await req(env, '/', { auth: false });
check('로그인 없이 화면 → 302', home.status, 302);
check('리다이렉트 대상', home.location, '/login.html');
check('로그인 없이 /index.html → 302', (await req(env, '/index.html', { auth: false })).status, 302);
const loginPage = await req(env, '/login.html', { auth: false });
check('로그인 화면은 열린다(200)', loginPage.status, 200);
check('로그인 화면 안내문', loginPage.text.includes('비밀번호를 입력해 도솔의 비서실로 들어가세요'), true);
check('템플릿 안내문 제거', loginPage.text.includes('OFFICE_PASSWORD'), false);
check('틀린 비밀번호 → 401', (await req(env, '/api/login', { method: 'POST', body: { password: 'nope' }, auth: false })).status, 401);
const login = await req(env, '/api/login', { method: 'POST', body: { password: PASSWORD }, auth: false });
check('맞는 비밀번호 → 200', login.status, 200);
const cookieHeader = login.headers.get('set-cookie') || '';
check('세션 쿠키 HttpOnly/SameSite', /HttpOnly/.test(cookieHeader) && /SameSite=Lax/.test(cookieHeader), true);
check('https 에서 Secure 플래그', /Secure/.test(cookieHeader), true);
check('세션 쿠키로 화면 → 200', (await req(env, '/')).status, 200);
check('세션 쿠키로 /api/dashboard → 200', (await req(env, '/api/dashboard')).status, 200);

console.log('· 정적 파일 (Workers Assets)');
const css = await req(env, '/css/style.css', { auth: false });
check('CSS 200', css.status, 200);
check('CSS content-type', (css.headers.get('content-type') || '').includes('text/css'), true);
const appJs = await req(env, '/js/app.js', { auth: false });
check('app.js 200', appJs.status, 200);
check('app.js 가 /api/dashboard 사용', appJs.text.includes('/api/dashboard'), true);
const image = await req(env, '/img/dosol-office-3d.png', { auth: false });
check('3D 도솔 이미지 200', image.status, 200);
check('없는 파일 → 404 JSON', (await req(env, '/nope.html', { auth: false })).json, { error: 'not_found' });
const escape = await req(env, '/%2e%2e/server/config.mjs', { auth: false });
check('경로 탈출 차단(소스 노출 없음)', [403, 404].includes(escape.status) && !escape.text.includes('OFFICE_PASSWORD'), true);

console.log('· 항목 추가·수정·삭제');
const created = await req(env, '/api/dashboard/items', {
  method: 'POST',
  body: { section: 'schedule', title: '테스트 일정', note: '테스트 메모', meta: { emoji: '🧪', badge: '오늘', tone: 'blue' } },
});
check('201 생성', created.status, 201);
check('제목·섹션', [created.json.item.title, created.json.item.section], ['테스트 일정', 'schedule']);
check('meta JSON 저장', created.json.item.meta, { emoji: '🧪', badge: '오늘', tone: 'blue' });
check('DB 행 확인', env.sqlite.prepare('SELECT section, status FROM dashboard_items WHERE id = ?').get(created.json.item.id), {
  section: 'schedule',
  status: 'todo',
});
check('빈 제목 → 400', (await req(env, '/api/dashboard/items', { method: 'POST', body: { section: 'today', title: ' ' } })).status, 400);
check('잘못된 섹션 → 400', (await req(env, '/api/dashboard/items', { method: 'POST', body: { section: 'x', title: 'y' } })).status, 400);

const itemId = created.json.item.id;
const patched = await req(env, `/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { status: 'done' } });
check('상태 done', patched.json.item.status, 'done');
check('완료 후 남은 일정 4', patched.json.dashboard.sectionRemaining.schedule, 4);
check('잘못된 상태 → 400', (await req(env, `/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { status: 'x' } })).status, 400);
check('없는 항목 → 404', (await req(env, '/api/dashboard/items/ghost', { method: 'PATCH', body: { status: 'done' } })).status, 404);
const noted = await req(env, `/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { note: '도솔: 확인했어요' }, key: API_KEY });
check('API 키로 메모·상태 갱신', [noted.json.item.note, noted.status], ['도솔: 확인했어요', 200]);
check('삭제 200', (await req(env, `/api/dashboard/items/${itemId}`, { method: 'DELETE' })).status, 200);
check('삭제 후 조회 없음', env.sqlite.prepare('SELECT id FROM dashboard_items WHERE id = ?').get(itemId) ?? null, null);
check('없는 항목 삭제 → 404', (await req(env, '/api/dashboard/items/ghost', { method: 'DELETE' })).status, 404);

console.log('· 오늘 요약');
const summary = await req(env, '/api/dashboard/summary', {
  method: 'PUT',
  body: { weather: '대전 맑음 7° / -1°', highlight: '오늘 16:30 미용실' },
  key: API_KEY,
});
check('요약 200', summary.status, 200);
check('요약 저장', [summary.json.summary.weather, summary.json.summary.highlight], ['대전 맑음 7° / -1°', '오늘 16:30 미용실']);
check('meta summary 행 갱신', JSON.parse(env.sqlite.prepare("SELECT value FROM meta WHERE key = 'summary'").get().value).highlight, '오늘 16:30 미용실');

console.log('· 도솔 상태 · 출첵');
const away = await req(env, '/api/agents/dosol/status', { method: 'POST', body: { status: 'away', bubble: '잠깐 자리 비웠어요' }, key: API_KEY });
check('자리비움 반영', [away.json.agent.status, away.json.agent.bubble], ['away', '잠깐 자리 비웠어요']);
check('없는 비서 → 404', (await req(env, '/api/agents/nobody/status', { method: 'POST', body: { status: 'online' }, key: API_KEY })).status, 404);
const ci = await req(env, '/api/checkin', { method: 'POST', body: {} });
check('출첵 카운트 1', ci.json.dashboard.checkins.count, 1);
check('출첵 후 도솔 근무 중', ci.json.dashboard.agent.status, 'online');
const ci2 = await req(env, '/api/checkin', { method: 'POST', body: {} });
check('출첵 누적 2', ci2.json.dashboard.checkins.count, 2);
check('checkins 집계 행', env.sqlite.prepare('SELECT count FROM checkins').get().count, 2);
check('checkin_events 2건', env.sqlite.prepare('SELECT COUNT(*) AS n FROM checkin_events').get().n, 2);

console.log('· 기타');
const health = await req(env, '/api/health', { auth: false });
check('health 200', health.status, 200);
check('health ok', health.json.ok, true);
check('uptime 0 이상', health.json.uptime >= 0, true);
check('없는 API → 404', (await req(env, '/api/nope')).status, 404);
check('로그아웃 200', (await req(env, '/api/logout', { method: 'POST' })).status, 200);
check('로그아웃 후 401', (await req(env, '/api/dashboard')).status, 401);

console.log('· 예전 오피스 데이터 정리');
const legacyEnv = createEnv();
await applyMigrationFile(legacyEnv, '0001_init.sql');
const insertAgent = legacyEnv.sqlite.prepare(
  `INSERT INTO agents (id, name, role, color, accent, kind, voice, status, bubble, seat, active, created_at, updated_at)
   VALUES (?, ?, '', '#000', '#000', 'ai', 'polite', 'online', '', NULL, 1, '2026-01-01', '2026-01-01')`,
);
for (const id of ['doongi', 'gpt', 'claude', 'gemini']) insertAgent.run(id, id);
legacyEnv.sqlite.exec("INSERT INTO meta (key, value, updated_at) VALUES ('seed_version', '1', '2026-01-01')");
await applyMigrationFile(legacyEnv, '0002_dosol_dashboard.sql');
const legacyCookie = cookie;
cookie = '';
await req(legacyEnv, '/api/dashboard', { key: API_KEY });
cookie = legacyCookie;
check(
  '예전 비서 4명 → 도솔만',
  legacyEnv.sqlite.prepare('SELECT id FROM agents ORDER BY id').all().map((row) => row.id),
  ['dosol'],
);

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
check('마이그레이션 파일 2개 존재', MIGRATIONS.every((file) => existsSync(join(MIGRATIONS_DIR, file))), true);

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail === 0 ? 0 : 1);
