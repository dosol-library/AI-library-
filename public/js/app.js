// ai-office/public/js/app.js — 「도솔의 비서실」 대시보드
// 데이터: GET /api/dashboard (도솔 상태 · 오늘 요약 · 5개 섹션 항목 · 오늘 출첵)

const $ = (sel) => document.querySelector(sel);
const KST = 'Asia/Seoul';

const STATUS_META = {
  online: { label: '근무중', emoji: '🟢', cls: 'is-online' },
  away: { label: '자리비움', emoji: '🟡', cls: 'is-away' },
  offline: { label: '퇴근', emoji: '⚪', cls: 'is-offline' },
};

const state = {
  data: null,
  filter: 'all',
  query: '',
  open: new Set(),
  zoom: 1,
  bubble: true,
  lastCheckinLabel: '',
};

/* ───────── 유틸 ───────── */
const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const truncate = (value, max = 70) => {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

const kstDate = () => new Date();
const kstFormat = (options) => new Intl.DateTimeFormat('ko-KR', { timeZone: KST, ...options }).format(kstDate());

function todayLabel() {
  return kstFormat({ month: 'long', day: 'numeric', weekday: 'long' }); // 11월 30일 월요일
}

function heroDayLabel() {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: KST, weekday: 'long' })
    .format(kstDate())
    .toUpperCase();
  const month = new Intl.DateTimeFormat('en-US', { timeZone: KST, month: '2-digit' }).format(kstDate());
  const day = new Intl.DateTimeFormat('en-US', { timeZone: KST, day: '2-digit' }).format(kstDate());
  return `${weekday} · ${month} / ${day}`;
}

function timeLabel(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: KST, hour: 'numeric', minute: '2-digit', hour12: false }).format(
      new Date(iso),
    );
  } catch {
    return '';
  }
}

