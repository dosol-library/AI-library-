// ai-office/scripts/test-api.mjs
// 서버를 임시 포트로 띄워 「도솔의 비서실」 REST API 를 검증합니다.
//   node scripts/test-api.mjs            (기본 4399 포트)
//   PORT=4500 OFFICE_PASSWORD=... node scripts/test-api.mjs

import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 4399);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = process.env.OFFICE_PASSWORD || 'doongi-office';
const API_KEY = process.env.OFFICE_API_KEY || 'dev-api-key-doongi';
const DATA_DIR = mkdtempSync(join(tmpdir(), 'office-test-'));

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

const server = spawn(process.execPath, [join(ROOT, 'server', 'server.mjs')], {
  env: { ...process.env, PORT: String(PORT), OFFICE_DATA_DIR: DATA_DIR, HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(d));

let cookie = '';
const req = async (path, { method = 'GET', body, key, auth = true, redirect = 'manual' } = {}) => {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers['X-Api-Key'] = key;
  if (auth && cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie && setCookie.startsWith('office_session=')) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* html 또는 빈 응답 */
  }
  return { status: res.status, json, location: res.headers.get('location') };
};

const waitForServer = async () => {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* 아직 안 떴음 */
    }
    await delay(150);
  }
  throw new Error('서버가 뜨지 않았습니다');
};

