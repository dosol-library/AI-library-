// ai-office/public/js/room.js
// 아이소메트릭(2:1) 방을 SVG로 그립니다. 외부 이미지 없이 도형만 사용합니다.

import { spriteSVG } from './avatar.js';

export const U = 40;                       // 타일 한 칸 = 40px
const COS = Math.cos(Math.PI / 6);          // 0.866
const SIN = 0.5;

export const SCENE = { W: 10, D: 10, wallH: 3.2, floorT: 0.34 };
export const VIEWBOX = { x: -386, y: -168, w: 772, h: 592 };

const n = (v) => Number(v.toFixed(2));

/** 월드 좌표(x,y,z) → 화면 좌표 */
export function pt(x, y, z = 0) {
  return [(x - y) * COS * U, (x + y) * SIN * U - z * U];
}

/* ---------- 색 ---------- */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
function rgbToHex([r, g, b]) {
  const c = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export function tone(hex, f) {
  const rgb = hexToRgb(hex);
  if (f >= 0) return rgbToHex(rgb.map((c) => c + (255 - c) * f));
  return rgbToHex(rgb.map((c) => c * (1 + f)));
}

/* ---------- 기본 도형 ---------- */
const pts = (arr) => arr.map(([x, y, z]) => `${n(pt(x, y, z)[0])},${n(pt(x, y, z)[1])}`).join(' ');
export const poly = (arr, attrs = '') => `<polygon points="${pts(arr)}" ${attrs}/>`;

export function box(x1, y1, z1, x2, y2, z2, color, opts = {}) {
  const { stroke = 'none', opacity = 1 } = opts;
  const top = tone(color, 0.15);
  const s = stroke === 'none' ? '' : `stroke="${stroke}" stroke-width="1"`;
  return `<g opacity="${opacity}">
    ${poly([[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]], `fill="${tone(color, -0.16)}" ${s}`)}
    ${poly([[x2, y1, z1], [x2, y2, z1], [x2, y2, z2], [x2, y1, z2]], `fill="${color}" ${s}`)}
    ${poly([[x1, y1, z2], [x2, y1, z2], [x2, y2, z2], [x1, y2, z2]], `fill="${top}" ${s}`)}
  </g>`;
}

function floorEllipse(cx, cy, r, attrs) {
  const [sx, sy] = pt(cx, cy, 0);
  return `<ellipse cx="${n(sx)}" cy="${n(sy)}" rx="${n(r * Math.SQRT2 * COS * U)}" ry="${n(
    r * Math.SQRT2 * SIN * U
  )}" ${attrs}/>`;
}

const shadow = (cx, cy, r, opacity = 0.18) =>
  floorEllipse(cx, cy, r, `fill="#6B3A22" opacity="${opacity}" filter="url(#softBlur)"`);

/* ---------- 벽면 도형 ---------- */
const wallPoint = (plane, u, v) => (plane === 'y0' ? pt(u, 0, v) : pt(0, u, v));
function wallPoly(plane, arr, attrs) {
  const p = arr.map(([u, v]) => {
    const [x, y] = wallPoint(plane, u, v);
    return `${n(x)},${n(y)}`;
  });
  return `<polygon points="${p.join(' ')}" ${attrs}/>`;
}
const wallRect = (plane, u1, u2, v1, v2, attrs) =>
  wallPoly(plane, [[u1, v1], [u2, v1], [u2, v2], [u1, v2]], attrs);
function wallEllipse(plane, u, v, ru, rv, attrs) {
  const arr = [];
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    arr.push([u + Math.cos(a) * ru, v + Math.sin(a) * rv]);
  }
  return wallPoly(plane, arr, attrs);
}

