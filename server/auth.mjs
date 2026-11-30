// ai-office/server/auth.mjs
// 두 가지 접근 경로를 둡니다.
//  1) 방 비밀번호 로그인 → 서명된 세션 쿠키 (사람이 브라우저로 사용)
//  2) API 키 헤더      → 자동화(둥이·스크립트·향후 웹훅)가 상태/메시지를 다루는 경로
// 외부 배포 시에는 이 두 겹에 Cloudflare Access 같은 앞단 보호를 더하면 됩니다.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { config, sessionSecret } from './config.mjs';

const COOKIE = 'office_session';

const sha = (v) => createHash('sha256').update(String(v)).digest();
const safeEqual = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
};

export function checkPassword(password) {
  return safeEqual(sha(password), sha(config.password));
}

export function checkApiKey(key) {
  if (!key) return false;
  return safeEqual(sha(key), sha(config.apiKey));
}

function sign(payload) {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function issueSession() {
  const exp = Date.now() + config.sessionDays * 86_400_000;
  const payload = `v1.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySession(token) {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [v, exp, sig] = parts;
  if (v !== 'v1') return false;
  if (!safeEqual(sig, sign(`${v}.${exp}`))) return false;
  return Number(exp) > Date.now();
}

export function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  for (const chunk of raw.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx === -1) continue;
    out[chunk.slice(0, idx).trim()] = decodeURIComponent(chunk.slice(idx + 1).trim());
  }
  return out;
}

export function sessionCookie(token) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
    config.sessionDays * 86400
  }`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** 요청 주체: { role: 'owner' | 'agent' } 또는 null */
export function identify(req) {
  const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (key && checkApiKey(key)) return { role: 'agent' };
  const cookies = parseCookies(req);
  if (verifySession(cookies[COOKIE])) return { role: 'owner' };
  return null;
}
