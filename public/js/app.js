// ai-office/public/js/app.js
import { headPercent, VIEWBOX } from './room.js';
import { buildRoomSVG } from './room-extras.js';
import { avatarSVG } from './avatar.js';

const $ = (sel) => document.querySelector(sel);
const state = {
  data: null,
  rendered: new Set(),
  selected: null,
  hovered: null,
  talk: false,
  zoom: 1,
  attachment: null,
  me: { id: 'giwon', name: '기원' },
};

const stage = $('#stage');
const stageWrap = $('#stage-wrap');
const agentsLayer = $('#agents');
const messagesEl = $('#messages');
const rosterEl = $('#roster');

/* ───────── 유틸 ───────── */
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function timeLabel(iso) {
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Seoul',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (res.status === 401) {
    location.href = '/login.html';
    throw new Error('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `http_${res.status}`);
  return data;
}

/* ───────── 방 그리기 ───────── */
function mountRoom(agents) {
  stage.insertAdjacentHTML('afterbegin', buildRoomSVG(agents));
  layout();
  new ResizeObserver(layout).observe(stageWrap);
  window.addEventListener('resize', layout);
  wireSprites();
}

function wireSprites() {
  for (const g of document.querySelectorAll('.agent-sprite')) {
    const id = g.dataset.agent;
    const refresh = () => {
      if (state.data) paintBubble(id, state.data.agents.find((a) => a.id === id));
    };
    g.addEventListener('click', () => selectAgent(id));
    g.addEventListener('mouseenter', () => {
      state.hovered = id;
      refresh();
    });
    g.addEventListener('mouseleave', () => {
      if (state.hovered === id) state.hovered = null;
      refresh();
    });
  }
}

function layout() {
  const rect = stageWrap.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const ar = VIEWBOX.w / VIEWBOX.h;
  let w = rect.width - 8;
  let h = rect.height - 8;
  if (w / h > ar) w = h * ar;
  else h = w / ar;
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  stage.style.setProperty('--s', (w / VIEWBOX.w).toFixed(4));
}

/* ───────── 캐릭터 ───────── */
function bubbleOn(id) {
  return state.talk || state.selected === id || state.hovered === id;
}

function paintBubble(id, agent) {
  const el = agentsLayer.querySelector(`.bubble-anchor[data-id="${CSS.escape(id)}"]`);
  if (!el || !agent) return;
  el.querySelector('.bubble').textContent = agent.bubble || '';
  const show = bubbleOn(id) && agent.bubble && agent.status !== 'offline';
  el.classList.toggle('show-bubble', Boolean(show));
}

function renderAgents(agents) {
  for (const agent of agents) {
    let el = agentsLayer.querySelector(`.bubble-anchor[data-id="${CSS.escape(agent.id)}"]`);
    if (!el) {
      const spot = headPercent(agent.seat);
      if (!spot) continue; // 앉을 자리가 없는 비서는 방에 그리지 않습니다(로스터에는 보임)
      el = document.createElement('div');
      el.className = 'bubble-anchor';
      el.dataset.id = agent.id;
      el.style.left = `${spot.left}%`;
      el.style.top = `${spot.top}%`;
      el.innerHTML = '<div class="bubble"></div>';
      agentsLayer.appendChild(el);
    }
    paintBubble(agent.id, agent);
  }

  // 방 안 스프라이트 상태 반영
  for (const g of document.querySelectorAll('.agent-sprite')) {
    const agent = agents.find((a) => a.id === g.dataset.agent);
    if (!agent) continue;
    g.classList.toggle('is-away', agent.status === 'away');
    g.classList.toggle('is-offline', agent.status === 'offline');
    g.classList.toggle('is-selected', state.selected === agent.id);
  }
}

function selectAgent(id) {
  state.selected = state.selected === id ? null : id;
  if (state.data) {
    renderAgents(state.data.agents);
    renderRoster(state.data.agents);
  }
}

/* ───────── 로스터 ───────── */
function renderRoster(agents) {
  rosterEl.innerHTML = agents
    .map(
      (a) => `
      <button class="roster-chip ${state.selected === a.id ? 'is-selected' : ''}" data-id="${a.id}" type="button">
        ${avatarSVG(a)}
        <span>${escapeHtml(a.name)}</span>
        <span class="role">${escapeHtml(a.role || '')}</span>
        <span class="mini-dot" style="background:var(--${a.status === 'online' ? 'online' : a.status === 'away' ? 'away' : 'offline'})"></span>
      </button>`
    )
    .join('');
  for (const chip of rosterEl.querySelectorAll('.roster-chip')) {
    chip.addEventListener('click', () => selectAgent(chip.dataset.id));
  }
}

/* ───────── 메시지 ───────── */
function messageNode(msg, agents) {
  if (msg.kind === 'system') {
    const el = document.createElement('div');
    el.className = 'msg system';
    el.dataset.id = msg.id;
    el.innerHTML = `<div class="pill">${escapeHtml(msg.text)}</div>`;
    return el;
  }
  const own = msg.kind === 'user';
  const agent = agents.find((a) => a.id === msg.authorId);
  const el = document.createElement('div');
  el.className = `msg ${own ? 'own' : ''}`;
  el.dataset.id = msg.id;
  const avatar = own
    ? `<div class="avatar-wrap">
         <svg class="avatar-svg" viewBox="0 0 120 118" aria-hidden="true">
           <circle cx="60" cy="58" r="34" fill="#FFB7C9"/>
           <circle cx="60" cy="46" r="16" fill="#4A3230" opacity="0.12"/>
           <text x="60" y="72" text-anchor="middle" font-size="34" font-weight="800" fill="#7A3B4C" font-family="Noto Sans KR, sans-serif">기</text>
         </svg>
       </div>`
    : `<div class="avatar-wrap">${avatarSVG(agent || { id: 'x', color: '#F2C6A0' })}</div>`;
  el.innerHTML = `
    ${avatar}
    <div class="msg-body">
      <div class="msg-meta">
        <span class="who">${escapeHtml(msg.authorName)}</span>
        ${own ? '' : '<span class="ai-badge">AI</span>'}
        <span class="time">${timeLabel(msg.at)}</span>
      </div>
      <div class="text">${escapeHtml(msg.text)}${msg.image ? `<img src="${msg.image}" alt="첨부 이미지" loading="lazy"/>` : ''}</div>
    </div>`;
  return el;
}

function renderMessages({ messages, agents }, { animate = true } = {}) {
  const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 90;
  for (const msg of messages) {
    if (state.rendered.has(msg.id)) continue;
    const node = messageNode(msg, agents);
    if (animate) node.classList.add('new');
    messagesEl.appendChild(node);
    state.rendered.add(msg.id);
  }
  // 서버에서 사라진 메시지 정리
  for (const node of [...messagesEl.children]) {
    if (!messages.some((m) => m.id === node.dataset.id)) {
      node.remove();
      state.rendered.delete(node.dataset.id);
    }
  }
  if (nearBottom || animate) messagesEl.scrollTop = messagesEl.scrollHeight;
}

/* ───────── 상태 반영 ───────── */
function applyState(data, opts = {}) {
  state.data = data;
  state.me = data.owner || state.me;
  document.querySelectorAll('[data-count]').forEach((el) => {
    el.textContent = data.counts[el.dataset.count] ?? 0;
  });
  $('#checkin-badge').textContent = `오늘 출첵 ${data.checkins.count}`;
  $('#chat-sub').textContent = `비서 ${data.agents.length}명과 함께 쓰는 방 · ${data.room?.name || ''}`;
  renderAgents(data.agents);
  renderRoster(data.agents);
  renderMessages(data, opts);
}

/* ───────── 이미지 첨부 ───────── */
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function compressImage(dataUrl, maxSide = 1000, quality = 0.85) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (scale === 1 && dataUrl.length < 900_000) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const isPng = dataUrl.startsWith('data:image/png');
  return canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', quality);
}

