// ai-office/server/seed.mjs
// 「도솔의 비서실」 초기 데이터.
//   · 멤버는 도솔(dosol) 한 명뿐입니다. (빨간 ㄷ 캐릭터 · #E53935 / #FF8A65)
//   · 대시보드는 5개 섹션(today / schedule / shopping / living / errands)으로 고정됩니다.
//   · 초기 데이터에는 자택 상세 주소·지인 연락처·계좌 같은 민감 정보를 넣지 않습니다.

export const ROOM = {
  id: 'office-1',
  name: '도솔의 비서실',
  subtitle: '기원 님 전담 비서 도솔의 1인 오피스',
  openAt: '05:30',
  closeAt: '23:00',
};

/** 좌석 값은 예전 오피스 화면과의 호환용입니다(지금 화면은 쓰지 않음). */
export const AGENTS = [
  {
    id: 'dosol',
    name: '도솔',
    role: '기원 님의 전담 비서',
    color: '#E53935',
    accent: '#FF8A65',
    voice: 'polite',
    status: 'online',
    bubble: '기원 님 일정과 생활 챙기는 중이에요!',
    seat: 'desk-b2',
    active: true,
    kind: 'pickle',
  },
];

/** 대시보드 섹션 정의 — API 응답에 그대로 실려 화면·자동화가 같은 이름을 씁니다. */
export const SECTIONS = [
  { key: 'today', label: '오늘 한눈에', short: '오늘', emoji: '📌', tone: 'blue' },
  { key: 'schedule', label: '일정·리마인더', short: '일정·알림', emoji: '📅', tone: 'rose' },
  { key: 'shopping', label: '쇼핑·쿠폰·배송', short: '쇼핑·배송', emoji: '🛒', tone: 'green' },
  { key: 'living', label: '생활·공과금·루틴', short: '생활·루틴', emoji: '🏠', tone: 'amber' },
  { key: 'errands', label: '도솔 심부름함', short: '심부름함', emoji: '💬', tone: 'violet' },
];

export const SECTION_KEYS = SECTIONS.map((section) => section.key);
export const STATUSES = ['todo', 'doing', 'done'];

/** 오늘 한눈에 요약 기본값 — 도솔이 PUT /api/dashboard/summary 로 덮어씁니다. */
export const DASHBOARD_SUMMARY = {
  weather: '대전 맑음 · 아침 2° / 낮 9° · 미세먼지 보통',
  highlight: '오늘 챙길 일정과 생활 항목을 한 장에 모았어요',
  updatedAt: null,
};

/**
 * 초기 항목. id 는 고정값이라 여러 번 시드해도 중복되지 않습니다(INSERT OR IGNORE).
 * meta: { emoji, badge, tone, due, today } — tone 은 카드 색(blue|green|amber|violet|rose|gray)
 */
