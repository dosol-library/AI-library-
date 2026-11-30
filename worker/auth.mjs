// ai-office/worker/auth.mjs
// Cloudflare Workers 런타임용 인증 — server/auth.mjs 와 같은 규칙을 Web Crypto(crypto.subtle)로 구현했습니다.
//  1) 방 비밀번호 로그인 → HMAC-SHA256 서명 세션 쿠키 (사람이 브라우저로 사용)
//  2) API 키 헤더      → 자동화(둥이·스크립트·웹훅) 경로
// node:crypto 를 쓰지 않습니다(Workers 에는 없음).

const COOKIE = 'office_session';
const encoder = new TextEncoder();

/** secret 별 HMAC 키 캐시 (요청마다 importKey 하지 않도록) */
const keyCache = new Map();

async function hmacKey(secret) {
  let key = keyCache.get(secret);
  if (!key) {
    key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    keyCache.set(secret, key);
  }
  return key;
}

const sha256 = async (value) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(value))));

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 길이가 같을 때만 바이트 단위로 비교 (타이밍 차이 완화) */
function safeEqual(a, b) {
  const x = a instanceof Uint8Array ? a : new Uint8Array(a);
  const y = b instanceof Uint8Array ? b : new Uint8Array(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function checkPassword(cfg, password) {
  const [a, b] = await Promise.all([sha256(password), sha256(cfg.password)]);
  return safeEqual(a, b);
}

export async function checkApiKey(cfg, key) {
  if (!key) return false;
  const [a, b] = await Promise.all([sha256(key), sha256(cfg.apiKey)]);
  return safeEqual(a, b);
}

async function sign(cfg, payload) {
  const key = await hmacKey(cfg.secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return base64url(new Uint8Array(sig));
}

export async function issueSession(cfg) {
  const exp = Date.now() + cfg.sessionDays * 86_400_000;
  const payload = `v1.${exp}`;
  return `${payload}.${await sign(cfg, payload)}`;
}

export async function verifySession(cfg, token) {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [version, exp, sig] = parts;
  if (version !== 'v1') return false;
  const expected = await sign(cfg, `${version}.${exp}`);
  if (!safeEqual(sig, expected)) return false;
  return Number(exp) > Date.now();
}

export function parseCookies(request) {
  const raw = request.headers.get('cookie') || '';
  const out = {};
  for (const chunk of raw.split(';')) {
    const idx = chunk.indexOf('=');
    if (idx === -1) continue;
    const name = chunk.slice(0, idx).trim();
    let value = chunk.slice(idx + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      /* 깨진 쿠키는 원문 그대로 */
    }
    out[name] = value;
  }
  return out;
}

export function sessionCookie(cfg, token, secure = true) {
  const flags = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${cfg.sessionDays * 86400}`;
  return `${COOKIE}=${encodeURIComponent(token)}; ${flags}${secure ? '; Secure' : ''}`;
}

export function clearCookie(secure = true) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** 요청 주체: { role: 'owner' | 'agent' } 또는 null */
export async function identify(cfg, request) {
  const header = request.headers.get('x-api-key') || '';
  const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const key = header || bearer;
  if (key && (await checkApiKey(cfg, key))) return { role: 'agent' };
  const cookies = parseCookies(request);
  if (await verifySession(cfg, cookies[COOKIE])) return { role: 'owner' };
  return null;
}
