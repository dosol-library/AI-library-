// ai-office/scripts/test-api.mjs
// 서버를 임시 포트로 띄워 REST API 전체를 검증합니다.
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
  check('로그인 없이 /api/state → 401', (await req('/api/state', { auth: false })).status, 401);
  const home = await req('/', { auth: false });
  check('로그인 없이 화면 → 302', home.status, 302);
  check('리다이렉트 대상', home.location, '/login.html');
  check('틀린 비밀번호 → 401', (await req('/api/login', { method: 'POST', body: { password: 'nope' }, auth: false })).status, 401);
  check('맞는 비밀번호 → 200', (await req('/api/login', { method: 'POST', body: { password: PASSWORD }, auth: false })).status, 200);
  check('세션 쿠키로 화면 → 200', (await req('/')).status, 200);
  check('로그인 없이 상태 변경 → 401', (await req('/api/agents/doongi/status', { method: 'POST', body: { status: 'away' }, auth: false })).status, 401);
  check('방 주인은 상태 변경 가능(200)', (await req('/api/agents/doongi/status', { method: 'POST', body: { status: 'online', bubble: '출근' } })).status, 200);

  console.log('· 상태 조회');
  const state = (await req('/api/state')).json;
  check('비서 4명', state.agents.map((a) => a.id), ['doongi', 'gpt', 'claude', 'gemini']);
  check('근무 3 / 자리비움 1', state.counts, { online: 3, away: 1, offline: 0 });
  check('시드 메시지 있음', state.messages.length >= 7, true);
  check('좌석 정보 포함', typeof state.agents[0].seat, 'string');

  console.log('· 메시지 작성 (사람)');
  const mine = await req('/api/messages', { method: 'POST', body: { text: '테스트 메시지입니다' } });
  check('201 생성', mine.status, 201);
  check('작성자 giwon', mine.json.message.authorId, 'giwon');
  check('본문 일치', mine.json.message.text, '테스트 메시지입니다');
  check('빈 메시지 → 400', (await req('/api/messages', { method: 'POST', body: { text: '   ' } })).status, 400);
  check('외부 URL 이미지 → 400', (await req('/api/messages', { method: 'POST', body: { text: 'x', image: 'http://evil/x.png' } })).status, 400);
  const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const withImage = await req('/api/messages', { method: 'POST', body: { text: '사진', image: tiny } });
  check('이미지 첨부 저장', withImage.status === 201 && withImage.json.message.image === tiny, true);

  console.log('· 메시지 작성 (에이전트 · API 키)');
  const agentPost = await req('/api/messages', { method: 'POST', body: { authorId: 'doongi', text: '둥이가 API로 남긴 글' }, key: API_KEY });
  check('에이전트 메시지 작성', agentPost.json.message.authorId, 'doongi');
  check('없는 작성자 → 400', (await req('/api/messages', { method: 'POST', body: { authorId: 'ghost', text: 'x' }, key: API_KEY })).status, 400);
  check('키 없으면 사람으로 기록되지 않음(401)', (await req('/api/messages', { method: 'POST', body: { authorId: 'doongi', text: 'x' }, auth: false })).status, 401);

  console.log('· 비서 상태/말풍선');
  const st = await req('/api/agents/gemini/status', { method: 'POST', body: { status: 'away', bubble: '테스트로 자리 비움' }, key: API_KEY });
  check('상태 away 반영', st.json.agent.status, 'away');
  check('말풍선 반영', st.json.agent.bubble, '테스트로 자리 비움');
  check('자리비움 카운터 2', st.json.state.counts.away, 2);
  check('없는 비서 → 404', (await req('/api/agents/nobody/status', { method: 'POST', body: { status: 'online' }, key: API_KEY })).status, 404);

  console.log('· 출첵');
  const ci = await req('/api/checkin', { method: 'POST', body: {} });
  check('출첵 카운트 1', ci.json.state.checkins.count, 1);
  check('출첵 후 둥이 근무 중', ci.json.state.agents.find((a) => a.id === 'doongi').status, 'online');
  check('출첵 메시지 생성', ci.json.message.authorId, 'giwon');
  const ci2 = await req('/api/checkin', { method: 'POST', body: {} });
  check('출첵 두 번째도 누적', ci2.json.state.checkins.count, 2);

  console.log('· 확장 API');
  const created = await req('/api/agents', { method: 'POST', body: { name: '테스트봇', role: '테스트', color: '#88CCDD' } });
  check('비서 추가 201', created.status, 201);
  check('빈 자리에 배정', created.json.agent.seat, 'desk-b3');
  check('비서 5명', (await req('/api/state')).json.agents.length, 5);
  const patched = await req('/api/agents/test', { method: 'PATCH', body: {} });
  check('PATCH 잘못된 id → 404', patched.status, 404);

  console.log('· 기타');
  check('health 200', (await req('/api/health', { auth: false })).status, 200);
  check('없는 API → 404', (await req('/api/nope')).status, 404);
  const escape = await fetch(`${BASE}/%2e%2e/server/config.mjs`);
  const escapeBody = await escape.text();
  check('경로 탈출 차단(소스 노출 없음)', [403, 404].includes(escape.status) && !escapeBody.includes('OFFICE_PASSWORD'), true);
  check('로그아웃 200', (await req('/api/logout', { method: 'POST' })).status, 200);
  check('로그아웃 후 401', (await req('/api/state')).status, 401);
} catch (err) {
  fail += 1;
  console.error('예외:', err.message);
} finally {
  server.kill();
  rmSync(DATA_DIR, { recursive: true, force: true });
}

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail === 0 ? 0 : 1);