/* ---------- 가구 ---------- */
function plant(x, y, scale = 1, pot = '#EDAF86') {
  const r = 0.26 * scale;
  const h = 0.42 * scale;
  const leaf = (dx, dz, rx, ry, rot, color) => {
    const [sx, sy] = pt(x + dx * scale, y, h + dz * scale);
    return `<ellipse cx="${n(sx)}" cy="${n(sy)}" rx="${n(rx * scale)}" ry="${n(
      ry * scale
    )}" fill="${color}" transform="rotate(${rot} ${n(sx)} ${n(sy)})"/>`;
  };
  return [
    shadow(x, y, r * 1.5, 0.12),
    box(x - r, y - r, 0, x + r, y + r, h, pot),
    box(x - r - 0.03, y - r - 0.03, h - 0.05, x + r + 0.03, y + r + 0.03, h + 0.02, tone(pot, -0.08)),
    leaf(-0.28, 0.62, 10, 15, -30, '#8CC47F'),
    leaf(0.3, 0.72, 9, 14, 24, '#9BD08C'),
    leaf(0, 1.05, 8, 13, -4, '#7EBB72'),
    leaf(-0.4, 0.95, 7, 11, -52, '#75B26B'),
    leaf(0.42, 0.42, 7, 11, 44, '#93C986'),
  ].join('');
}

/**
 * 책상. axis='x' 면 길이 방향이 x축(뒷벽 쪽), axis='y' 면 y축(왼쪽 벽 쪽).
 * dir 은 직원이 앉은 쪽 부호입니다.
 */
function desk({ x1, y1, x2, y2, axis = 'y', dir = 1, occupied = false, tint = '#FBE3C9' }) {
  const alongX = axis === 'x';
  // a = 길이 방향 좌표, b = 깊이 방향 좌표
  const a1 = alongX ? x1 : y1;
  const a2 = alongX ? x2 : y2;
  const b1 = alongX ? y1 : x1;
  const b2 = alongX ? y2 : x2;
  const B = (aa1, aa2, bb1, bb2, z1, z2, color, opts) =>
    alongX ? box(aa1, bb1, z1, aa2, bb2, z2, color, opts) : box(bb1, aa1, z1, bb2, aa2, z2, color, opts);
  const P = (aa, bb, z) => (alongX ? pt(aa, bb, z) : pt(bb, aa, z));

  const out = [];
  const cx = (a1 + a2) / 2;
  out.push(shadow(alongX ? cx : (b1 + b2) / 2, alongX ? (b1 + b2) / 2 : cx, 0.85, 0.13));
  const TOP = 0.82;
  // 다리
  for (const [aa, bb] of [[a1 + 0.07, b1 + 0.07], [a2 - 0.07, b1 + 0.07], [a1 + 0.07, b2 - 0.07], [a2 - 0.07, b2 - 0.07]]) {
    out.push(B(aa - 0.05, aa + 0.05, bb - 0.05, bb + 0.05, 0, TOP, '#DFAF83'));
  }
  // 상판 + 앞판
  out.push(B(a1, a2, b1, b2, TOP, TOP + 0.09, tint));
  out.push(B(a1, a2, b1, b2, TOP + 0.09, TOP + 0.1, tone(tint, -0.22)));
  out.push(B(a1 + 0.03, a2 - 0.03, dir > 0 ? b2 - 0.12 : b1, dir > 0 ? b2 : b1 + 0.12, 0.42, TOP, '#E9BE95'));

  const near = dir > 0 ? b1 : b2;      // 직원 쪽
  const far = dir > 0 ? b2 : b1;       // 모니터 쪽
  const inward = (v) => (dir > 0 ? v : -v);

  // 키보드 / 컵 / 작은 화분
  out.push(B(cx - 0.3, cx + 0.3, near + inward(0.16), near + inward(0.5), TOP + 0.09, TOP + 0.12, '#FFF8EE'));
  out.push(B(a2 - 0.46, a2 - 0.3, near + inward(0.16), near + inward(0.32), TOP + 0.09, TOP + 0.22, '#FF9FAE'));
  out.push(B(a1 + 0.16, a1 + 0.36, far + inward(0.12), far + inward(0.32), TOP + 0.09, TOP + 0.24, '#EFB48D'));

  // 모니터 (직원 반대쪽) — 시청자에게는 등짝만 보입니다
  out.push(B(cx - 0.06, cx + 0.06, far + inward(0.14), far + inward(0.24), TOP + 0.09, TOP + 0.2, '#8A7F92'));
  out.push(B(cx - 0.34, cx + 0.34, far + inward(0.06), far + inward(0.16), TOP + 0.18, TOP + 0.22, '#9C93A4'));
  out.push(B(cx - 0.4, cx + 0.4, far + inward(0.02), far + inward(0.12), TOP + 0.2, TOP + 0.78, '#5A5266', { stroke: '#4A4356' }));
  if (occupied) {
    const [gx, gy] = P(cx, far + inward(0.13), TOP + 0.66);
    out.push(`<ellipse cx="${n(gx)}" cy="${n(gy)}" rx="2.2" ry="2.2" fill="#8FE3C8" opacity="0.9"/>`);
  }
  return out.join('');
}

