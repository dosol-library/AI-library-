// ai-office/public/js/room-extras.js
// room.js는 그대로 두고 바닥 두께·난간·구역 라벨만 덧붙입니다.
import { buildRoomSVG as buildBase, SCENE, VIEWBOX, box, pt } from './room.js';

SCENE.floorT = 0.6;
VIEWBOX.h = 612;

const n = (v) => Number(v.toFixed(2));

const SLAB_DEFS = `<linearGradient id="slabL" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#DDA064"/><stop offset="100%" stop-color="#A96B3B"/></linearGradient>
<linearGradient id="slabR" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#CB8D54"/><stop offset="100%" stop-color="#8E562F"/></linearGradient>`;

function railing(W, D) {
  const c = '#5A4436';
  const out = [
    box(0, D - 0.14, 0.74, W, D - 0.06, 0.8, c),
    box(0, D - 0.12, 0.36, W, D - 0.08, 0.4, c),
    box(W - 0.14, 0, 0.74, W - 0.06, D, 0.8, c),
    box(W - 0.12, 0, 0.36, W - 0.08, D, 0.4, c),
  ];
  for (let i = 0; i <= W; i += 1) out.push(box(i - 0.05, D - 0.15, 0, i + 0.05, D - 0.05, 0.8, c));
  for (let j = 0; j < D; j += 1) out.push(box(W - 0.15, j - 0.05, 0, W - 0.05, j + 0.05, 0.8, c));
  return out.join('');
}

function zoneLabel(text, x, y, z = 0) {
  const [sx, sy] = pt(x, y, z);
  const w = text.length * 11 + 22;
  return `<g transform="translate(${n(sx)} ${n(sy)})">
    <rect x="${-w / 2}" y="-11" width="${w}" height="22" rx="11" fill="#FFF8EC" stroke="#E7C9A5" stroke-width="1.2"/>
    <text x="0" y="4.5" text-anchor="middle" font-size="12" font-weight="800" fill="#7A4B2E" font-family="'Noto Sans KR', sans-serif">${text}</text></g>`;
}

export function buildRoomSVG(agents = []) {
  const { W, D } = SCENE;
  const extra = [
    zoneLabel('작업실', 4.7, 0.05, 2.9),
    zoneLabel('휴게실', 4.9, 5.5, 1.7),
    railing(W, D),
  ].join('');
  return buildBase(agents)
    .replace('fill="#CF8D54"', () => 'fill="url(#slabL)"')
    .replace('fill="#C07E45"', () => 'fill="url(#slabR)"')
    .replace('</defs>', () => `${SLAB_DEFS}</defs>`)
    .replace('</svg>', () => `${extra}</svg>`);
}