function setAttachment(dataUrl) {
  state.attachment = dataUrl;
  const box = $('#attach-preview');
  const img = $('#attach-img');
  if (dataUrl) {
    img.src = dataUrl;
    box.hidden = false;
  } else {
    box.hidden = true;
    img.src = '';
  }
}

/* ───────── 보내기 / 출첵 ───────── */
async function sendMessage(text, image = null) {
  const body = { text };
  if (image) body.image = image;
  const res = await api('/api/messages', { method: 'POST', body: JSON.stringify(body) });
  applyState(res.state, { animate: true });
}

async function checkin() {
  const res = await api('/api/checkin', { method: 'POST', body: JSON.stringify({}) });
  applyState(res.state, { animate: true });
  toast('출첵 완료! 오늘도 화이팅 🌟');
}

/* ───────── 이벤트 ───────── */
function wire() {
  const form = $('#composer');
  const input = $('#input');

  const autoGrow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 108)}px`;
  };
  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text && !state.attachment) return;
    input.value = '';
    autoGrow();
    const attachment = state.attachment;
    setAttachment(null);
    try {
      await sendMessage(text, attachment);
      if (attachment) toast('사진을 함께 보냈어요');
    } catch (err) {
      toast('보내지 못했어요 — 잠시 후 다시 시도해 주세요');
      if (attachment) setAttachment(attachment);
    }
  });

  $('#checkin').addEventListener('click', () => checkin().catch(() => toast('출첵을 기록하지 못했어요')));

  $('#file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return toast('8MB 이하 이미지만 올릴 수 있어요');
    try {
      const raw = await readImage(file);
      setAttachment(await compressImage(raw));
    } catch {
      toast('이미지를 읽지 못했어요');
      return;
    }
    toast('사진을 첨부했어요 — 보내기를 누르면 함께 전송돼요');
  });
  $('#attach-remove').addEventListener('click', () => setAttachment(null));

  // 수다모드
  const toggle = $('#talk-toggle');
  toggle.addEventListener('click', () => {
    state.talk = !state.talk;
    toggle.setAttribute('aria-pressed', String(state.talk));
    toggle.querySelector('.talk-state').textContent = state.talk ? 'ON' : 'OFF';
    if (state.data) renderAgents(state.data.agents);
    toast(state.talk ? '수다모드 ON — 다들 지금 하는 일이 보여요' : '수다모드 OFF');
  });

  // 줌
  const zoomTo = (v) => {
    state.zoom = Math.min(1.7, Math.max(0.72, v));
    stage.style.setProperty('--zoom', state.zoom.toFixed(2));
  };
  document.querySelectorAll('[data-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.zoom === 'in') zoomTo(state.zoom + 0.12);
      else if (btn.dataset.zoom === 'out') zoomTo(state.zoom - 0.12);
      else zoomTo(1);
    });
  });
  stageWrap.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < 6) return;
      e.preventDefault();
      zoomTo(state.zoom + (e.deltaY > 0 ? -0.06 : 0.06));
    },
    { passive: false }
  );
}

/* ───────── 시작 ───────── */
async function boot() {
  try {
    const data = await api('/api/state');
    mountRoom(data.agents);
    wire();
    applyState(data, { animate: false });
    setInterval(async () => {
      if (document.hidden) return;
      try {
        const next = await api('/api/state');
        applyState(next, { animate: false });
      } catch {
        /* 조용히 넘어감 */
      }
    }, 5000);
  } catch (err) {
    console.error(err);
    toast('오피스를 불러오지 못했어요');
  }
}

boot();