export const DASHBOARD_ITEMS = [
  {
    id: 'seed_today_1',
    section: 'today',
    title: '출퇴근 날씨·미세먼지 확인',
    note: '도솔이 아침 브리핑에서 알려드려요. 우산·겉옷까지 같이 챙길게요.',
    meta: { emoji: '☀️', badge: '오늘', tone: 'blue', due: '오늘 05:40 브리핑', today: true },
    status: 'todo',
    sort_order: 10,
  },
  {
    id: 'seed_today_2',
    section: 'today',
    title: '오늘 일정 한 번 더 훑기',
    note: '오전에 도솔이 정리한 일정을 확인해 주세요. 바뀐 게 없는지 제가 다시 볼게요.',
    meta: { emoji: '🗓️', badge: '오늘', tone: 'blue', due: '출근 전 5분', today: true },
    status: 'todo',
    sort_order: 20,
  },
  {
    id: 'seed_today_3',
    section: 'today',
    title: '심부름은 도솔에게 한 줄로',
    note: '맨 아래 심부름함에 남기면 도솔이 확인하고 답글(메모)을 달아요.',
    meta: { emoji: '💬', badge: '안내', tone: 'gray', due: '' },
    status: 'todo',
    sort_order: 30,
  },
  {
    id: 'seed_schedule_1',
    section: 'schedule',
    title: '아침 브리핑',
    note: '평일 05:40 · 주말·공휴일 07:00 에 맞춰 날씨와 일정을 정리해 둬요.',
    meta: { emoji: '🕕', badge: '매일', tone: 'violet', due: '평일 05:40 / 주말 07:00' },
    status: 'todo',
    sort_order: 10,
  },
  {
    id: 'seed_schedule_2',
    section: 'schedule',
    title: '연말 건강보험 스케일링',
    note: '12월 31일까지 · 병원 예약하고 다녀오면 돼요. 남은 날짜는 제가 세어 둘게요.',
    meta: { emoji: '🦷', badge: 'D-31', tone: 'amber', due: '12월 31일 (목)까지' },
    status: 'todo',
    sort_order: 20,
  },
  {
    id: 'seed_schedule_3',
    section: 'schedule',
    title: '연말정산 미리보기 준비',
    note: '국세청 미리보기 12월 오픈 · 필요한 서류 목록을 도솔이 정리해 둘게요.',
    meta: { emoji: '🧾', badge: '12월', tone: 'blue', due: '12월 중' },
    status: 'todo',
    sort_order: 30,
  },
  {
    id: 'seed_schedule_4',
    section: 'schedule',
    title: '자동이체·정기결제 점검',
    note: '쓰지 않는 구독은 정리하고, 빠져나가는 날짜를 한 번에 확인해요.',
    meta: { emoji: '💳', badge: '대기', tone: 'gray', due: '12월 첫째 주' },
    status: 'todo',
    sort_order: 40,
  },
  {
    id: 'seed_shopping_1',
    section: 'shopping',
    title: '12월 정기 장보기',
    note: '생필품 위주로 주말에 한 번 · 장바구니는 도솔이 정리해 둘게요.',
    meta: { emoji: '🛒', badge: '이번 주', tone: 'green', due: '12월 첫째 주말' },
    status: 'todo',
    sort_order: 10,
  },
  {
    id: 'seed_shopping_2',
    section: 'shopping',
    title: '연말 선물 리스트 정리',
    note: '받는 분과 예산만 알려주면 후보를 추려서 올려둘게요.',
    meta: { emoji: '🎁', badge: '대기', tone: 'gray', due: '' },
    status: 'todo',
    sort_order: 20,
  },
  {
    id: 'seed_shopping_3',
    section: 'shopping',
    title: '택배 도착 확인',
    note: '도착 예정 건은 도솔에게 물어보면 운송장까지 바로 확인해 드려요.',
    meta: { emoji: '📦', badge: '진행중', tone: 'amber', due: '' },
    status: 'doing',
    sort_order: 30,
  },
  {
    id: 'seed_living_1',
    section: 'living',
    title: '12월 관리비 납부',
    note: '말일 마감 · 자동이체 계좌 잔액만 확인해 주세요.',
    meta: { emoji: '💡', badge: 'D-1', tone: 'amber', due: '12월 1일 (화)' },
    status: 'todo',
    sort_order: 10,
  },
  {
    id: 'seed_living_2',
    section: 'living',
    title: '세탁기 통세척',
    note: '한 달에 한 번 · 주말에 돌리면 좋아요. 끝나면 제가 알려드릴게요.',
    meta: { emoji: '🧺', badge: '이번 주', tone: 'green', due: '' },
    status: 'todo',
    sort_order: 20,
  },
  {
    id: 'seed_living_3',
    section: 'living',
    title: '베란다 화분 물 주기',
    note: '2~3일에 한 번 · 흙 상태 보고 듬뿍 주세요.',
    meta: { emoji: '🪴', badge: '오늘', tone: 'green', due: '오늘 저녁', today: true },
    status: 'doing',
    sort_order: 30,
  },
  {
    id: 'seed_living_4',
    section: 'living',
    title: '주말 집안일 체크',
    note: '욕실 → 주방 → 바닥 순서로 30분씩 나눠서 해요.',
    meta: { emoji: '🧹', badge: '일요일', tone: 'blue', due: '매주 일요일' },
    status: 'todo',
    sort_order: 40,
  },
  {
    id: 'seed_living_5',
    section: 'living',
    title: '보일러·필터 점검',
    note: '겨울철 가동 전 필터와 배관을 한 번 확인해 두면 좋아요.',
    meta: { emoji: '🔧', badge: '이번 달', tone: 'violet', due: '12월 중' },
    status: 'todo',
    sort_order: 50,
  },
  {
    id: 'seed_errands_1',
    section: 'errands',
    title: '이번 주 도착하는 택배 목록 정리해줘',
    note: '도솔: 운송장 확인해서 도착 순서대로 정리해 둘게요 📦',
    meta: { emoji: '📮', badge: '대기', tone: 'gray', due: '' },
    status: 'todo',
    sort_order: 10,
  },
  {
    id: 'seed_errands_2',
    section: 'errands',
    title: '내일 대전 날씨 알려줘',
    note: '도솔: 내일은 흐리고 아침 3° · 우산은 없어도 괜찮아요 ☁️',
    meta: { emoji: '🌦️', badge: '완료', tone: 'green', due: '' },
    status: 'done',
    sort_order: 20,
  },
];
