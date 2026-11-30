// ai-office/server/server.mjs
// 의존성 없는 Node.js HTTP 서버: REST API + 정적 프론트엔드.
// Express/Hono 로 옮기기 쉽도록 라우팅은 표 형태로 단순하게 유지했습니다.
// 응답 모양은 worker/index.mjs(Cloudflare 배포본)와 같습니다.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { config, PUBLIC_DIR } from './config.mjs';
import {
  addCheckin,
  addItem,
  deleteItem,
  getDashboard,
  load,
  setAgentStatus,
  setSummary,
  updateItem,
  SECTION_KEYS,
  STATUSES,
} from './store.mjs';
import { checkPassword, clearCookie, identify, issueSession, sessionCookie } from './auth.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  const isBuffer = Buffer.isBuffer(body);
  const data = isBuffer ? body : typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuffer ? 'application/octet-stream' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

const json = (res, status, obj, headers) =>
  send(res, status, obj, { 'Content-Type': 'application/json; charset=utf-8', ...headers });

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > config.maxBodyBytes) {
      const err = new Error('body_too_large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('invalid_json');
    err.status = 400;
    throw err;
  }
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = normalize(join(PUBLIC_DIR, rel));
  if (!target.startsWith(PUBLIC_DIR + sep) && target !== PUBLIC_DIR) {
    return json(res, 403, { error: 'forbidden' });
  }
  try {
    const buf = await readFile(target);
    const type = MIME[extname(target).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': buf.length,
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  } catch {
    json(res, 404, { error: 'not_found' });
  }
}

/** API 라우트 표: [method, RegExp, handler] */
const routes = [
  ['GET', /^\/api\/health$/, async (req, res) =>
    json(res, 200, { ok: true, uptime: Math.max(0, Math.round(process.uptime() * 100) / 100) })],

  ['POST', /^\/api\/login$/, async (req, res) => {
    const body = await readBody(req);
    if (!checkPassword(body.password || '')) {
      await new Promise((r) => setTimeout(r, 350)); // 무차별 대입 완화
      return json(res, 401, { error: 'wrong_password' });
    }
    json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(issueSession()) });
  }],

  ['POST', /^\/api\/logout$/, async (req, res) =>
    json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() })],

  ['GET', /^\/api\/dashboard$/, async (req, res) => json(res, 200, getDashboard())],

  // 예전 화면·스크립트 호환
  ['GET', /^\/api\/state$/, async (req, res) => json(res, 200, getDashboard())],

  ['POST', /^\/api\/dashboard\/items$/, async (req, res) => {
    const body = await readBody(req);
    if (!body.section) return json(res, 400, { error: 'section_required' });
    if (!String(body.title || '').trim()) return json(res, 400, { error: 'title_required' });
    const item = addItem(body);
    if (!item) return json(res, 400, { error: 'invalid_item' });
    json(res, 201, { ok: true, item, dashboard: getDashboard() });
  }],

  ['PATCH', /^\/api\/dashboard\/items\/([\w-]+)$/, async (req, res, ctx, url, params) => {
    const body = await readBody(req);
    if ('section' in body && !SECTION_KEYS.includes(body.section)) return json(res, 400, { error: 'invalid_section' });
    if ('status' in body && !STATUSES.includes(body.status)) return json(res, 400, { error: 'invalid_status' });
    const item = updateItem(params[0], body);
    if (!item) return json(res, 404, { error: 'unknown_item' });
    json(res, 200, { ok: true, item, dashboard: getDashboard() });
  }],

  ['DELETE', /^\/api\/dashboard\/items\/([\w-]+)$/, async (req, res, ctx, url, params) => {
    if (!deleteItem(params[0])) return json(res, 404, { error: 'unknown_item' });
    json(res, 200, { ok: true, deleted: true, dashboard: getDashboard() });
  }],

  ['PUT', /^\/api\/dashboard\/summary$/, async (req, res) => {
    const body = await readBody(req);
    const summary = setSummary(body);
    json(res, 200, { ok: true, summary, dashboard: getDashboard() });
  }],

  ['POST', /^\/api\/agents\/([\w-]+)\/status$/, async (req, res, ctx, url, params) => {
    const body = await readBody(req);
    const agent = setAgentStatus(params[0], { status: body.status, bubble: body.bubble });
    if (!agent) return json(res, 404, { error: 'unknown_agent' });
    json(res, 200, { ok: true, agent, dashboard: getDashboard() });
  }],

  ['POST', /^\/api\/checkin$/, async (req, res) => {
    const dashboard = getDashboard();
    const ownerName = dashboard.owner.name;
    const record = addCheckin(ownerName);
    setAgentStatus('dosol', {
      status: 'online',
      bubble: '출첵 확인했어요! 오늘 챙길 일정 다시 정리해 둘게요 🌟',
    });
    json(res, 200, {
      ok: true,
      checkin: { ...record, count: getDashboard().checkins.count },
      dashboard: getDashboard(),
    });
  }],
];

const PUBLIC_API = new Set(['/api/health', '/api/login']);

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  try {
    if (pathname.startsWith('/api/')) {
      const ctx = identify(req);
      if (!PUBLIC_API.has(pathname) && !ctx) {
        return json(res, 401, { error: 'unauthorized' });
      }
      for (const [method, pattern, handler] of routes) {
        const match = pathname.match(pattern);
        if (match && req.method === method) {
          return await handler(req, res, ctx || { role: 'guest' }, url, match.slice(1));
        }
      }
      return json(res, 404, { error: 'unknown_api' });
    }

    // 화면(index)은 로그인한 사람에게만
    if (pathname === '/' || pathname === '/index.html') {
      if (!identify(req)) {
        res.writeHead(302, { Location: '/login.html' });
        return res.end();
      }
    }
    return await serveStatic(req, res, pathname);
  } catch (err) {
    if (err.status) return json(res, err.status, { error: err.message });
    console.error('[server]', err);
    json(res, 500, { error: 'internal_error' });
  }
});

load();
server.listen(config.port, config.host, () => {
  const base = `http://${config.host}:${config.port}`;
  console.log('');
  console.log('  🏠  도솔의 비서실이 문을 열었습니다');
  console.log(`      주소      ${base}`);
  console.log(`      방 비밀번호 ${config.password}`);
  console.log(`      API 키     ${config.apiKey}`);
  console.log('      (배포 전 OFFICE_PASSWORD / OFFICE_API_KEY 환경변수로 바꿔 주세요)');
  console.log('');
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
