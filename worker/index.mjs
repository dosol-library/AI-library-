// ai-office/worker/index.mjs
// Cloudflare Workers 엔트리 — server/server.mjs 의 REST API·인증·정적 서빙을 그대로 옮긴 것입니다.
//   정적 파일 : Workers Assets 바인딩(env.ASSETS)
//   데이터     : D1 바인딩(env.DB)  → worker/db.mjs
//   인증       : Web Crypto HMAC-SHA256 세션 쿠키 + X-Api-Key → worker/auth.mjs
// node:fs / node:http 같은 Node 내장 모듈은 쓰지 않습니다.

import { officeConfig } from './config.mjs';
import { clearCookie, identify, checkPassword, issueSession, sessionCookie } from './auth.mjs';
import {
  addCheckin,
  addItem,
  deleteItem,
  ensureSeed,
  getDashboard,
  setAgentStatus,
  setSummary,
  updateItem,
  SECTION_KEYS,
  STATUSES,
} from './db.mjs';

const STARTED_AT = Date.now();

/** /api/health 의 uptime(초). 워커 재시작·시계 오차로 음수나 epoch 값이 나오지 않게 방어합니다. */
function uptimeSeconds() {
  const start = Number(STARTED_AT);
  if (!Number.isFinite(start) || start <= 0 || start > Date.now()) return 0;
  const seconds = (Date.now() - start) / 1000;
  return seconds >= 0 ? Math.round(seconds * 100) / 100 : 0;
}

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });

const httpError = (status, message) => Object.assign(new Error(message), { status });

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
  ['GET', /^\/api\/health$/, async () => json({ ok: true, uptime: uptimeSeconds() })],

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

  ['GET', /^\/api\/dashboard$/, async (request, { cfg, env }) => json(await getDashboard(env, cfg))],

  // 예전 화면·스크립트 호환: /api/state 도 대시보드 전체를 돌려줍니다.
  ['GET', /^\/api\/state$/, async (request, { cfg, env }) => json(await getDashboard(env, cfg))],

  ['POST', /^\/api\/dashboard\/items$/, async (request, { cfg, env }) => {
    const body = await readBody(request, cfg);
    if (!body.section) return json({ error: 'section_required' }, 400);
    if (!String(body.title || '').trim()) return json({ error: 'title_required' }, 400);
    const item = await addItem(env, body);
    if (!item) return json({ error: 'invalid_item' }, 400);
    return json({ ok: true, item, dashboard: await getDashboard(env, cfg) }, 201);
  }],

  ['PATCH', /^\/api\/dashboard\/items\/([\w-]+)$/, async (request, { cfg, env, params }) => {
    const body = await readBody(request, cfg);
    if ('section' in body && !SECTION_KEYS.includes(body.section)) return json({ error: 'invalid_section' }, 400);
    if ('status' in body && !STATUSES.includes(body.status)) return json({ error: 'invalid_status' }, 400);
    const item = await updateItem(env, params[0], body);
    if (!item) return json({ error: 'unknown_item' }, 404);
    return json({ ok: true, item, dashboard: await getDashboard(env, cfg) });
  }],

  ['DELETE', /^\/api\/dashboard\/items\/([\w-]+)$/, async (request, { cfg, env, params }) => {
    const deleted = await deleteItem(env, params[0]);
    if (!deleted) return json({ error: 'unknown_item' }, 404);
    return json({ ok: true, deleted: true, dashboard: await getDashboard(env, cfg) });
  }],

  ['PUT', /^\/api\/dashboard\/summary$/, async (request, { cfg, env }) => {
    const body = await readBody(request, cfg);
    const summary = await setSummary(env, body);
    return json({ ok: true, summary, dashboard: await getDashboard(env, cfg) });
  }],

  ['POST', /^\/api\/agents\/([\w-]+)\/status$/, async (request, { cfg, env, params }) => {
    const body = await readBody(request, cfg);
    const agent = await setAgentStatus(env, params[0], { status: body.status, bubble: body.bubble });
    if (!agent) return json({ error: 'unknown_agent' }, 404);
    return json({ ok: true, agent, dashboard: await getDashboard(env, cfg) });
  }],

  ['POST', /^\/api\/checkin$/, async (request, { cfg, env }) => {
    const dashboard = await getDashboard(env, cfg);
    const ownerName = dashboard.owner.name;
    const { record, count } = await addCheckin(env, ownerName);
    await setAgentStatus(env, 'dosol', {
      status: 'online',
      bubble: '출첵 확인했어요! 오늘 챙길 일정 다시 정리해 둘게요 🌟',
    });
    return json({
      ok: true,
      checkin: { ...record, count },
      dashboard: await getDashboard(env, cfg),
    });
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
      await ensureSeed(env);

      if (pathname.startsWith('/api/')) {
        const actor = await identify(cfg, request);
        if (!PUBLIC_API.has(pathname) && !actor) return json({ error: 'unauthorized' }, 401);
        for (const [method, pattern, handler] of routes) {
          const match = pathname.match(pattern);
          if (match && request.method === method) {
            return await handler(request, {
              cfg,
              env,
              url,
              actor: actor || { role: 'guest' },
              params: match.slice(1),
            });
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
