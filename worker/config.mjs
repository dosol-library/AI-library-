// ai-office/worker/config.mjs
// Cloudflare Worker 런타임 설정. 모든 값은 wrangler 시크릿/변수(env)로 덮어쓸 수 있습니다.
//   npx wrangler secret put OFFICE_PASSWORD / OFFICE_API_KEY / OFFICE_SECRET
// 기본값은 로컬 `wrangler dev` 편의용이며, 배포 전에는 반드시 바꿔 주세요.

/** 방 정보 (server/seed.mjs 의 ROOM 과 같은 값) */
export const ROOM = {
  id: 'office-1',
  name: '도솔의 비서실',
  subtitle: '기원 님 전담 비서 도솔의 1인 오피스',
  openAt: '05:30',
  closeAt: '23:00',
};

/** 방 주인 (server/config.mjs 의 roomOwner 와 같은 값) */
export const ROOM_OWNER = { id: 'giwon', name: '기원', handle: '@moongiwom1' };

const DEFAULT_PASSWORD = 'doongi-office';
const DEFAULT_API_KEY = 'dev-api-key-doongi';

let warnedAboutSecret = false;

/** env → 요청마다 쓰는 설정 객체 */
export function officeConfig(env = {}) {
  const password = env.OFFICE_PASSWORD || DEFAULT_PASSWORD;
  let secret = env.OFFICE_SECRET;
  if (!secret) {
    // OFFICE_SECRET 이 없으면 세션 서명 키를 비밀번호에서 유도합니다.
    // (로컬·미리보기에서 로그인이 막히지 않게 하는 안전장치 — 운영 배포에서는 꼭 secret 으로 지정하세요.)
    secret = `office-session-v1:${password}`;
    if (!warnedAboutSecret) {
      warnedAboutSecret = true;
      console.warn('[office] OFFICE_SECRET 이 없어 세션 키를 OFFICE_PASSWORD 에서 유도합니다. 운영 배포에서는 `wrangler secret put OFFICE_SECRET` 을 실행하세요.');
    }
  }
  return {
    room: ROOM,
    roomOwner: ROOM_OWNER,
    password,
    apiKey: env.OFFICE_API_KEY || DEFAULT_API_KEY,
    secret,
    sessionDays: Number(env.OFFICE_SESSION_DAYS || 30),
    maxBodyBytes: Number(env.OFFICE_MAX_BODY || 8 * 1024 * 1024),
    maxMessages: Number(env.OFFICE_MAX_MESSAGES || 500),
  };
}
