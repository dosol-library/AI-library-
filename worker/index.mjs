// ai-office/worker/index.mjs
// Cloudflare Workers 엔트리 — server/server.mjs 의 REST API·인증·정적 서빙을 그대로 옮긴 것입니다.
//   정적 파일 : Workers Assets 바인딩(env.ASSETS)
//   데이터     : D1 바인딩(env.DB)  → worker/db.mjs
//   인증       : Web Crypto HMAC-SHA256 세션 쿠키 + X-Api-Key → worker/auth.mjs
// node:fs / node:http 같은 Node 내장 모듈은 쓰지 않습니다.

import { officeConfig } from './config.mjs';
import { clearCookie, identify, checkPassword, issueSession, sessionCookie } from './auth.mjs';
import {
  addAgent,
  addCheckin,
  addMessage,
  ensureSeed,
  getAgent,
  getState,
  setAgentConfig,
  setAgentStatus,
} from './db.mjs';

const STARTED_AT = Date.now();

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });

const httpError = (status, message) => Object.assign(new Error(message), { status });

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,/;

async function readBody(request, cfg) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared && declared > cfg.maxBodyBytes) throw httpError(413, 'body_too_large');
  const text = await request.text();
  if (text.length > cfg.maxBodyBytes) throw httpError(413, 'body_too_large');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, 'invalid_json');
  }
}

const isHttps = (url) => url.protocol === 'https:';

/** API 라우트 표: [method, RegExp, handler] — server/server.mjs 와 같은 순서·같은 응답 */
const routes = [
  ['GET', /^\/api\/health$/, async () =>
    json({ ok: true, uptime: (Date.now() - STARTED_AT) / 1000 })],

  ['POST', /^\/api\/login$/, async (request, { cfg, url }) => {
    const body = await readBody(request, cfg);
    if (!(await checkPassword(cfg, body.password || ''))) {
      await new Promise((resolve) => setTimeout(resolve, 350)); // 무차별 대입 완화
      return json({ error: 'wrong_password' }, 401);
    }
    return json({ ok: true }, 200, {
      'Set-Cookie': sessionCookie(cfg, await issueSession(cfg), isHttps(url)),
    });
  }],

  ['POST', /^\/api\/logout$/, async (request, { cfg, url }) =>
    json({ ok: true }, 200, { 'Set-Cookie': clearCookie(isHttps(url)) })],

  ['GET', /^\/api\/state$/, async (request, { cfg, env, url }) => {
    const limit = Math.min(Number(url.searchParams.get('limit') || 80), 300);
    return json(await getState(env, cfg, { limit }));
  }],

  ['POST', /^\/api\/messages$/, async (request, { cfg, env, actor }) => {
    const body = await readBody(request, cfg);
    const text = String(body.text || '').trim().slice(0, 2000);
    const image = typeof body.image === 'string' ? body.image : null;
    if (!text && !image) return json({ error: 'empty_message' }, 400);
    if (image && !IMAGE_DATA_URL.test(image)) return json({ error: 'unsupported_image' }, 400);
    if (image && image.length > 7_000_000) return json({ error: 'image_too_large' }, 400);

    let authorId = 'giwon';
    let authorName = cfg.roomOwner.name;
    let kind = 'user';

    if (actor.role === 'agent') {
      const requested = body.authorId || 'doongi';
      const agent = await getAgent(env, requested);
      if (!agent) return json({ error: 'unknown_author' }, 400);
      authorId = agent.id;
      authorName = agent.name;
      kind = 'agent';
    }

    const message = await addMessage(env, cfg, { authorId, authorName, kind, text, image });
    return json({ ok: true, message, state: await getState(env, cfg) }, 201);
  }],

  ['POST', /^\/api\/agents\/([\w-]+)\/status$/, async (request, { cfg, env, params }) => {
    const body = await readBody(request, cfg);
    const agent = await setAgentStatus(env, params[0], { status: body.status, bubble: body.bubble });
    if (!agent) return json({ error: 'unknown_agent' }, 404);
    return json({ ok: true, agent, state: await getState(env, cfg) });
  }],

  ['PATCH', /^\/api\/agents\/([\w-]+)$/, async (request, { cfg, env, params }) => {
    const body = await readBody(request, cfg);
    const agent = await setAgentConfig(env, params[0], body);
    if (!agent) return json({ error: 'unknown_agent' }, 404);
    return json({ ok: true, agent, state: await getState(env, cfg) });
  }],

  ['POST', /^\/api\/agents$/, async (request, { cfg, env }) => {
    const body = await readBody(request, cfg);
    if (!body.name) return json({ error: 'name_required' }, 400);
    const agent = await addAgent(env, body);
    return json({ ok: true, agent, state: await getState(env, cfg) }, 201);
  }],

  ['POST', /^\/api\/checkin$/, async (request, { cfg, env }) => {
    const state = await getState(env, cfg, { limit: 1 });
    const ownerName = state.owner.name;
    const { record, count } = await addCheckin(env, ownerName);
    const message = await addMessage(env, cfg, {
      authorId: 'giwon',
      authorName: ownerName,
      kind: 'user',
      text: `출첵 ✅ (오늘 ${count}번째)`,
    });
    const doongi = state.agents.find((agent) => agent.id === 'doongi');
    if (doongi) {
      await setAgentStatus(env, 'doongi', {
        status: 'online',
        bubble: '출첵 확인했어요! 오늘 할 일 정리해서 올려둘게요 🌟',
      });
    }
    return json({ ok: true, checkin: record, message, state: await getState(env, cfg) });
  }],
];

const PUBLIC_API = new Set(['/api/health', '/api/login']);
const GUARDED_PAGES = new Set(['/', '/index.html']);

/** public/ 정적 파일은 Workers Assets 바인딩으로 서빙 */
async function serveStatic(request, env, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return json({ error: 'forbidden' }, 403);
  }
  if (pathname === '' || pathname === '/') pathname = '/index.html';
  const assetUrl = new URL(pathname, url.origin);
  const response = await env.ASSETS.fetch(
    new Request(assetUrl.toString(), { method: request.method === 'HEAD' ? 'HEAD' : 'GET' }),
  );
  if (response.status === 404) return json({ error: 'not_found' }, 404);
  return response;
}

export default {
  async fetch(request, env) {
    const cfg = officeConfig(env);
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      await ensureSeed(env, cfg);

      if (pathname.startsWith('/api/')) {
        const actor = await identify(cfg, request);
        if (!PUBLIC_API.has(pathname) && !actor) return json({ error: 'unauthorized' }, 401);
        for (const [method, pattern, handler] of routes) {
          const match = pathname.match(pattern);
          if (match && request.method === method) {
            return await handler(request, { cfg, env, url, actor: actor || { role: 'guest' }, params: match.slice(1) });
          }
        }
        return json({ error: 'unknown_api' }, 404);
      }

      // 화면(index)은 로그인한 사람에게만 — 미인증이면 로그인 화면으로
      if (GUARDED_PAGES.has(pathname) && !(await identify(cfg, request))) {
        return new Response(null, {
          status: 302,
          headers: { Location: '/login.html', 'Cache-Control': 'no-store' },
        });
      }

      return await serveStatic(request, env, url);
    } catch (err) {
      if (err && err.status) return json({ error: err.message }, err.status);
      console.error('[worker]', err);
      return json({ error: 'internal_error' }, 500);
    }
  },
};
