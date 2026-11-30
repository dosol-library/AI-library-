// ai-office/public/js/avatar.js
// 비서 캐릭터 아바타(순수 SVG). 색만 바꿔도 새 캐릭터처럼 보이도록 공통 뼈대를 씁니다.
// viewBox 0 0 120 120 / 캐릭터 발끝은 y=108 근처.

const EYES = (cx1, cx2, y, r = 7.4) => `
  <ellipse cx="${cx1}" cy="${y}" rx="${r}" ry="${r + 0.8}" fill="#3B2B2B"/>
  <ellipse cx="${cx2}" cy="${y}" rx="${r}" ry="${r + 0.8}" fill="#3B2B2B"/>
  <circle cx="${cx1 + 2.4}" cy="${y - 2.8}" r="2.3" fill="#fff"/>
  <circle cx="${cx2 + 2.4}" cy="${y - 2.8}" r="2.3" fill="#fff"/>`;

const BLUSH = (cx1, cx2, y) => `
  <ellipse cx="${cx1}" cy="${y}" rx="8" ry="4.6" fill="#FF8FA3" opacity="0.4"/>
  <ellipse cx="${cx2}" cy="${y}" rx="8" ry="4.6" fill="#FF8FA3" opacity="0.4"/>`;

const SMILE = (cx, y, w = 12) =>
  `<path d="M${cx - w / 2} ${y} q${w / 2} 8 ${w} 0" stroke="#3B2B2B" stroke-width="2.8" fill="none" stroke-linecap="round"/>`;

/** 둥이: 노란 ㄷ 자음 모양 */
function doongi(color, accent) {
  return `
    <g>
      <path d="M99 22 L36 22 L36 102 L99 102"
        fill="none" stroke="${color}" stroke-width="35" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M99 22 L36 22 L36 102 L99 102"
        fill="none" stroke="#FFFFFF" stroke-width="34" stroke-linecap="round" stroke-linejoin="round" opacity="0.1"/>
      <path d="M92 12 Q96 12 96 16" stroke="#FFF6C0" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.85"/>
      <ellipse cx="56" cy="25" rx="7.6" ry="8.2" fill="#3B2B2B"/>
      <ellipse cx="84" cy="25" rx="7.6" ry="8.2" fill="#3B2B2B"/>
      <circle cx="58.4" cy="21.6" r="2.5" fill="#fff"/>
      <circle cx="86.4" cy="21.6" r="2.5" fill="#fff"/>
      <path d="M66 33 q4.5 5.5 9 0" stroke="#3B2B2B" stroke-width="2.8" fill="none" stroke-linecap="round"/>
      <ellipse cx="42" cy="34" rx="8" ry="4.6" fill="#FF9A6B" opacity="0.38"/>
      <ellipse cx="98" cy="34" rx="8" ry="4.6" fill="#FF9A6B" opacity="0.38"/>
      <ellipse cx="32" cy="52" rx="6" ry="13" fill="#FFF3AE" opacity="0.45"/>
      <ellipse cx="40" cy="112" rx="13" ry="5" fill="${accent}" opacity="0.35"/>
      <ellipse cx="94" cy="112" rx="13" ry="5" fill="${accent}" opacity="0.35"/>
    </g>`;
}

function blobBody(color) {
  return `
    <path d="M60 18 C86 18 101 31 101 58 C101 88 86 106 60 106 C34 106 19 88 19 58 C19 31 34 18 60 18 Z"
      fill="${color}"/>
    <path d="M60 18 C86 18 101 31 101 58 C101 88 86 106 60 106 C34 106 19 88 19 58 C19 31 34 18 60 18 Z"
      fill="none" stroke="rgba(0,0,0,0.06)" stroke-width="2"/>
    <ellipse cx="43" cy="33" rx="15" ry="9" fill="#FFFFFF" opacity="0.22" transform="rotate(-18 43 33)"/>
    <ellipse cx="60" cy="104" rx="30" ry="6" fill="#000000" opacity="0.06"/>`;
}

function gpt(color, accent) {
  let petals = '';
  for (let i = 0; i < 6; i += 1) {
    const a = (i * 60 * Math.PI) / 180;
    petals += `<circle cx="${(60 + Math.cos(a) * 12).toFixed(1)}" cy="${(
      38 + Math.sin(a) * 12
    ).toFixed(1)}" r="8.5" fill="#FFFFFF" opacity="0.92"/>`;
  }
  return `${blobBody(color)}
    ${petals}<circle cx="60" cy="38" r="8" fill="${color}"/>
    ${EYES(48, 72, 70, 7)}${BLUSH(37, 83, 79)}${SMILE(60, 80, 13)}
    <path d="M60 20 q7 -7 13 -4" stroke="${accent}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}

function claude(color, accent) {
  let spokes = '';
  for (let i = 0; i < 8; i += 1) {
    const a = (i * 45 * Math.PI) / 180;
    spokes += `<line x1="60" y1="36" x2="${(60 + Math.cos(a) * 14).toFixed(1)}" y2="${(
      36 + Math.sin(a) * 14
    ).toFixed(1)}" stroke="#FFF6EC" stroke-width="5" stroke-linecap="round"/>`;
  }
  return `${blobBody(color)}
    <g opacity="0.94">${spokes}<circle cx="60" cy="36" r="3.6" fill="#FFF6EC"/></g>
    ${EYES(48, 72, 70, 7)}${BLUSH(37, 83, 79)}${SMILE(60, 80, 13)}
    <path d="M60 20 q-7 -6 -13 -3" stroke="${accent}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}

function gemini(color, accent) {
  return `${blobBody(color)}
    <path d="M60 24 C62.5 34 66 37.5 76 40 C66 42.5 62.5 46 60 56 C57.5 46 54 42.5 44 40 C54 37.5 57.5 34 60 24 Z"
      fill="#FFFFFF" opacity="0.95"/>
    ${EYES(48, 72, 74, 6.8)}${BLUSH(37, 83, 83)}${SMILE(60, 84, 12)}
    <path d="M60 20 q7 -7 14 -3" stroke="${accent}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}

const ART = { doongi, gpt, claude, gemini };

export function avatarSVG(agent, cls = 'avatar-svg') {
  const { id, color = '#FFD43B', accent = '#E2A100' } = agent;
  const draw = ART[id] || gpt;
  return `<svg class="${cls}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${draw(
    color,
    accent
  )}</svg>`;
}

/** 방 안에 앉히는 스프라이트: (sx, sy)에 발을 둔 <g> */
export function spriteSVG(agent, sx, sy, scale = 0.78) {
  const { id, color = '#FFD43B', accent = '#E2A100' } = agent;
  const draw = ART[id] || gpt;
  const x = Number(sx).toFixed(2);
  const y = Number(sy).toFixed(2);
  return `<g class="agent-sprite" data-agent="${id}" transform="translate(${x} ${y}) scale(${scale}) translate(-60 -108)">
    <ellipse cx="60" cy="109" rx="32" ry="8" fill="#5B3320" opacity="0.2" filter="url(#softBlur)"/>
    ${draw(color, accent)}
  </g>`;
}