function chair(x, y, axis, dir) {
  const alongX = axis === 'x';
  const B = (a1, a2, b1, b2, z1, z2, color) =>
    alongX ? box(a1, b1, z1, a2, b2, z2, color) : box(b1, a1, z1, b2, a2, z2, color);
  const backB = dir > 0 ? -0.3 : 0.22;
  return [
    shadow(x, y, 0.4, 0.1),
    B(x - 0.05, x + 0.05, y - 0.05, y + 0.05, 0, 0.26, '#C9A88F'),
    B(x - 0.3, x + 0.3, y - 0.3, y + 0.3, 0.26, 0.36, '#F3A2B0'),
    B(x - 0.28, x + 0.28, y + backB, y + backB + 0.1, 0.36, 0.88, '#EC8C9D'),
  ].join('');
}

function sofa(x1, y1, x2, y2) {
  // x1..x2 = 깊이(벽 쪽이 x1), y1..y2 = 길이
  const out = [];
  out.push(shadow((x1 + x2) / 2, (y1 + y2) / 2, (y2 - y1) * 0.7, 0.18));
  out.push(box(x1, y1, 0, x2, y2, 0.3, '#F0CDB4'));
  out.push(box(x1, y1, 0.3, x1 + 0.4, y2, 1.16, '#E8BE9F'));           // 등받이
  out.push(box(x1, y1, 0.3, x2, y1 + 0.28, 0.74, '#E8BE9F'));          // 팔걸이
  out.push(box(x1, y2 - 0.28, 0.3, x2, y2, 0.74, '#E8BE9F'));          // 팔걸이
  const mid = (y1 + y2) / 2;
  out.push(box(x1 + 0.4, y1 + 0.3, 0.3, x2 - 0.06, mid - 0.04, 0.58, '#FCEBDB'));
  out.push(box(x1 + 0.4, mid + 0.04, 0.3, x2 - 0.06, y2 - 0.3, 0.58, '#FCEBDB'));
  out.push(box(x1 + 0.42, y1 + 0.34, 0.48, x1 + 0.86, y1 + 0.6, 0.82, '#F7A9B8'));
  out.push(box(x1 + 0.42, y2 - 0.6, 0.48, x1 + 0.86, y2 - 0.34, 0.82, '#F9C3CE'));
  return out.join('');
}

