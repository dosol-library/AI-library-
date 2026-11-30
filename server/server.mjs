// ai-office/server/server.mjs
// 의존성 없는 Node.js HTTP 서버: REST API + 정적 프론트엔드.
// Express/Hono 로 옮기기 쉽도록 라우팅은 표 형태로 단순하게 유지했습니다.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { config, PUBLIC_DIR } from './config.mjs';
import {
  addAgent,
  addCheckin,
  addMessage,
  getState,
  load,
  setAgentConfig,
  setAgentStatus,
} from './store.mjs';
import {
  checkPassword,
  clearCookie,
  identify,
  issueSession,
  sessionCookie,
} from './auth.mjs';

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
  ['GET', /^\/api\/health$/, async (req, res) => json(res, 200, { ok: true, uptime: process.uptime() })],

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

  ['GET', /^\/api\/state$/, async (req, res, ctx, url) => {
    const limit = Math.min(Number(url.searchParams.get('limit') || 80), 300);
    json(res, 200, getState({ limit }));
  }],

  ['POST', /^\/api\/messages$/, async (req, res, ctx) => {
    const body = await readBody(req);
    const text = String(body.text || '').trim().slice(0, 2000);
    const image = typeof body.image === 'string' ? body.image : null;
    if (!text && !image) return json(res, 400, { error: 'empty_message' });
    if (image && !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(image)) {
      return json(res, 400, { error: 'unsupported_image' });
    }
    if (image && image.length > 7_000_000) return json(res, 400, { error: 'image_too_large' });

    let authorId = 'giwon';
    let authorName = getState().owner.name;
    let kind = 'user';

    if (ctx.role === 'agent') {
      const requested = body.authorId || 'doongi';
      const agent = getState({ limit: 1 }).agents.find((a) => a.id === requested);
      if (!agent) return json(res, 400, { error: 'unknown_author' });
      authorId = agent.id;
      authorName = agent.name;
      kind = 'agent';
    }
    const message = addMessage({ authorId, authorName, kind, text, image });
    json(res, 201, { ok: true, message, state: getState() });
  }],

  ['POST', /^\/api\/agents\/([\w-]+)\/status$/, async (req, res, ctx, url, params) => {
    const body = await readBody(req);
    const agent = setAgentStatus(params[0], {
      status: body.status,
      bubble: body.bubble,
    });
    if (!agent) return json(res, 404, { error: 'unknown_agent' });
    json(res, 200, { ok: true, agent, state: getState() });
  }],

  ['PATCH', /^\/api\/agents\/([\w-]+)$/, async (req, res, ctx, url, params) => {
    const body = await readBody(req);
    const agent = setAgentConfig(params[0], body);
    if (!agent) return json(res, 404, { error: 'unknown_agent' });
    json(res, 200, { ok: true, agent, state: getState() });
  }],

  ['POST', /^\/api\/agents$/, async (req, res) => {
    const body = await readBody(req);
    if (!body.name) return json(res, 400, { error: 'name_required' });
    const agent = addAgent(body);
    json(res, 201, { ok: true, agent, state: getState() });
  }],

  ['POST', /^\/api\/checkin$/, async (req, res, ctx) => {
    const state = getState();
    const ownerName = state.owner.name;
    const record = addCheckin(ownerName);
    const message = addMessage({
      authorId: 'giwon',
      authorName: ownerName,
      kind: 'user',
      text: `출첵 ✅ (오늘 ${state.checkins.count + 1}번째)`,
    });
    const doongi = state.agents.find((a) => a.id === 'doongi');
    if (doongi) {
      setAgentStatus('doongi', {
        status: 'online',
        bubble: '출첵 확인했어요! 오늘 할 일 정리해서 올려둘게요 🌟',
      });
    }
    json(res, 200, { ok: true, checkin: record, message, state: getState() });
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
  console.log('  🏢  AI 비서 오피스가 문을 열었습니다');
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