try {
  await waitForServer();
  console.log(`· 서버 시작 ${BASE}`);

  console.log('· 접근 제어');
  check('로그인 없이 /api/dashboard → 401', (await req('/api/dashboard', { auth: false })).status, 401);
  const home = await req('/', { auth: false });
  check('로그인 없이 화면 → 302', home.status, 302);
  check('리다이렉트 대상', home.location, '/login.html');
  check('틀린 비밀번호 → 401', (await req('/api/login', { method: 'POST', body: { password: 'nope' }, auth: false })).status, 401);
  check('맞는 비밀번호 → 200', (await req('/api/login', { method: 'POST', body: { password: PASSWORD }, auth: false })).status, 200);
  check('세션 쿠키로 화면 → 200', (await req('/')).status, 200);
  check(
    '로그인 없이 항목 추가 → 401',
    (await req('/api/dashboard/items', { method: 'POST', body: { section: 'today', title: 'x' }, auth: false })).status,
    401,
  );

  console.log('· 대시보드 조회');
  const dash = (await req('/api/dashboard')).json;
  check('도솔 한 명', dash.agent.id, 'dosol');
  check('도솔 이름/역할', [dash.agent.name, dash.agent.role], ['도솔', '기원 님의 전담 비서']);
  check('도솔 색', [dash.agent.color, dash.agent.accent], ['#E53935', '#FF8A65']);
  check('섹션 5개', dash.sections.map((s) => s.key), ['today', 'schedule', 'shopping', 'living', 'errands']);
  check('시드 항목 17개', dash.items.length, 17);
  check('오늘 요약 weather 있음', typeof dash.summary.weather, 'string');
  check('오늘 출첵 0', dash.checkins.count, 0);
  check('섹션별 개수 합 = 전체', Object.values(dash.sectionCounts).reduce((a, b) => a + b, 0), dash.items.length);
  check('예전 비서 없음', dash.items.some((item) => item.id === 'doongi'), false);
  check('민감정보 없는 시드(주소 패턴 없음)', /402호|계룡로/.test(JSON.stringify(dash)), false);
  check('/api/state 도 같은 응답', (await req('/api/state')).json.agent.id, 'dosol');

  console.log('· 항목 추가');
  const created = await req('/api/dashboard/items', {
    method: 'POST',
    body: { section: 'schedule', title: '테스트 일정', note: '테스트 메모', meta: { emoji: '🧪', badge: '오늘', tone: 'blue' } },
  });
  check('201 생성', created.status, 201);
  check('제목 일치', created.json.item.title, '테스트 일정');
  check('섹션 일치', created.json.item.section, 'schedule');
  check('meta 저장', created.json.item.meta.emoji, '🧪');
  const itemId = created.json.item.id;
  check('대시보드에 반영', created.json.dashboard.sectionCounts.schedule, 5);
  check('빈 제목 → 400', (await req('/api/dashboard/items', { method: 'POST', body: { section: 'today', title: '  ' } })).status, 400);
  check('잘못된 섹션 → 400', (await req('/api/dashboard/items', { method: 'POST', body: { section: 'nope', title: 'x' } })).status, 400);

  console.log('· 항목 수정');
  const patched = await req(`/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { status: 'done' } });
  check('상태 done', patched.json.item.status, 'done');
  check('완료 후 남은 일정 4', patched.json.dashboard.sectionRemaining.schedule, 4);
  const noted = await req(`/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { note: '도솔: 확인했어요' } });
  check('메모 수정', noted.json.item.note, '도솔: 확인했어요');
  check('잘못된 상태 → 400', (await req(`/api/dashboard/items/${itemId}`, { method: 'PATCH', body: { status: 'nope' } })).status, 400);
  check('없는 항목 → 404', (await req('/api/dashboard/items/ghost', { method: 'PATCH', body: { status: 'done' } })).status, 404);

  console.log('· API 키(도솔 자동화)');
  const agentAdd = await req('/api/dashboard/items', {
    method: 'POST',
    body: { section: 'errands', title: '도솔이 남긴 심부름', meta: { emoji: '💬', tone: 'violet' } },
    key: API_KEY,
  });
  check('API 키로 항목 추가', agentAdd.status, 201);
  const agentPatch = await req(`/api/dashboard/items/${agentAdd.json.item.id}`, {
    method: 'PATCH',
    body: { status: 'doing', note: '도솔: 지금 확인 중이에요' },
    key: API_KEY,
  });
  check('API 키로 상태·메모 갱신', [agentPatch.json.item.status, agentPatch.json.item.note], ['doing', '도솔: 지금 확인 중이에요']);

  console.log('· 오늘 요약');
  const summary = await req('/api/dashboard/summary', {
    method: 'PUT',
    body: { weather: '대전 맑음 7° / -1°', highlight: '오늘 16:30 미용실' },
    key: API_KEY,
  });
  check('요약 200', summary.status, 200);
  check('날씨 반영', summary.json.summary.weather, '대전 맑음 7° / -1°');
  check('하이라이트 반영', summary.json.dashboard.summary.highlight, '오늘 16:30 미용실');
  check('updatedAt 기록', typeof summary.json.summary.updatedAt, 'string');

  console.log('· 도솔 상태 · 출첵');
  const away = await req('/api/agents/dosol/status', { method: 'POST', body: { status: 'away', bubble: '잠깐 자리 비웠어요' }, key: API_KEY });
  check('자리비움 반영', away.json.agent.status, 'away');
  check('말풍선 반영', away.json.agent.bubble, '잠깐 자리 비웠어요');
  check('없는 비서 → 404', (await req('/api/agents/nobody/status', { method: 'POST', body: { status: 'online' }, key: API_KEY })).status, 404);
  const ci = await req('/api/checkin', { method: 'POST', body: {} });
  check('출첵 카운트 1', ci.json.dashboard.checkins.count, 1);
  check('출첵 후 도솔 근무 중', ci.json.dashboard.agent.status, 'online');
  const ci2 = await req('/api/checkin', { method: 'POST', body: {} });
  check('출첵 누적 2', ci2.json.dashboard.checkins.count, 2);

  console.log('· 항목 삭제');
  check('삭제 200', (await req(`/api/dashboard/items/${itemId}`, { method: 'DELETE' })).status, 200);
  check('삭제 후 대시보드에서 사라짐', (await req('/api/dashboard')).json.items.some((item) => item.id === itemId), false);
  check('없는 항목 삭제 → 404', (await req('/api/dashboard/items/ghost', { method: 'DELETE' })).status, 404);

  console.log('· 기타');
  const health = await req('/api/health', { auth: false });
  check('health 200', health.status, 200);
  check('uptime 0 이상', health.json.uptime >= 0, true);
  check('없는 API → 404', (await req('/api/nope')).status, 404);
  const escape = await fetch(`${BASE}/%2e%2e/server/config.mjs`);
  const escapeBody = await escape.text();
  check('경로 탈출 차단(소스 노출 없음)', [403, 404].includes(escape.status) && !escapeBody.includes('OFFICE_PASSWORD'), true);
  const login = await req('/login.html', { auth: false });
  check('로그인 화면 안내문', login.status === 200, true);
  check('로그아웃 200', (await req('/api/logout', { method: 'POST' })).status, 200);
  check('로그아웃 후 401', (await req('/api/dashboard')).status, 401);
} catch (err) {
  fail += 1;
  console.error('예외:', err.message);
} finally {
  server.kill();
  rmSync(DATA_DIR, { recursive: true, force: true });
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail === 0 ? 0 : 1);
