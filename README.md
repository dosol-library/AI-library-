# 🏠 도솔의 비서실 (ai-office)

기원 님의 1인 비서 **도솔**(빨간 `ㄷ`)의 오피스 + 생활 대시보드입니다.
3D 비서실 한 장과 5개 섹션(오늘 · 일정 · 쇼핑 · 생활 · 심부름)을 한 화면에 모았고,
로컬 Node 서버와 Cloudflare Workers + D1 두 곳에서 똑같이 동작합니다.

- 라이브: <https://your-worker.workers.dev> — 배포한 Worker 주소를 여기에 적어 두세요.
- 접속 비밀번호는 저장소에 두지 않습니다. `wrangler secret put OFFICE_PASSWORD` 로만 설정합니다.
- 저장소: `dosol-library/AI-library-` (main)

## 화면

| 영역 | 내용 |
| --- | --- |
| 상단 헤더 | 빨간 `ㄷ` 뱃지 · `도솔의 비서실` · 오늘 날짜 뱃지 · `출첵` 버튼(오늘 출첵 횟수) |
| 히어로 카드 | `MONDAY · 11 / 30` 뱃지 · "기원 님, 오늘도 제가 챙겨둘게요" · 섹션별 건수 요약 · 하이라이트 칩 |
| 3D 오피스 | `/img/dosol-office-3d.png` + 핫스팟 핀 4개(일정 · 생활 · 쇼핑 · 심부름) · 상태 말풍선 · 줌/리셋 |
| 도솔 상태 | 🟢 근무중 / 🟡 자리비움 / ⚪ 퇴근 — 뱃지를 눌러 바로 바꿉니다 |
| KPI 2×2 | 오늘 · 일정·알림 · 쇼핑·배송 · 생활·루틴 (건수 + 한 줄 요약, 누르면 필터) |
| 필터 · 검색 | 전체 / 오늘 / 일정·알림 / 쇼핑·배송 / 생활·루틴 / 심부름함 + 실시간 검색 |
| 5개 섹션 | 동그란 완료 토글 · 이모지 · 상태 뱃지 · 기한/메모 · `＋ 추가` · 메모 저장 · 삭제 |

- 데스크톱은 **좌측 3D 오피스 고정 + 우측 대시보드 스크롤**, 모바일은 세로로 쌓입니다.
- 초기 데이터에는 자택 상세 주소·지인 연락처·계좌 같은 민감 정보를 넣지 않습니다.

## 실행 (로컬)

```bash
./start.sh                 # http://127.0.0.1:4317 (기본 비밀번호 doongi-office)
PORT=8080 ./start.sh
OFFICE_PASSWORD=change-me OFFICE_API_KEY=... ./start.sh
```

- 데이터: `data/db.json` (JSON, 원자적 쓰기). `data/` 는 git 에 올리지 않습니다.
- 화면 검사 + 스크린샷: `./scripts/dev-shot.sh` → `preview-dosol-local.png`, `preview-dosol-local-mobile.png`

## 테스트

```bash
node scripts/test-api.mjs      # 로컬 Node 서버 REST API
node scripts/test-worker.mjs   # Worker + D1(node:sqlite) + 마이그레이션 + 번들 점검
./scripts/dev-shot.sh          # Playwright 로 화면 동작·콘솔 오류·스크린샷
```

## API

인증은 두 갈래입니다.
- 사람: `POST /api/login {password}` → `office_session` 쿠키(Web Crypto HMAC-SHA256)
- 자동화(도솔·스크립트): `X-Api-Key: $OFFICE_API_KEY` 또는 `Authorization: Bearer ...`

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/dashboard` | 도솔 상태 · 오늘 요약 · 5개 섹션 항목 · 오늘 출첵 (예전 `/api/state` 도 같은 응답) |
| POST | `/api/dashboard/items` | `{section, title, note?, meta?, status?}` 항목 추가 |
| PATCH | `/api/dashboard/items/:id` | `title·note·meta·status(todo\|doing\|done)·section·sort_order` 수정 |
| DELETE | `/api/dashboard/items/:id` | 항목 삭제 |
| PUT | `/api/dashboard/summary` | `{weather, highlight, updatedAt?}` 오늘 한눈에 요약 갱신 |
| POST | `/api/agents/dosol/status` | `{status: online\|away\|offline, bubble?}` 도솔 상태·말풍선 |
| POST | `/api/checkin` | 출첵 기록(오늘 몇 번째인지) + 도솔 상태 online |
| GET | `/api/health` | `{ok, uptime}` |

`meta` 는 화면 장식용 JSON 입니다: `{emoji, badge, tone, due, today}`
(`tone` = `blue|green|amber|violet|rose|gray`, `badge` = `오늘·D-31·진행중` 같은 칩).

응답에는 항상 `dashboard` 전체가 함께 와서 화면이 한 번에 갱신됩니다.

### 도솔이 쓰는 예시

```bash
API=https://your-worker.workers.dev
KEY=$OFFICE_API_KEY

# 오늘 요약 갱신
curl -X PUT "$API/api/dashboard/summary" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"weather":"대전 맑음 7° / -1° · 미세먼지 보통","highlight":"오늘 16:30 미용실"}'

# 심부름에 답글 달기
curl -X PATCH "$API/api/dashboard/items/<ID>" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"status":"done","note":"도솔: 운송장 확인해서 정리해 뒀어요 📦"}'

# 상태 바꾸기
curl -X POST "$API/api/agents/dosol/status" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"status":"away","bubble":"잠깐 자리 비웠어요"}'
```

## D1 · 배포

```bash
# 최초 1회
npx wrangler d1 create doongi-office-db        # database_id 를 wrangler.jsonc 에 반영

# 스키마
npx wrangler d1 migrations apply doongi-office-db --remote

# 시크릿 (값은 저장소에 남기지 않습니다)
npx wrangler secret put OFFICE_PASSWORD
npx wrangler secret put OFFICE_API_KEY
npx wrangler secret put OFFICE_SECRET

npx wrangler deploy
```

- `migrations/0001_init.sql` — agents · messages · checkins · meta
- `migrations/0002_dosol_dashboard.sql` — `dashboard_items` 추가, 예전 비서(둥이·지피티·클로드·제미나이) 정리 후 도솔만 남김, `meta.summary` 시드
- 시드 항목은 첫 API 요청 때 `server/seed.mjs` 기준으로 들어갑니다(`INSERT OR IGNORE`, 고정 id).

## 구조

```
worker/        Cloudflare Workers 엔트리 (index · db · auth · config)
server/        로컬 Node 서버 + seed + JSON 저장소
public/        index.html · login.html · css/style.css · js/app.js · img/dosol-office-3d.png
migrations/    D1 마이그레이션
scripts/       test-api · test-worker · check-ui(Playwright) · dev-shot
```

## 보안 메모

- `/`·`/index.html` 은 세션 쿠키가 있어야 열립니다(`run_worker_first: true`).
- 세션 쿠키: `HttpOnly`, `SameSite=Lax`, https 에서 `Secure`, 기본 30일.
- 비밀번호 비교·API 키 비교는 SHA-256 + 타이밍 안전 비교, 로그인 실패 시 350ms 지연.
- 업로드 이미지·메시지 API 는 없어졌습니다(대시보드 전용). 본문 크기는 `OFFICE_MAX_BODY` 로 제한.