function weatherEmoji(text = '') {
  if (/눈/.test(text)) return '❄️';
  if (/비|소나기/.test(text)) return '🌧️';
  if (/흐림|구름/.test(text)) return '☁️';
  if (/맑/.test(text)) return '☀️';
  return '🌤️';
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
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

/* ───────── 데이터 가공 ───────── */
const remainingOf = (data, section) => Number(data.sectionRemaining?.[section] ?? 0);
const totalRemaining = (data) => data.items.filter((item) => item.status !== 'done').length;

function sectionStats(data) {
  const groups = data.sections.map((section) => ({
    ...section,
    items: data.items.filter((item) => item.section === section.key),
    total: data.sectionCounts?.[section.key] ?? 0,
    remaining: remainingOf(data, section.key),
  }));
  return groups;
}

function badgeFor(item) {
  if (item.status === 'done') return { label: '완료', tone: 'green' };
  if (item.status === 'doing') return { label: '진행중', tone: 'amber' };
  const meta = item.meta || {};
  return { label: meta.badge || '대기', tone: meta.tone || 'gray' };
}

/** 상태 칩 옆에 같이 보여 줄 기한 칩 (진행중/완료일 때만) */
function dueChipFor(item) {
  const meta = item.meta || {};
  if (item.status === 'todo' || !meta.badge || meta.badge === badgeFor(item).label) return '';
  return meta.badge;
}

function subFor(item) {
  const meta = item.meta || {};
  if (meta.due) return meta.due;
  return item.note ? truncate(item.note, 46) : '';
}

function matchesQuery(item, query) {
  if (!query) return true;
  const haystack = [item.title, item.note, item.meta?.badge, item.meta?.due, item.section]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

/* ───────── 렌더 ───────── */
function renderHeader() {
  const data = state.data;
  $('#today-badge').textContent = todayLabel();
  const count = Number(data.checkins?.count || 0);
  const badge = $('#checkin-count');
  badge.textContent = count ? `${count}회` : '전';
  badge.classList.toggle('is-zero', count === 0);

  const status = STATUS_META[data.agent?.status] || STATUS_META.offline;
  const statusBadge = $('#status-badge');
  statusBadge.className = `status-badge ${status.cls}`;
  statusBadge.querySelector('.status-emoji').textContent = status.emoji;
  $('#status-label').textContent = status.label;

  const officeState = $('#office-state');
  officeState.className = `office-state ${status.cls}`;
  const checkinText = count ? `오늘 출첵 ${count}번째 · ${timeLabel(data.checkins.lastAt)}` : '아직 출첵 전이에요';
  officeState.innerHTML = `<i class="pulse"></i>${escapeHtml(status.label)} · ${escapeHtml(checkinText)}`;
}

function renderHero() {
  const data = state.data;
  $('#hero-day').textContent = heroDayLabel();

  const total = totalRemaining(data);
  $('#hero-summary').textContent =
    total > 0
      ? `오늘 챙길 일 ${total}건 — 일정 ${remainingOf(data, 'schedule')} · 쇼핑 ${remainingOf(
          data,
          'shopping',
        )} · 생활 ${remainingOf(data, 'living')} · 심부름 ${remainingOf(data, 'errands')}을 한 장에 모았어요.`
      : '오늘 챙길 일은 모두 끝났어요. 남은 하루는 편하게 보내세요!';

  const chips = [];
  const summary = data.summary || {};
  if (summary.weather) {
    chips.push(`<span class="chip blue">${weatherEmoji(summary.weather)} ${escapeHtml(truncate(summary.weather, 42))}</span>`);
  }
  const chipRank = (badge = '') => (badge.startsWith('D-') ? 0 : badge === '오늘' ? 1 : badge === '내일' ? 2 : 3);
  const nextDue = data.items
    .filter((item) => item.status !== 'done' && /^(D-|오늘|내일|이번)/.test(item.meta?.badge || ''))
    .sort((a, b) => chipRank(a.meta?.badge) - chipRank(b.meta?.badge))[0];
  if (nextDue) {
    chips.push(
      `<span class="chip ${escapeHtml(nextDue.meta?.tone || 'gray')}">${escapeHtml(
        `${nextDue.meta?.emoji || '📌'} ${nextDue.meta?.badge || ''} ${truncate(nextDue.title, 16)}`,
      )}</span>`,
    );
  }
  if (summary.highlight) {
    chips.push(`<span class="chip">🌿 ${escapeHtml(truncate(summary.highlight, 28))}</span>`);
  }
  $('#hero-chips').innerHTML = chips.join('');

  const bubble = $('#scene-bubble');
  bubble.textContent = data.agent?.bubble || '기원 님 일정과 생활 챙기는 중이에요!';
  bubble.classList.toggle('is-hidden', !state.bubble);
}

function renderKpi() {
  const data = state.data;
  const groups = sectionStats(data).filter((group) => group.key !== 'errands');
  $('#kpi-grid').innerHTML = groups
    .map((group) => {
      const first = group.items.find((item) => item.status !== 'done') || group.items[0];
      const sub = first ? `${group.remaining ? '남은 ' + group.remaining + '건 · ' : ''}${truncate(first.title, 16)}` : '비어 있어요';
      return `
        <button class="kpi tint-${group.tone}${state.filter === group.key ? ' is-active' : ''}" type="button" data-kpi="${group.key}">
          <span class="kpi-icon">${group.emoji}</span>
          <span class="kpi-num">${group.total}<small>건</small></span>
          <span class="kpi-label">${escapeHtml(group.short)}</span>
          <span class="kpi-sub">${escapeHtml(sub)}</span>
        </button>`;
    })
    .join('');
}

function renderPills() {
  const data = state.data;
  const pills = [{ key: 'all', label: '전체', count: data.items.length }].concat(
    data.sections.map((section) => ({ key: section.key, label: section.short, count: data.sectionCounts?.[section.key] ?? 0 })),
  );
  $('#pills').innerHTML = pills
    .map(
      (pill) => `
      <button class="pill${state.filter === pill.key ? ' is-active' : ''}" type="button" role="tab"
        aria-selected="${state.filter === pill.key}" data-filter="${pill.key}">
        ${escapeHtml(pill.label)}<span class="pill-count">${pill.count}</span>
      </button>`,
    )
    .join('');
}

function briefHtml(group) {
  const summary = state.data.summary || {};
  const updated = summary.updatedAt ? `도솔 업데이트 ${timeLabel(summary.updatedAt)}` : '도솔이 갱신해요';
  return `
    <div class="brief">
      <span class="brief-icon">${weatherEmoji(summary.weather || '')}</span>
      <div class="brief-body">
        <b class="brief-weather">${escapeHtml(summary.weather || '대전 날씨를 불러오는 중이에요')}</b>
        <p class="brief-highlight">${escapeHtml(summary.highlight || '오늘 챙길 일을 정리해 두었어요.')}</p>
      </div>
      <span class="brief-time">${escapeHtml(updated)}</span>
    </div>`;
}

function rowHtml(item) {
  const badge = badgeFor(item);
  const dueChip = dueChipFor(item);
  const meta = item.meta || {};
  const isOpen = state.open.has(item.id);
  const sub = subFor(item);
  return `
    <li class="row${item.status === 'done' ? ' is-done' : ''}${isOpen ? ' is-open' : ''}" data-id="${item.id}" data-act="toggle">
      <button class="check" type="button" data-act="check" aria-label="${item.status === 'done' ? '완료 취소' : '완료 표시'}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17l9-10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="row-body">
        <span class="row-title"><span class="row-emoji">${escapeHtml(meta.emoji || '📌')}</span>${escapeHtml(item.title)}</span>
        <span class="row-meta">
          <button class="badge ${escapeHtml(badge.tone)}" type="button" data-act="cycle" title="상태 바꾸기 (대기 → 진행중 → 완료)">${escapeHtml(badge.label)}</button>
          ${dueChip ? `<span class="due-chip">${escapeHtml(dueChip)}</span>` : ''}
          ${sub ? `<span class="row-sub">${escapeHtml(sub)}</span>` : ''}
          ${item.note ? '<span class="note-flag" title="메모 있음">✎</span>' : ''}
        </span>
      </div>
      <span></span>
      <button class="row-more" type="button" data-act="toggle" aria-label="메모 열기">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </li>
    <li class="row-detail" data-detail="${item.id}"${isOpen ? '' : ' hidden'}>
      <textarea class="note-input" data-note="${item.id}" rows="2"
        placeholder="메모나 도솔에게 남길 말을 적어 주세요">${escapeHtml(item.note || '')}</textarea>
      <div class="detail-actions">
        <button class="mini-btn" type="button" data-act="save">메모 저장</button>
        <button class="mini-btn" type="button" data-act="cycle">상태: ${escapeHtml(badge.label)}</button>
        <button class="mini-btn danger" type="button" data-act="delete" data-confirm="0">삭제</button>
      </div>
    </li>`;
}

function groupHtml(group) {
  const items = group.items.filter((item) => matchesQuery(item, state.query));
  const isSearching = Boolean(state.query);
  if (isSearching && items.length === 0) return '';
  const rows = items.length
    ? `<ul class="rows">${items.map((item) => rowHtml(item)).join('')}</ul>`
    : '<p class="empty">표시할 항목이 없어요. ＋ 추가로 하나 남겨 볼까요?</p>';
  const chip =
    group.remaining > 0
      ? `${group.key === 'errands' ? '남은 심부름' : '남은'} ${group.remaining}건`
      : '모두 완료 ✓';

  const errandForm =
    group.key === 'errands'
      ? `<form class="errand-form" data-section="errands">
           <input type="text" name="title" maxlength="120" placeholder="도솔에게 한 줄 심부름" aria-label="심부름 입력" />
           <button type="submit">맡기기</button>
         </form>`
      : '';

  return `
    <section class="group" data-section="${group.key}" id="sec-${group.key}">
      <div class="group-head">
        <h3><span class="g-emoji">${group.emoji}</span>${escapeHtml(group.label)}</h3>
        <span class="group-chip${group.remaining === 0 ? ' is-clear' : ''}">${escapeHtml(chip)}</span>
      </div>
      <div class="group-card">
        ${group.key === 'today' ? briefHtml(group) : ''}
        ${errandForm}
        ${rows}
        <button class="add-toggle" type="button" data-act="add-toggle"><span class="plus">＋</span>${escapeHtml(
          group.short,
        )}에 추가</button>
        <form class="add-form" data-section="${group.key}" hidden>
          <input type="text" name="title" maxlength="120" placeholder="한 줄로 적어 주세요" aria-label="${escapeHtml(
            group.short,
          )} 항목 추가" />
          <button type="submit">추가</button>
        </form>
      </div>
    </section>`;
}

function renderSections() {
  const groups = sectionStats(state.data);
  const visible = state.filter === 'all' ? groups : groups.filter((group) => group.key === state.filter);
  $('#sections').innerHTML = visible.map(groupHtml).join('') || '<p class="empty">표시할 섹션이 없어요.</p>';
}

function renderAll(data) {
  state.data = data;
  renderHeader();
  renderHero();
  renderKpi();
  renderPills();
  renderSections();
}

/* ───────── 동작 ───────── */
async function mutate(path, options, message) {
  try {
    const result = await api(path, options);
    if (result.dashboard) renderAll(result.dashboard);
    if (message) toast(message);
    return result;
  } catch (error) {
    if (error.message !== 'unauthorized') toast('처리하지 못했어요 — 잠시 후 다시 시도해 주세요');
    return null;
  }
}

async function toggleDone(item) {
  const next = item.status === 'done' ? 'todo' : 'done';
  await mutate(
    `/api/dashboard/items/${encodeURIComponent(item.id)}`,
    { method: 'PATCH', body: JSON.stringify({ status: next }) },
    next === 'done' ? '완료로 표시했어요 ✓' : '다시 할 일로 돌려놨어요',
  );
}

async function cycleStatus(item) {
  const order = ['todo', 'doing', 'done'];
  const next = order[(order.indexOf(item.status) + 1) % order.length];
  const label = { todo: '대기', doing: '진행중', done: '완료' }[next];
  await mutate(
    `/api/dashboard/items/${encodeURIComponent(item.id)}`,
    { method: 'PATCH', body: JSON.stringify({ status: next }) },
    `상태를 '${label}'(으)로 바꿨어요`,
  );
}

async function saveNote(item, value) {
  await mutate(
    `/api/dashboard/items/${encodeURIComponent(item.id)}`,
    { method: 'PATCH', body: JSON.stringify({ note: value }) },
    '메모를 저장했어요',
  );
}

async function removeItem(item) {
  state.open.delete(item.id);
  await mutate(`/api/dashboard/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' }, '항목을 지웠어요');
}

async function addItem(section, title) {
  if (!title.trim()) return null;
  return mutate(
    '/api/dashboard/items',
    {
      method: 'POST',
      body: JSON.stringify({ section, title: title.trim(), meta: { emoji: sectionEmoji(section), badge: '대기', tone: 'gray' } }),
    },
    section === 'errands' ? '도솔에게 심부름을 남겼어요' : '항목을 추가했어요',
  );
}

const sectionEmoji = (section) =>
  ({ today: '📌', schedule: '📅', shopping: '🛒', living: '🏠', errands: '💬' }[section] || '📌');

function focusSection(key) {
  state.filter = key;
  state.query = '';
  $('#search').value = '';
  renderKpi();
  renderPills();
  renderSections();
  const target = document.getElementById(`sec-${key}`);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.add('is-flash');
    setTimeout(() => target.classList.remove('is-flash'), 1200);
  }
}

function setZoom(next) {
  state.zoom = Math.min(1.3, Math.max(0.85, next));
  $('#scene-inner').style.transform = `scale(${state.zoom})`;
}

/** 장면 안쪽을 정사각형으로 맞춥니다 — 3D 이미지와 핫스팟 핀이 같은 좌표를 쓰도록. */
function fitScene() {
  const scene = $('#scene');
  const inner = $('#scene-inner');
  if (!scene || !inner) return;
  const rect = scene.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const size = Math.floor(Math.min(rect.width, rect.height));
  inner.style.width = `${size}px`;
  inner.style.height = `${size}px`;
}

function findItem(id) {
  return state.data?.items.find((item) => item.id === id) || null;
}

/* ───────── 이벤트 연결 ───────── */
function wire() {
  $('#checkin-btn').addEventListener('click', async () => {
    const result = await mutate('/api/checkin', { method: 'POST', body: JSON.stringify({}) });
    if (result) toast(`출첵 완료! 오늘 ${result.checkin?.count ?? 1}번째예요 🌟`);
  });

  const statusPop = $('#status-pop');
  $('#status-badge').addEventListener('click', () => {
    statusPop.hidden = !statusPop.hidden;
  });
  statusPop.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-status]');
    if (!button) return;
    statusPop.hidden = true;
    const result = await mutate(
      '/api/agents/dosol/status',
      { method: 'POST', body: JSON.stringify({ status: button.dataset.status }) },
    );
    if (result) toast(`도솔 상태를 '${STATUS_META[button.dataset.status].label}'(으)로 바꿨어요`);
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.status-wrap')) statusPop.hidden = true;
  });

  document.querySelectorAll('.pin').forEach((pin) => {
    pin.addEventListener('click', (event) => {
      event.stopPropagation();
      focusSection(pin.dataset.target);
    });
  });

  $('#scene-img').addEventListener('click', () => {
    state.bubble = !state.bubble;
    $('#scene-bubble').classList.toggle('is-hidden', !state.bubble);
  });

  document.querySelectorAll('[data-zoom]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.zoom;
      if (action === 'in') setZoom(state.zoom + 0.1);
      else if (action === 'out') setZoom(state.zoom - 0.1);
      else setZoom(1);
    });
  });

  $('#kpi-grid').addEventListener('click', (event) => {
    const tile = event.target.closest('[data-kpi]');
    if (tile) focusSection(tile.dataset.kpi);
  });

  $('#pills').addEventListener('click', (event) => {
    const pill = event.target.closest('[data-filter]');
    if (!pill) return;
    state.filter = pill.dataset.filter;
    renderKpi();
    renderPills();
    renderSections();
    $('#sections').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  let searchTimer;
  $('#search').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    const value = event.target.value.trim();
    searchTimer = setTimeout(() => {
      state.query = value;
      renderSections();
    }, 160);
  });

  const sections = $('#sections');

  sections.addEventListener('click', async (event) => {
    const check = event.target.closest('[data-act="check"]');
    if (check) {
      const id = check.closest('.row')?.dataset.id;
      const item = findItem(id);
      if (item) await toggleDone(item);
      return;
    }

    const cycle = event.target.closest('[data-act="cycle"]');
    if (cycle) {
      const id = cycle.closest('[data-id]')?.dataset.id || cycle.closest('[data-detail]')?.dataset.detail;
      const item = findItem(id);
      if (item) await cycleStatus(item);
      return;
    }

    const save = event.target.closest('[data-act="save"]');
    if (save) {
      const detail = save.closest('[data-detail]');
      const id = detail?.dataset.detail;
      const item = findItem(id);
      const textarea = detail?.querySelector('textarea');
      if (item && textarea) await saveNote(item, textarea.value);
      return;
    }

    const del = event.target.closest('[data-act="delete"]');
    if (del) {
      const detail = del.closest('[data-detail]');
      const id = detail?.dataset.detail;
      const item = findItem(id);
      if (!item) return;
      if (del.dataset.confirm !== '1') {
        del.dataset.confirm = '1';
        del.textContent = '한 번 더 누르면 삭제';
        setTimeout(() => {
          del.dataset.confirm = '0';
          del.textContent = '삭제';
        }, 3000);
        return;
      }
      await removeItem(item);
      return;
    }

    const addToggle = event.target.closest('[data-act="add-toggle"]');
    if (addToggle) {
      const form = addToggle.parentElement.querySelector('.add-form');
      if (!form) return;
      form.hidden = !form.hidden;
      if (!form.hidden) form.querySelector('input')?.focus();
      return;
    }

    const toggle = event.target.closest('[data-act="toggle"]');
    if (toggle) {
      const row = toggle.closest('.row');
      const id = row?.dataset.id;
      if (!id) return;
      if (state.open.has(id)) state.open.delete(id);
      else state.open.add(id);
      renderSections();
    }
  });

  sections.addEventListener('submit', async (event) => {
    const form = event.target.closest('form');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('input[name="title"]');
    if (!input) return;
    const title = input.value.trim();
    if (!title) {
      input.focus();
      return;
    }
    const result = await addItem(form.dataset.section, title);
    if (result) {
      input.value = '';
      if (form.classList.contains('add-form')) form.hidden = true;
    }
  });
}

/* ───────── 시작 ───────── */
async function refresh() {
  try {
    const data = await api('/api/dashboard');
    renderAll(data);
  } catch {
    /* 잠깐 끊긴 경우는 조용히 넘어갑니다 */
  }
}

async function boot() {
  try {
    const data = await api('/api/dashboard');
    renderAll(data);
    wire();
    fitScene();
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => fitScene()).observe($('#scene'));
    }
    window.addEventListener('resize', fitScene);
    setInterval(() => {
      if (document.hidden) return;
      const active = document.activeElement;
      if (active && ['INPUT', 'TEXTAREA'].includes(active.tagName)) return;
      refresh();
    }, 20000);
  } catch (error) {
    console.error(error);
    toast('비서실을 불러오지 못했어요');
  }
}

boot();