function bookshelf(x1, y1, x2, y2, h) {
  const out = [];
  out.push(shadow((x1 + x2) / 2, (y1 + y2) / 2, 0.6, 0.16));
  out.push(box(x1, y1, 0, x2, y2, h, '#E7B086'));
  const colors = ['#F27E90', '#F7C873', '#8CBF9B', '#8C7CF5', '#F0A57C', '#7CC7D8'];
  const shelves = 3;
  for (let s = 0; s < shelves; s += 1) {
    const z = 0.26 + (s * (h - 0.4)) / shelves;
    out.push(box(x1 - 0.015, y1 + 0.1, z, x1 + 0.015, y2 - 0.1, z + 0.05, '#CB9367'));
    let cursor = y1 + 0.14;
    let i = 0;
    while (cursor < y2 - 0.2) {
      const w = 0.08 + ((i * 7) % 5) * 0.014;
      const hh = 0.26 + ((i * 3) % 4) * 0.05;
      out.push(
        box(x1 - 0.02, cursor, z + 0.05, x1 + 0.04, cursor + w, Math.min(z + 0.05 + hh, h - 0.04),
          colors[(i + s * 2) % colors.length])
      );
      cursor += w + 0.025;
      i += 1;
    }
  }
  return out.join('');
}

function roundTable(cx, cy, r = 0.95, h = 0.62) {
  const [sx, sy] = pt(cx, cy, h);
  const rx = r * Math.SQRT2 * COS * U * 0.62;
  const ry = r * Math.SQRT2 * SIN * U * 0.62;
  const legH = h * U;
  return [
    shadow(cx, cy, r * 0.85, 0.16),
    `<path d="M${n(sx - rx)} ${n(sy)} L${n(sx - rx)} ${n(sy + legH)} A${n(rx)} ${n(ry)} 0 0 0 ${n(
      sx + rx
    )} ${n(sy + legH)} L${n(sx + rx)} ${n(sy)} Z" fill="${tone('#F3CFAF', -0.1)}"/>`,
    `<ellipse cx="${n(sx)}" cy="${n(sy)}" rx="${n(rx)}" ry="${n(ry)}" fill="#FCE6CE" stroke="${tone(
      '#F3CFAF',
      -0.16
    )}" stroke-width="1.2"/>`,
    `<ellipse cx="${n(sx)}" cy="${n(sy - 2)}" rx="${n(rx * 0.62)}" ry="${n(ry * 0.62)}" fill="#FFF6E8" opacity="0.65"/>`,
  ].join('');
}

function tablePlant(cx, cy, z) {
  const [sx, sy] = pt(cx, cy, z);
  return `
    <ellipse cx="${n(sx)}" cy="${n(sy + 2)}" rx="12" ry="5.5" fill="#E29E76"/>
    <path d="M${n(sx - 12)} ${n(sy + 2)} L${n(sx - 9)} ${n(sy - 10)} L${n(sx + 9)} ${n(
      sy - 10
    )} L${n(sx + 12)} ${n(sy + 2)} Z" fill="#F0B78F"/>
    <ellipse cx="${n(sx - 7)}" cy="${n(sy - 18)}" rx="8" ry="12" fill="#8CC47F" transform="rotate(-26 ${n(sx - 7)} ${n(sy - 18)})"/>
    <ellipse cx="${n(sx + 7)}" cy="${n(sy - 17)}" rx="7" ry="11" fill="#9DD08E" transform="rotate(24 ${n(sx + 7)} ${n(sy - 17)})"/>
    <ellipse cx="${n(sx)}" cy="${n(sy - 24)}" rx="6.5" ry="10" fill="#7EBB72"/>`;
}

function floorLamp(x, y) {
  const [bx, by] = pt(x, y, 0);
  const [tx, ty] = pt(x, y, 2.1);
  return `
    ${shadow(x, y, 0.24, 0.14)}
    <ellipse cx="${n(bx)}" cy="${n(by)}" rx="10" ry="5" fill="#D9A175"/>
    <rect x="${n(bx - 1.3)}" y="${n(ty)}" width="2.6" height="${n(by - ty)}" fill="#C99A72"/>
    <path d="M${n(tx - 14)} ${n(ty - 18)} L${n(tx + 14)} ${n(ty - 18)} L${n(tx + 9)} ${n(ty)} L${n(
      tx - 9
    )} ${n(ty)} Z" fill="#F9DCA9"/>
    <ellipse cx="${n(tx)}" cy="${n(ty)}" rx="9" ry="3.6" fill="#FFEDC6"/>
    <ellipse cx="${n(tx)}" cy="${n(ty - 8)}" rx="24" ry="18" fill="url(#glow)" opacity="0.55"/>`;
}

