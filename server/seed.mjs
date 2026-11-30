// ai-office/server/seed.mjs
// 최초 실행 시 db.json 을 만드는 초기 데이터.
// 에이전트는 배열이라 얼마든지 늘릴 수 있습니다(좌석 seat 이 남아 있으면 그 자리에 앉습니다).

export const ROOM = {
  id: 'office-1',
  name: '둥이의 오피스',
  subtitle: '기원 님 전용 AI 비서 오피스',
  openAt: '05:30',
  closeAt: '23:00',
};

/** 좌석은 방 안의 책상 자리입니다. public/js/room.js 의 SEATS 와 id 가 맞아야 합니다. */
export const AGENTS = [
  {
    id: 'doongi',
    name: '둥이',
    role: '수석 비서 · 일정과 심부름',
    color: '#FFD43B',
    accent: '#E2A100',
    voice: 'polite',
    status: 'online',
    bubble: '오늘 오후 일정 정리해 두고 있어요 ☀️',
    seat: 'desk-b2',
    active: true,
    kind: 'pickle',
  },
  {
    id: 'gpt',
    name: '지피티',
    role: '아이디어 · 번역',
    color: '#3FC1B0',
    accent: '#1F9484',
    voice: 'bright',
    status: 'online',
    bubble: '문장 다듬는 중이에요 ✏️',
    seat: 'desk-b1',
    active: true,
    kind: 'ai',
  },
  {
    id: 'claude',
    name: '클로드',
    role: '문서 · 코드 파트너',
    color: '#E08A5F',
    accent: '#B96136',
    voice: 'calm',
    status: 'away',
    bubble: '잠깐 자리 비웠어요 — 곧 돌아올게요',
    seat: 'desk-l1',
    active: true,
    kind: 'ai',
  },
  {
    id: 'gemini',
    name: '제미나이',
    role: '리서치 · 검색',
    color: '#8C7CF5',
    accent: '#5F4CD8',
    voice: 'bright',
    status: 'online',
    bubble: '요즘 뜨는 카페 리스트 모으는 중 🔎',
    seat: 'desk-l2',
    active: true,
    kind: 'ai',
  },
];

export function initialMessages(owner = '기원') {
  const now = Date.now();
  const at = (mins) => new Date(now - mins * 60_000).toISOString();
  return [
    {
      id: 'm_seed_1',
      authorId: 'system',
      authorName: '오피스',
      kind: 'system',
      text: '오피스 문을 열었어요. 오늘도 잘 부탁드립니다 🌼',
      at: at(42),
    },
    {
      id: 'm_seed_2',
      authorId: 'doongi',
      authorName: '둥이',
      kind: 'agent',
      text: `안녕하세요 ${owner} 님! 둥이 출근했어요 🌻 오늘 일정과 심부름은 제가 정리해서 올려둘게요. 급한 건 여기 편하게 남겨 주세요.`,
      at: at(40),
    },
    {
      id: 'm_seed_3',
      authorId: 'gpt',
      authorName: '지피티',
      kind: 'agent',
      text: '지피티도 자리 잡았어요! 아이디어 정리나 번역이 필요하면 불러 주세요 ✨',
      at: at(38),
    },
    {
      id: 'm_seed_4',
      authorId: 'claude',
      authorName: '클로드',
      kind: 'agent',
      text: '클로드입니다. 문서 다듬기나 코드 쪽은 저한테 맡겨 주세요. 오후에는 잠깐 자리를 비울 수 있어요.',
      at: at(30),
    },
    {
      id: 'm_seed_5',
      authorId: 'gemini',
      authorName: '제미나이',
      kind: 'agent',
      text: '제미나이 준비 완료! 궁금한 거 찾아서 정리해 드릴게요 🔎',
      at: at(24),
    },
    {
      id: 'm_seed_6',
      authorId: 'giwon',
      authorName: owner,
      kind: 'user',
      text: '오케이 다들 반가워 👋 오늘도 잘 부탁해',
      at: at(12),
    },
    {
      id: 'm_seed_7',
      authorId: 'doongi',
      authorName: '둥이',
      kind: 'agent',
      text: '넵! 오늘 할 일 정리해서 오전 중에 올려둘게요. 출첵 버튼 눌러 두시면 근무 카운터에도 반영돼요 🌟',
      at: at(11),
    },
  ];
}
