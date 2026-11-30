// ai-office/server/config.mjs
// 모든 설정은 환경변수로 덮어쓸 수 있습니다. (배포 시 Cloudflare/Vercel 환경변수와 같은 역할)

import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const PUBLIC_DIR = join(ROOT, 'public');
export const DATA_DIR = process.env.OFFICE_DATA_DIR || join(ROOT, 'data');
export const DB_PATH = join(DATA_DIR, 'db.json');
export const SECRET_PATH = join(DATA_DIR, '.session-secret');

/** 세션 쿠키 서명용 시크릿. 없으면 한 번 만들어 파일에 보관합니다. */
export function sessionSecret() {
  if (process.env.OFFICE_SECRET) return process.env.OFFICE_SECRET;
  mkdirSync(DATA_DIR, { recursive: true });
  try {
    return readFileSync(SECRET_PATH, 'utf8').trim();
  } catch {
    const secret = randomBytes(32).toString('hex');
    writeFileSync(SECRET_PATH, secret, { mode: 0o600 });
    return secret;
  }
}

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 4317),

  // 방 비밀번호 (브라우저 로그인). 기본값은 로컬 테스트용이며 배포 전 반드시 바꾸세요.
  password: process.env.OFFICE_PASSWORD || 'doongi-office',

  // 자동화(둥이·스크립트)가 쓰는 API 키. 브라우저 로그인 없이 에이전트 API를 호출할 수 있습니다.
  apiKey: process.env.OFFICE_API_KEY || 'dev-api-key-doongi',

  // 로그인 세션 유지 시간(일)
  sessionDays: Number(process.env.OFFICE_SESSION_DAYS || 30),

  // 메시지/이미지 제한
  maxBodyBytes: Number(process.env.OFFICE_MAX_BODY || 8 * 1024 * 1024),
  maxMessages: Number(process.env.OFFICE_MAX_MESSAGES || 500),

  roomOwner: { id: 'giwon', name: '기원', handle: '@moongiwom1' },
};