function sideTable(x, y) {
  return [
    shadow(x, y, 0.35, 0.12),
    box(x - 0.34, y - 0.34, 0, x + 0.34, y + 0.34, 0.44, '#F2C6A0'),
    box(x - 0.32, y - 0.32, 0.44, x + 0.32, y + 0.32, 0.5, '#F9D9B4'),
  ].join('');
}

function cabinet(x1, y1, x2, y2) {
  return [
    shadow((x1 + x2) / 2, (y1 + y2) / 2, 0.6, 0.14),
    box(x1, y1, 0, x2, y2, 0.72, '#F0BE97'),
    box(x1 - 0.02, y1 - 0.02, 0.72, x2 + 0.02, y2 + 0.02, 0.79, '#FBD9B8'),
    box(x1 + 0.14, y1 + 0.12, 0.79, x1 + 0.62, y1 + 0.52, 1.25, '#6C6472'),
    box(x1 + 0.2, y1 + 0.14, 0.79, x1 + 0.56, y1 + 0.2, 1.05, '#4E4756'),
    box(x2 - 0.42, y1 + 0.16, 0.79, x2 - 0.24, y1 + 0.34, 0.93, '#FFF7EC'),
  ].join('');
}

/* ---------- 배치 ---------- */
// z = 캐릭터를 앉히는 높이(타일). 책상이 화면에서 앞을 가리는 정도에 맞춰 자리마다 다릅니다.
export const SEATS = {
  'desk-b1': { x: 2.475, y: 0.95, axis: 'x', dir: 1, z: 0.86 },
  'desk-b2': { x: 4.875, y: 0.95, axis: 'x', dir: 1, z: 0.86 },
  'desk-b3': { x: 7.275, y: 0.95, axis: 'x', dir: 1, z: 0.86 },
  'desk-l1': { x: 0.9, y: 5.925, axis: 'y', dir: 1, z: 0.32 },
  'desk-l2': { x: 0.9, y: 7.875, axis: 'y', dir: 1, z: 0.32 },
};

const DESKS = [
  { id: 'desk-b1', x1: 2.55, x2: 4.25, y1: 1.2, y2: 2.55, axis: 'x', dir: 1 },
  { id: 'desk-b2', x1: 4.95, x2: 6.65, y1: 1.2, y2: 2.55, axis: 'x', dir: 1 },
  { id: 'desk-b3', x1: 7.35, x2: 9.05, y1: 1.2, y2: 2.55, axis: 'x', dir: 1 },
  { id: 'desk-l1', x1: 1.15, x2: 2.55, y1: 6.1, y2: 7.6, axis: 'y', dir: 1 },
  { id: 'desk-l2', x1: 1.15, x2: 2.55, y1: 8.05, y2: 9.55, axis: 'y', dir: 1 },
];

export function buildRoomSVG(agents = []) {
  const { W, D, wallH } = SCENE;
  const bySeat = new Map(agents.filter((a) => a.seat).map((a) => [a.seat, a]));
  const parts = [];

  parts.push(`<defs>
    <linearGradient id="wallR" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0%" stop-color="#FCE0D0"/><stop offset="100%" stop-color="#F5C4B0"/>
    </linearGradient>
    <linearGradient id="wallL" x1="0" y1="0" x2="0.75" y2="1">
      <stop offset="0%" stop-color="#FFF1E7"/><stop offset="100%" stop-color="#F9D6C7"/>
    </linearGradient>
    <linearGradient id="floorG" x1="0" y1="0" x2="0.55" y2="1">
      <stop offset="0%" stop-color="#F6C896"/><stop offset="100%" stop-color="#E5A96D"/>
    </linearGradient>
    <linearGradient id="sky" x1="0" y1="0" x2="0.1" y2="1">
      <stop offset="0%" stop-color="#BCE4F7"/><stop offset="55%" stop-color="#E6F5FE"/><stop offset="100%" stop-color="#FDF3E3"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0%" stop-color="#FFF0CC" stop-opacity="0.9"/><stop offset="100%" stop-color="#FFF0CC" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="floorLight" cx="0.5" cy="0.4" r="0.62">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.2"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <filter id="softBlur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>
  </defs>`);

  /* 방 뒤 은은한 빛 */
  parts.push(`<ellipse cx="0" cy="150" rx="330" ry="265" fill="url(#glow)" opacity="0.35"/>`);

  /* 바닥 */
  parts.push(poly([[0, D, 0], [W, D, 0], [W, D, -SCENE.floorT], [0, D, -SCENE.floorT]], 'fill="#CF8D54"'));
  parts.push(poly([[W, 0, 0], [W, D, 0], [W, D, -SCENE.floorT], [W, 0, -SCENE.floorT]], 'fill="#C07E45"'));
  parts.push(poly([[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], 'fill="url(#floorG)"'));
  let planks = '';
  for (let i = 1; i < W; i += 1) {
    planks += `<line x1="${n(pt(i, 0)[0])}" y1="${n(pt(i, 0)[1])}" x2="${n(pt(i, D)[0])}" y2="${n(
      pt(i, D)[1]
    )}" stroke="#E3A970" stroke-width="1.1" opacity="0.45"/>`;
  }
  for (let j = 1; j < D; j += 2) {
    planks += `<line x1="${n(pt(0, j)[0])}" y1="${n(pt(0, j)[1])}" x2="${n(pt(W, j)[0])}" y2="${n(
      pt(W, j)[1]
    )}" stroke="#E3A970" stroke-width="0.9" opacity="0.25"/>`;
  }
  parts.push(`<g>${planks}</g>`);
  parts.push(poly([[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], 'fill="url(#floorLight)"'));

  /* 벽 */
  parts.push(poly([[0, 0, 0], [W, 0, 0], [W, 0, wallH], [0, 0, wallH]], 'fill="url(#wallR)"'));
  parts.push(poly([[0, 0, 0], [0, D, 0], [0, D, wallH], [0, 0, wallH]], 'fill="url(#wallL)"'));
  parts.push(poly([[0, 0, 0], [0, 0.05, 0], [0, 0.05, wallH], [0, 0, wallH]], 'fill="#FFFFFF" opacity="0.4"'));
  parts.push(box(0, 0, 0, W, 0.05, 0.18, '#F0C2A9'));
  parts.push(box(0, 0.05, 0, 0.05, D, 0.18, '#F7D5C0'));

  /* ── 오른쪽 벽(y=0): 액자 + 선반 ── */
  parts.push(wallRect('y0', 6.2, 7.4, 1.35, 2.35, 'fill="#FDF3EA" stroke="#E4B79E" stroke-width="3"'));
  parts.push(wallRect('y0', 6.32, 7.28, 1.45, 2.1, 'fill="#C9DCC8"'));
  parts.push(wallEllipse('y0', 6.8, 1.92, 0.14, 0.11, 'fill="#F6D98E"'));
  parts.push(wallRect('y0', 7.9, 8.8, 1.6, 2.3, 'fill="#FDF3EA" stroke="#E4B79E" stroke-width="3"'));
  parts.push(wallEllipse('y0', 8.35, 2.0, 0.15, 0.13, 'fill="#F2A8B6"'));
  // 벽 선반 + 소품
  parts.push(wallRect('y0', 0.5, 2.0, 2.0, 2.08, 'fill="#E7BB9C"'));
  parts.push(wallRect('y0', 0.62, 0.95, 2.08, 2.4, 'fill="#F27E90"'));
  parts.push(wallRect('y0', 1.0, 1.28, 2.08, 2.34, 'fill="#8CBF9B"'));
  parts.push(wallRect('y0', 1.45, 1.8, 2.08, 2.45, 'fill="#F7C873"'));

  // 오른쪽 벽 시계
  parts.push(wallEllipse('y0', 3.05, 2.25, 0.26, 0.26, 'fill="#FFF6EC" stroke="#E5B79C" stroke-width="3.5"'));
  parts.push(wallRect('y0', 3.04, 3.06, 2.25, 2.44, 'fill="#C08B6B"'));
  parts.push(wallRect('y0', 3.05, 3.2, 2.24, 2.26, 'fill="#C08B6B"'));

  /* ── 왼쪽 벽(x=0): 창문 + 커튼 ── */
  parts.push(wallRect('x0', 3.1, 5.9, 0.95, 2.72, 'fill="#F3B79E"'));
  parts.push(wallRect('x0', 3.18, 5.82, 1.03, 2.64, 'fill="url(#sky)"'));
  parts.push(wallPoly('x0', [[3.18, 1.03], [5.82, 1.03], [5.82, 1.5], [4.9, 1.6], [4.1, 1.42], [3.18, 1.52]], 'fill="#BFE0BC" opacity="0.92"'));
  parts.push(wallPoly('x0', [[3.4, 2.28], [3.62, 2.2], [3.86, 2.28], [3.86, 2.38], [3.4, 2.38]], 'fill="#FFFFFF" opacity="0.85"'));
  parts.push(wallEllipse('x0', 5.1, 2.22, 0.15, 0.13, 'fill="#FFF6D0"'));
  parts.push(wallRect('x0', 4.4, 4.49, 1.03, 2.64, 'fill="#F0CDB9"'));
  parts.push(wallRect('x0', 3.18, 5.82, 1.78, 1.86, 'fill="#F0CDB9"'));
  parts.push(wallPoly('x0', [[2.9, 2.9], [3.2, 2.9], [3.3, 0.95], [3.0, 0.95]], 'fill="#F7A9B8"'));
  parts.push(wallPoly('x0', [[5.8, 0.95], [6.1, 0.95], [6.1, 2.9], [5.8, 2.9]], 'fill="#F7A9B8"'));
  parts.push(wallPoly('x0', [[2.94, 2.9], [3.1, 2.9], [3.18, 0.95], [3.02, 0.95]], 'fill="#FFC6D1" opacity="0.75"'));
  parts.push(wallRect('x0', 2.86, 6.16, 2.86, 2.96, 'fill="#E7A78D"'));

  /* ── 왼쪽 벽 나머지: 책장 + 시계 + 액자 ── */
  parts.push(bookshelf(0, 0.55, 0.62, 2.35, 2.2));
  parts.push(wallEllipse('x0', 7.3, 2.3, 0.27, 0.27, 'fill="#FFF6EC" stroke="#E5B79C" stroke-width="3.5"'));
  parts.push(wallRect('x0', 7.29, 7.31, 2.3, 2.5, 'fill="#C08B6B"'));
  parts.push(wallRect('x0', 7.3, 7.46, 2.29, 2.31, 'fill="#C08B6B"'));
  parts.push(wallRect('x0', 8.0, 8.9, 1.9, 2.72, 'fill="#FDF3EA" stroke="#E7C0A8" stroke-width="3"'));
  parts.push(wallEllipse('x0', 8.45, 2.32, 0.17, 0.14, 'fill="#F2A8B6"'));

  /* ── 러그 + 중앙 탁자 ── */
  parts.push(floorEllipse(4.9, 5.5, 2.5, 'fill="#F8C6CC"'));
  parts.push(floorEllipse(4.9, 5.5, 2.2, 'fill="#FBD9DD"'));
  parts.push(floorEllipse(4.9, 5.5, 1.55, 'fill="#F8C6CC" opacity="0.5"'));

  parts.push(
    box(3.75, 4.5, 0, 4.25, 5.0, 0.3, '#F4A2B0'),
    box(3.75, 4.5, 0.3, 3.86, 5.0, 0.8, '#EE90A0'),
    box(5.55, 4.5, 0, 6.05, 5.0, 0.3, '#F4A2B0'),
    box(5.94, 4.5, 0.3, 6.05, 5.0, 0.8, '#EE90A0'),
    box(4.62, 6.15, 0, 5.12, 6.65, 0.3, '#F4A2B0'),
    box(4.62, 6.54, 0.3, 5.12, 6.65, 0.8, '#EE90A0')
  );
  parts.push(roundTable(4.9, 5.5, 0.95, 0.62));
  parts.push(tablePlant(4.9, 5.5, 0.62));

  /* ── 창가 소파 + 협탁 ── */
  parts.push(sofa(0.3, 3.25, 1.2, 5.9));
  parts.push(sideTable(1.9, 6.55));
  parts.push(floorLamp(1.9, 6.55));
  parts.push(cabinet(0.95, 0.28, 2.15, 0.92));
  parts.push(plant(2.4, 0.6, 0.85));
  parts.push(plant(6.1, 0.55, 0.6, '#E7A57C'));

  /* ── 책상 + 캐릭터 ── */
  const stationParts = [];
  for (const d of DESKS) {
    const seat = SEATS[d.id];
    const agent = bySeat.get(d.id);
    if (seat && agent) {
      const [sx, sy] = pt(seat.x, seat.y, seat.z ?? 0.6);
      const depth = seat.x + seat.y;
      stationParts.push({ depth: depth - 0.02, html: chair(seat.x, seat.y, seat.axis, seat.dir) });
      stationParts.push({ depth, html: spriteSVG(agent, sx, sy, 0.8) });
    }
    const cx = (d.x1 + d.x2) / 2;
    const cy = (d.y1 + d.y2) / 2;
    stationParts.push({ depth: cx + cy, html: desk({ ...d, occupied: Boolean(agent) }) });
  }
  stationParts.sort((a, b) => a.depth - b.depth);
  parts.push(stationParts.map((p) => p.html).join(''));

  /* ── 앞쪽 라운지 ── */
  parts.push(plant(7.0, 5.2, 0.95));
  parts.push(plant(9.35, 4.5, 0.75));
  parts.push(plant(9.2, 6.6, 0.85));

  /* ── 구석 화분 ── */
  parts.push(plant(0.55, 9.45, 0.85));
  parts.push(plant(9.45, 9.5, 0.8));
  parts.push(plant(9.45, 4.6, 0.75));

  return `<svg class="room-svg" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.w} ${VIEWBOX.h}"
    xmlns="http://www.w3.org/2000/svg" role="img" aria-label="AI 비서 오피스 아이소메트릭 방">${parts.join('')}</svg>`;
}

/** 좌석의 지면 좌표 → viewBox 기준 퍼센트 */
export function seatPercent(seatId) {
  const seat = SEATS[seatId];
  if (!seat) return null;
  const [sx, sy] = pt(seat.x, seat.y, 0);
  return {
    left: ((sx - VIEWBOX.x) / VIEWBOX.w) * 100,
    top: ((sy - VIEWBOX.y) / VIEWBOX.h) * 100,
  };
}

/** 말풍선이 서로 겹치지 않도록 좌석별로 살짝 옆으로 밀어 둡니다(월드 단위). */
const BUBBLE_DX = { 'desk-b1': -0.9, 'desk-b2': 0.35, 'desk-b3': 0.9, 'desk-l1': 0.7, 'desk-l2': 0.7 };

/** 말풍선을 띄울 머리 위 좌표 */
export function headPercent(seatId) {
  const seat = SEATS[seatId];
  if (!seat) return null;
  const [sx, sy] = pt(seat.x + (BUBBLE_DX[seatId] || 0), seat.y, (seat.z ?? 0.6) + 1.85);
  return {
    left: ((sx - VIEWBOX.x) / VIEWBOX.w) * 100,
    top: ((sy - VIEWBOX.y) / VIEWBOX.h) * 100,
  };
}
