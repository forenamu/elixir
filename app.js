/* ==========================================================================
   엘릭서 — 화면
   --------------------------------------------------------------------------
   계산은 model.js, 아이콘은 catalog.js, 금융기관 연동은 brokerage.js, AI는 advisor.js가 맡고
   여기서는 화면을 그리고 사용자의 입력을 데이터에 반영해요.
   화면은 모두 textContent / DOM API로 만들어요(innerHTML 없음).
   ========================================================================== */

(function () {
  'use strict';

  const M = globalThis.LedgerModel;
  const C = globalThis.Catalog;
  const B = globalThis.Brokerage;
  const A = globalThis.Advisor;
  const Pal = globalThis.Mascot;
  const N = globalThis.NativeLedger || { available: false };

  const STORE_KEY = 'monthly-budget-app:v7';
  const LEGACY_KEYS = ['monthly-budget-app:v6', 'monthly-budget-app:v5', 'monthly-budget-app:v4', 'monthly-budget-app:v3', 'monthly-budget-app:v2', 'monthly-budget-app:v1'];
  const PREF = { theme: 'ledger-theme', guide: 'ledger-guide:v3', checklist: 'ledger-checklist-hidden' };
  const DEFAULT_FX = 1400;
  const APP_VERSION = '3.1.0';
  /** 인터넷에 올리는 웹판(site/). 금융기관 연동과 AI는 앱에만 있어서 메뉴에서 빼요. */
  const WEB = globalThis.LedgerEdition === 'web';
  const ADVISOR_NAME = N.platform === 'ios' ? '화수분' : '화수분';

  /* ==========================================================================
     화면 설정 저장 (localStorage + 기기 보안 저장소)
     WebView의 localStorage는 앱이 백그라운드로 가기 전에 강제 종료되면 사라질 수 있어
     모바일 앱에서는 네이티브 보안 저장소에도 같이 남겨요.
     ========================================================================== */

  const prefs = (() => {
    let mirror = {};
    try { mirror = JSON.parse(N.boot?.prefs || '{}') || {}; } catch { mirror = {}; }
    function get(key) {
      if (mirror[key] != null) return mirror[key];
      try { return localStorage.getItem(key); } catch { return null; }
    }
    function set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* 저장 공간 부족 */ }
      mirror = { ...mirror, [key]: value };
      if (!N.available) return;
      const data = JSON.stringify(mirror);
      if (N.boot) N.boot.prefs = data;
      N.call('savePrefs', { data }).catch(() => {});
    }
    return { get, set };
  })();

  /* ==========================================================================
     가계부 저장
     ========================================================================== */

  function loadLedger() {
    for (const key of [STORE_KEY, ...LEGACY_KEYS]) {
      let raw = null;
      try { raw = localStorage.getItem(key); } catch { /* 접근 불가 */ }
      if (!raw) continue;
      try { return M.normalizeLedger(JSON.parse(raw)); } catch { /* 다음 후보 */ }
    }
    return M.normalizeLedger({});
  }

  let ledger = loadLedger();
  M.ensureMonth(ledger, M.currentMonth());

  const ui = {
    view: 'home',
    month: M.currentMonth(),
    sim: { rate: null, years: 10, monthly: null },
    refocus: null,
    folds: {},
    advisorModels: {}, advisorPick: 'claude',
    txAll: false, txQuery: '', txCategory: null,
    holdingsAll: false,
    assetsBy: 'kind',
  };

  let pendingNative = null;

  function save() {
    ledger.activeMonth = ui.month;
    const serialized = JSON.stringify(M.serializeLedger(ledger));
    A.touch();
    try { localStorage.setItem(STORE_KEY, serialized); }
    catch { toast('기기 저장 공간이 부족해요. 설정에서 백업 파일을 저장해 주세요.', { error: true }); }
    if (!N.available) return;
    pendingNative = serialized;
    // 저장은 입력 한 글자마다가 아니라 '저장 동작'마다 불려요. 화면을 다시 그리기 전에 바로 보안 사본으로 보내서,
    // 기록 직후 앱이 종료돼도 남을 가능성을 높여요.
    flushNative();
  }

  function flushNative() {
    if (!pendingNative || !N.available) return;
    const data = pendingNative;
    pendingNative = null;
    N.call('saveLedger', { data }).catch(() => toast('보안 사본을 저장하지 못했어요. 백업 파일을 저장해 주세요.', { error: true }));
  }

  function commit(message, options) {
    save();
    render();
    if (message) toast(message, options);
  }

  /** 삭제처럼 되돌리고 싶을 수 있는 변경은 '되돌리기'를 함께 보여줘요. */
  function withUndo(message, mutate) {
    const before = JSON.stringify(M.serializeLedger(ledger));
    mutate();
    commit(message, {
      action: {
        label: '되돌리기',
        onClick: () => { ledger = M.normalizeLedger(JSON.parse(before)); commit('되돌렸어요'); },
      },
    });
  }

  /** 가계부 탭에서 고른 달의 데이터. 지난달 기록이 없으면 빈 달을 보여주고, 입력할 때 만들어요. */
  function monthData(month, create = false) {
    if (ledger.months[month]) return ledger.months[month];
    if (month >= M.currentMonth()) return M.ensureMonth(ledger, month);
    const later = Object.keys(ledger.months).sort().find((key) => key > month);
    const blank = M.emptyMonth(month);
    if (later) blank.living = ledger.months[later].living.map((row) => ({ ...row }));
    if (create) ledger.months[month] = blank;
    return blank;
  }
  const currentData = () => M.ensureMonth(ledger, M.currentMonth());

  /**
   * 고치는 창이 열려 있는 동안 새로고침이나 ‘되돌리기’로 데이터가 바뀔 수 있어요.
   * 창을 열 때의 객체가 아니라 지금 데이터에서 id로 다시 찾아 고쳐요.
   */
  function patch(rows, item, next) {
    const target = rows.find((row) => row.id === item.id);
    if (!target) throw new Error('이 기록이 그 사이 바뀌었어요. 창을 닫고 다시 열어 주세요.');
    return Object.assign(target, next);
  }

  function ensureCategory(data, name) {
    let category = data.living.find((row) => row.name === name);
    if (!category) {
      category = { id: M.makeId(), name, emoji: M.categoryEmoji(name), budget: 0 };
      data.living.push(category);
    }
    return category;
  }

  function isEmptyLedger() {
    if (ledger.subscriptions.length) return false;
    return Object.values(ledger.months).every((m) => !m.incomes.length && !m.fixed.length && !m.transactions.length
      && !m.assets.length && !m.savings.length && !m.debts.length && !m.investments.length);
  }

  /* ==========================================================================
     DOM 도우미
     ========================================================================== */

  const BOOL_PROPS = new Set(['checked', 'disabled', 'hidden', 'open', 'selected', 'readOnly', 'required']);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function h(tag, props, ...children) {
    const [name, ...classes] = tag.split('.');
    const node = document.createElement(name || 'div');
    if (classes.length) node.className = classes.join(' ');
    if (name === 'button') node.type = 'button';
    if (props?.type) node.setAttribute('type', props.type);
    let deferredValue;
    for (const [key, value] of Object.entries(props || {})) {
      if (value == null || value === false || key === 'type') continue;
      if (key === 'class') node.classList.add(...String(value).split(/\s+/).filter(Boolean));
      else if (key === 'style') Object.assign(node.style, value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === 'value') { if (name === 'select') deferredValue = value; else node.value = value; }
      else if (BOOL_PROPS.has(key)) node[key] = true;
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    append(node, children);
    if (deferredValue !== undefined) node.value = deferredValue;
    return node;
  }

  function append(node, ...children) {
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false || child === '') continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  /** replaceChildren와 같지만 null/false는 건너뛰어요("null" 글자가 찍히지 않게). */
  function fill(node, ...children) {
    node.replaceChildren();
    return append(node, children);
  }

  function svg(tag, attrs = {}, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) if (value != null) node.setAttribute(key, String(value));
    for (const child of children.flat(Infinity)) {
      if (child == null) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const $ = (selector) => document.querySelector(selector);
  const icon = (name, size) => C.uiIcon(name, size);
  const K = (value) => M.wonKorean(value, { short: true });
  const signedK = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${K(Math.abs(value))}`;
  const toneOf = (value) => (value > 0 ? 'up' : value < 0 ? 'down' : '');
  const ddayText = (days) => (days === 0 ? '오늘' : days === 1 ? '내일' : `D-${days}`);
  const qtyFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
  const qty = (value) => qtyFormat.format(value);
  const digitsFormat = new Intl.NumberFormat('ko-KR');
  const timeFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: M.ZONE, hour: '2-digit', minute: '2-digit', hour12: false });

  function syncTime(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    const time = timeFormat.format(date);
    const day = M.today(date);
    if (day === M.today()) return `오늘 ${time}`;
    const [, m, d] = day.split('-').map(Number);
    return `${m}월 ${d}일 ${time}`;
  }

  function shortDate(date) {
    if (!M.isDate(date)) return '';
    const [, m, d] = date.split('-').map(Number);
    return `${m}월 ${d}일`;
  }

  function todayText() {
    const date = M.today();
    const [, m, d] = date.split('-').map(Number);
    return `${m}월 ${d}일 ${'일월화수목금토'[new Date(`${date}T00:00:00Z`).getUTCDay()]}요일`;
  }

  function head(title, sub, ...actions) {
    return h('div.card-head', {},
      h('div.head-text', {}, h('h2', {}, title), sub ? h('p', {}, sub) : null),
      actions.length ? h('div', { style: { display: 'flex', gap: '6px' } }, actions) : null);
  }

  function row({ lead, title, sub, amount, meta, metaClass, onClick, className = '' }) {
    return h(onClick ? 'button' : 'div', { class: `row ${className}`.trim(), onClick },
      h('span.row-lead', {}, lead),
      h('span.row-main', {}, h('span.row-title', {}, title), sub ? h('span.row-sub', {}, sub) : null),
      h('span.row-end', {},
        amount != null ? h('span.row-amount', {}, amount) : null,
        meta ? h('span', { class: `row-meta ${metaClass || ''}`.trim() }, meta) : null));
  }

  const addRow = (label, onClick) => h('button.add-row', { onClick }, icon('plus', 18), label);
  const empty = (mood, title, text, action) => h('div.empty', {}, Pal.get(mood, 92), h('b', {}, title), h('span', {}, text), action || null);
  const tint = (name, tone, size = 20) => h('span', { class: `lead-icon tint-${tone}` }, icon(name, size));

  /** 접어 두는 카드. 다시 그려도 펼친 상태를 기억해요. */
  function fold(key, { title, sub, value, lead, id, flat = false }, ...children) {
    return h(`details.fold${flat ? '.fold-row' : '.card'}`, { id, open: Boolean(ui.folds[key]), onToggle: (event) => { ui.folds[key] = event.target.open; } },
      h('summary', {}, lead || null,
        h('span.fold-text', {}, h('b', {}, title), sub ? h('small', {}, sub) : null),
        value != null ? h('span.fold-value', {}, value) : null),
      h('div.fold-body', {}, children));
  }
  const seg = (label, options, current, onPick) => h('div.segmented', { role: 'group', 'aria-label': label }, options.map(([value, text]) => h('button', {
    'aria-pressed': String(value === current), onClick: () => { if (value !== current) onPick(value); } }, text)));
  const linkRow = (lead, title, sub, onClick, end) => h('button.row.link-row', { onClick }, lead,
    h('span.row-main', {}, h('span.row-title', {}, title), sub ? h('span.row-sub', {}, sub) : null), Array.isArray(end) ? h('span.row-tail', {}, end) : end || icon('right', 18));

  /* ==========================================================================
     토스트
     ========================================================================== */

  let toastTimer;
  function toast(text, { action, error = false } = {}) {
    const node = $('#toast');
    fill(node, h('span', {}, text),
      action ? h('button', { onClick: () => { node.hidden = true; action.onClick(); } }, action.label) : null);
    node.classList.toggle('error', error);
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, action ? 5500 : 3000);
  }

  /* ==========================================================================
     계산 맥락
     ========================================================================== */

  function fxInfo() {
    if (ledger.settings.usdKrw) return { rate: ledger.settings.usdKrw, source: 'manual' };
    const snaps = Object.values(B.state().snapshots || {})
      .filter((snap) => snap && snap.exchangeRate > 0)
      .sort((a, b) => (Date.parse(b.syncedAt) || 0) - (Date.parse(a.syncedAt) || 0));
    if (snaps.length) return { rate: snaps[0].exchangeRate, source: 'broker', name: snaps[0].brokerName };
    return { rate: DEFAULT_FX, source: 'default' };
  }

  function context() {
    const nowMonth = M.currentMonth();
    const current = M.ensureMonth(ledger, nowMonth);
    const fx = fxInfo();
    const options = { subscriptions: ledger.subscriptions, fx: fx.rate };
    const summary = M.summarize(current, { month: nowMonth, ...options });
    const prevKey = Object.keys(ledger.months).filter((m) => m < nowMonth).sort().pop();
    const prev = prevKey ? M.summarize(ledger.months[prevKey], { month: prevKey, ...options }) : null;
    return { nowMonth, current, summary, prev, prevKey, fx, today: M.today(), broker: B.state() };
  }

  /* ==========================================================================
     내비게이션 · 상단 바
     ========================================================================== */

  const NAV = [
    { id: 'home', label: '홈', icon: 'home', views: ['home'] },
    { id: 'ledger', label: '가계부', icon: 'ledger', views: ['ledger', 'subs'] },
    { id: 'assets', label: '자산', icon: 'assets', views: ['assets', 'invest'] },
    WEB ? { id: 'add', label: '기록', icon: 'plus', views: [], run: () => transactionForm(null, M.currentMonth()) }
      : { id: 'advisor', label: '화수분', icon: 'drop', views: ['advisor'] },
  ];

  function renderNav() {
    const box = $('#nav-items');
    if (!box.childElementCount) box.append(...NAV.map((item) => h('button.nav-item', { dataset: { nav: item.id }, onClick: item.run || (() => go(item.id)) }, h('span.nav-pill', {}, icon(item.icon, 23)), h('span', {}, item.label))));
    NAV.forEach((item, i) => {
      if (item.views.includes(ui.view)) box.children[i].setAttribute('aria-current', 'page'); else box.children[i].removeAttribute('aria-current');
    });
  }

  function go(view, { focus } = {}) {
    if (!VIEWS[view]) return;
    const changed = ui.view !== view;
    ui.view = view;
    render();
    if (changed) window.scrollTo(0, 0);
    if (focus) requestAnimationFrame(() => document.getElementById(focus)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  function setMonth(month) {
    if (!M.isMonth(month) || month > M.currentMonth()) return;
    Object.assign(ui, { month, txQuery: '', txCategory: null, txAll: false });
    save();
    render();
  }

  function monthSwitch() {
    const now = M.currentMonth();
    const [y, m] = ui.month.split('-').map(Number);
    const label = ui.month.slice(0, 4) === now.slice(0, 4) ? `${m}월` : `${y}년 ${m}월`;
    return h('div.month-switch', {},
      h('button.icon-btn.plain', { 'aria-label': '이전 달', disabled: M.monthsBetween(ui.month, now) >= 24, onClick: () => setMonth(M.addMonths(ui.month, -1)) }, icon('left', 20)),
      h('b', {}, label),
      h('button.icon-btn.plain', { 'aria-label': '다음 달', disabled: ui.month >= now, onClick: () => setMonth(M.addMonths(ui.month, 1)) }, icon('right', 20)));
  }

  function renderTopbar(ctx) {
    // 은행 조회는 1~2분 걸려서, 끝날 때까지 어느 화면에서든 보이게 해요.
    const working = B.adapters[ctx.broker.working]?.name;
    $('#topbar-eyebrow').textContent = working ? `${working} 확인하는 중…` : ui.view === 'home' ? todayText() : '';
    $('#topbar-eyebrow').classList.toggle('working', Boolean(working));
    $('#topbar-title').textContent = NAV.find((item) => item.views.includes(ui.view)).label;
    const actions = [];
    if (ui.view === 'ledger') actions.push(monthSwitch());
    if (ui.view === 'subs') actions.push(h('button.icon-btn', { 'aria-label': '구독 추가', onClick: openCatalog }, icon('plus', 22)));
    if (ui.view === 'assets') actions.push(h('button.icon-btn', { 'aria-label': '자산 추가', onClick: addAssetSheet }, icon('plus', 22)));
    if (ui.view === 'invest' && ctx.broker.available && connectedIds(ctx.broker).length) {
      actions.push(h('button.icon-btn', { 'aria-label': '모두 새로고침', disabled: ctx.broker.busy, onClick: () => B.syncAll() }, icon('refresh', 21)));
    }
    actions.push(ui.view === 'advisor' && A.state().connected
      ? h('button.icon-btn', { 'aria-label': '화수분 설정', onClick: advisorSheet }, icon('settings', 21))
      : h('button.icon-btn', { 'aria-label': '설정', onClick: openSettings }, icon('settings', 21)));
    $('#topbar-actions').replaceChildren(...actions);
  }

  const ledgerTabs = () => seg('가계부 보기', [['ledger', '지출'], ['subs', '구독']], ui.view, (view) => go(view));
  const assetTabs = () => seg('자산 보기', [['assets', '전체'], ['invest', '투자']], ui.view, (view) => go(view));
  const connectedIds = (bs) => Object.keys(B.adapters).filter((id) => bs.configs?.[id]?.configured);

  /* ==========================================================================
     홈
     ========================================================================== */

  const PARTS = [
    { key: 'bank', label: '은행 예금', color: 'var(--c-bank)' },
    { key: 'cash', label: '현금', color: 'var(--c-cash)' },
    { key: 'investValue', label: '투자', color: 'var(--c-invest)' },
    { key: 'deposit', label: '예수금', color: 'var(--c-deposit)' },
    { key: 'savings', label: '저축', color: 'var(--c-saving)' },
    { key: 'otherAssets', label: '기타', color: 'var(--c-other)', optional: true },
  ];

  function renderHome(ctx) {
    return [
      ledger.settings.demo ? demoBanner() : null,
      h('div.home-grid', {},
        h('div.stack', {}, helloCard(ctx), heroCard(ctx)),
        h('div.stack', {}, todayCard(ctx), nextPaymentCard(ctx))),
    ];
  }

  function demoBanner() {
    return h('div.banner', {}, h('span', {}, '지금은 예시 데이터를 보고 있어요.'),
      h('button.btn.small.soft', { onClick: clearDemo }, '지우고 시작하기'));
  }

  /** 방울이의 한마디: 지금 가장 중요한 것 하나만 말해요. */
  function helloCard(ctx) {
    const talk = helloTalk(ctx);
    return h('div.hello', {}, Pal.get(talk.mood, 84, { slot: 'home' }),
      h(talk.run ? 'button' : 'div', { class: 'bubble', onClick: talk.run },
        h('span', {}, talk.label ? h('small', {}, talk.label) : null, talk.text), talk.run ? icon('right', 16) : null),
      talk.hide ? h('button.icon-btn.plain.hello-hide', { 'aria-label': '시작 안내 숨기기', onClick: talk.hide }, icon('close', 16)) : null);
  }

  function helloTalk(ctx) {
    const insights = buildInsights(ctx);
    const urgent = insights.find((item) => item.tone === 'warn');
    if (urgent) return { mood: 'worry', text: urgent.text, run: urgent.run };
    const step = nextStep(ctx);
    if (step) return step;
    const advisor = A.state();
    const brief = advisor.briefings[advisor.briefings.length - 1];
    if (brief && M.daysBetween(M.today(new Date(brief.at)), ctx.today) <= 1) {
      return { mood: 'happy', label: `${syncTime(brief.at)} 브리핑`, text: brief.title, run: () => go('advisor') };
    }
    const item = insights[0];
    if (item) return { mood: item.tone === 'good' ? 'happy' : 'calm', text: item.text, run: item.run };
    return { mood: 'calm', text: '오늘도 차근차근 모아 봐요.' };
  }

  /** 처음 쓰는 사람에게 다음에 할 일을 하나씩만 알려줘요. */
  function nextStep(ctx) {
    if (prefs.get(PREF.checklist) === 'yes' || ledger.settings.demo) return null;
    const s = ctx.summary;
    const items = [
      { done: s.bank + s.cash > 0, text: '통장 잔액을 알려주면 총 자산을 계산해 드릴게요.', run: () => (ctx.broker.available ? addAssetSheet() : assetForm(null, { kind: 'bank' })) },
      { done: s.income > 0, text: '이번 달에 들어온 돈을 적어 볼까요?', run: () => incomeForm(null, ctx.nowMonth) },
      { done: Boolean(ctx.current.plan), text: '한 달에 쓸 돈을 정하면 오늘 쓸 수 있는 돈을 알려드려요.', run: () => planSheet(ctx.nowMonth) },
      { done: ledger.subscriptions.length > 0, text: '매달 나가는 구독을 등록해 볼까요?', run: openCatalog },
    ];
    const index = items.findIndex((item) => !item.done);
    if (index < 0) return null;
    return { mood: 'happy', label: `시작하기 ${index + 1}/${items.length}`, text: items[index].text, run: items[index].run,
      hide: () => { prefs.set(PREF.checklist, 'yes'); render(); } };
  }

  function heroCard(ctx) {
    const s = ctx.summary;
    const parts = PARTS.filter((part) => s[part.key] > 0);
    const delta = ctx.prev && ctx.prev.totalAssets ? s.totalAssets - ctx.prev.totalAssets : null;
    return h('section.card.hero', { 'aria-labelledby': 'total-label' },
      h('button.hero-main', { onClick: () => go('assets') },
        h('span.hero-label', { id: 'total-label' }, '내 총 자산', icon('right', 16)),
        h('strong.hero-amount', { id: 'total-assets' }, K(s.totalAssets)),
        delta != null && Math.round(delta) !== 0
          ? h('span.hero-delta', {}, '지난달보다 ', h('b', { class: delta > 0 ? 'up-text' : 'down-text' }, `${delta > 0 ? '▲' : '▼'} ${K(Math.abs(delta))}`)) : null),
      parts.length ? h('div.comp-bar', { role: 'img', 'aria-label': parts.map((p) => `${p.label} ${M.won(s[p.key])}`).join(', ') },
        parts.map((p) => h('i', { style: { flex: `${s[p.key]} 1 0`, background: p.color } }))) : null,
      parts.length ? fold('hero', { title: '무엇으로 이루어졌는지', flat: true },
        h('div.legend', {}, parts.map((p) => h('div.legend-item', {}, h('span.dot', { style: { background: p.color } }), h('span.name', {}, p.label), h('span.val', {}, K(s[p.key]))))),
        h('div.net-line', {}, h('span', {}, s.netWorthDebt > 0 ? `빚 ${K(s.netWorthDebt)}을 뺀 순자산` : '순자산'), h('b', {}, K(s.netWorth)),
          h('button.icon-btn.plain', { 'aria-label': '총 자산 계산 방법', onClick: () => explainTotal(ctx) }, icon('info', 18)))) : null,
      isEmptyLedger() ? h('button.btn.soft.block', { onClick: loadDemo }, '예시 데이터로 둘러보기') : null);
  }

  /** 오늘 쓸 수 있는 돈 하나와 입력칸. 나머지 숫자는 가계부에서 봐요. */
  function todayCard(ctx) {
    const { s, st } = budgetOf(ctx.current, ctx.nowMonth, ctx);
    const openLedger = () => { ui.month = ctx.nowMonth; go('ledger'); };
    if (!st.hasCap) {
      return h('section.card', {},
        h('button.hero-main', { onClick: openLedger },
          h('span.hero-label', {}, '이번 달 쓴 돈', icon('right', 16)), h('strong.big', {}, M.won(s.outflow)),
          h('span.hero-delta', {}, s.income ? `들어온 돈 ${K(s.income)}` : '고정비와 구독을 더한 금액이에요')),
        quickAdd(ctx.nowMonth));
    }
    const over = st.todayLeft < 0;
    const ratio = st.cap ? st.outflow / st.cap : 0;
    return h('section.card.today', {},
      h('button.hero-main', { onClick: openLedger },
        h('span.hero-label', {}, over ? '오늘 예산을 넘은 돈' : '오늘 쓸 수 있는 돈', icon('right', 16)),
        h('strong', { class: `big${over ? ' warn-text' : ''}` }, M.won(over ? Math.ceil(-st.todayLeft / 100) * 100 : roundDown100(st.todayLeft))),
        h('span.hero-delta', {}, st.capLeft >= 0 ? `이번 달 ${K(st.capLeft)} 남았어요 · ${st.remainingDays}일` : `이번 달 상한을 ${K(-st.capLeft)} 넘었어요`)),
      h('div', { class: `progress${ratio > 1 ? ' over' : ''}`, role: 'img', 'aria-label': `소비 상한의 ${Math.round(ratio * 100)}% 사용` }, h('i', { style: { width: `${Math.min(ratio, 1) * 100}%` } })),
      quickAdd(ctx.nowMonth));
  }

  function nextPaymentCard(ctx) {
    const list = M.upcomingCharges(ledger.subscriptions, ctx.today, 31, ctx.fx.rate);
    if (!list.length) return null;
    const [first] = list;
    return h('section.card.slim', {}, linkRow(C.serviceIcon(first.sub, 40), first.sub.name, `다음 결제 · ${ddayText(first.dday)}${list.length > 1 ? ` · 한 달 안에 ${list.length}건` : ''}`,
      () => go('subs'), h('span.row-amount', {}, M.won(first.amount))));
  }

  function quickAdd(month) {
    const id = `quick-${ui.view}`;
    const input = h('input', {
      id, type: 'text', placeholder: '점심 김밥 9000', 'aria-label': '지출 한 줄 입력',
      autocomplete: 'off', enterkeyhint: 'done', 'data-keep': '1', onInput: () => { const text = quickPreview(input.value, month); hint.textContent = text; hint.hidden = !text; },
    });
    const hint = h('p.quick-hint', { hidden: true });
    return [
      h('form.quick-add', { onSubmit: (event) => { event.preventDefault(); addQuick(input.value, month, id); } },
        input, h('button.btn.primary', { type: 'submit' }, '기록')),
      hint,
    ];
  }

  /** 기록하기 전에 날짜와 분류를 어떻게 읽었는지 보여줘요. */
  function quickPreview(text, month) {
    const parsed = M.parseQuickAdd(text, month, M.today());
    if (!parsed) return '';
    if (parsed.date > M.today()) return `${shortDate(parsed.date)}은 아직 오지 않은 날이에요`;
    const name = M.categorize(parsed.desc, ledger.rules);
    const category = monthData(parsed.date.slice(0, 7)).living.find((c) => c.name === name);
    const year = parsed.date.slice(0, 4) === M.today().slice(0, 4) ? '' : `${parsed.date.slice(0, 4)}년 `;
    return `${category?.emoji || M.categoryEmoji(name)} ${name} · ${parsed.date === M.today() ? '오늘' : year + shortDate(parsed.date)} · ${M.won(parsed.amount)}`;
  }

  function addQuick(text, month, inputId) {
    const parsed = M.parseQuickAdd(text, month, M.today());
    if (!parsed) { toast('금액도 함께 적어 주세요. 예) 점심 9000', { error: true }); return; }
    if (parsed.date > M.today()) { toast('미래 날짜는 기록할 수 없어요.', { error: true }); return; }
    const data = monthData(parsed.date.slice(0, 7), true);
    const category = ensureCategory(data, M.categorize(parsed.desc, ledger.rules));
    const tx = { id: M.makeId(), ...parsed, categoryId: category.id };
    data.transactions.push(tx);
    const input = document.getElementById(inputId);
    if (input) input.value = '';
    ui.refocus = inputId;
    commit(`${category.emoji} ${category.name} · ${M.won(tx.amount)} 기록했어요`, {
      action: { label: '수정', onClick: () => transactionForm(tx, parsed.date.slice(0, 7)) },
    });
    Pal.act('home', 'eat');
  }

  function buildInsights(ctx) {
    const out = [];
    const bs = ctx.broker;
    const s = ctx.summary;
    for (const [id, status] of Object.entries(bs.statuses || {})) {
      if (status?.state === 'error') out.push({ tone: 'warn', icon: 'alert', text: `${B.adapters[id]?.name || id} 조회 실패 · ${status.message}`, run: () => brokerSheet(id) });
    }
    const configured = connectedIds(bs);
    const stale = configured.some((id) => !bs.snapshots?.[id] || M.today(new Date(bs.snapshots[id].syncedAt)) !== ctx.today);
    if (bs.available && stale && !out.length) out.push({ tone: 'info', icon: 'refresh', text: '오늘 자산을 아직 불러오지 않았어요. 눌러서 새로고침', run: () => B.syncAll() });
    for (const item of M.upcomingCharges(ledger.subscriptions, ctx.today, 2, ctx.fx.rate).slice(0, 2)) {
      out.push({ tone: 'info', icon: 'calendar', text: `${ddayText(item.dday)} ${item.sub.name} ${M.won(item.amount)} 결제 예정`, run: () => subscriptionForm(item.sub) });
    }
    const plan = M.budgetStatus(ctx.current, s, { today: ctx.today });
    if (plan.hasCap) {
      if (plan.income.total > 0 && plan.cap > plan.income.total) {
        out.push({ tone: 'warn', icon: 'alert', text: `소비 상한(${M.won(plan.cap)})이 수입보다 커요. 상한을 다시 정해 볼까요?`, run: () => planSheet(ctx.nowMonth) });
      } else if (plan.remainingDays > 0 && plan.dayIndex >= 5 && plan.projectedOutflow > plan.cap) {
        out.push({ tone: 'warn', icon: 'alert', text: `이 속도면 월말에 상한을 약 ${approx(plan.projectedOutflow - plan.cap)} 넘어요.`,
          run: () => { ui.month = ctx.nowMonth; go('ledger'); } });
      }
      const planned = s.plannedInvest + s.plannedSaving;
      if (plan.savingTarget > 0 && planned < plan.savingTarget * 0.8) {
        out.push({ tone: 'info', icon: 'invest', text: `매달 ${K(plan.savingTarget)}을 모을 수 있어요. 10년 뒤 얼마가 될지 볼까요?`,
          run: () => { ui.sim.monthly = Math.round(plan.savingTarget / 50000) * 50000; ui.folds.sim = true; go('invest', { focus: 'simulator' }); } });
      }
    }
    const over = ctx.current.living
      .map((category) => ({ category, spent: s.categorySpending[category.id] || 0 }))
      .filter((x) => x.category.budget > 0 && x.spent > x.category.budget)
      .sort((a, b) => (b.spent - b.category.budget) - (a.spent - a.category.budget))
      .slice(0, 2);
    for (const x of over) {
      out.push({ tone: 'warn', icon: 'alert', text: `${x.category.emoji} ${x.category.name} 예산을 ${M.won(x.spent - x.category.budget)} 넘었어요.`,
        run: () => { ui.month = ctx.nowMonth; go('ledger'); } });
    }
    if (s.income > 0 && s.remaining < 0) out.push({ tone: 'warn', icon: 'alert', text: `이번 달 나간 돈이 수입보다 ${M.won(-s.remaining)} 많아요.` });
    else if (s.income > 0 && s.savingsRate >= 30 && s.spent > 0) out.push({ tone: 'good', icon: 'shield', text: `수입의 ${Math.round(s.savingsRate)}%가 남았어요. 잘하고 있어요.` });
    return out.slice(0, 4);
  }

  function explainTotal(ctx) {
    const s = ctx.summary;
    const lines = [
      ['은행 예금', s.bank], ['현금', s.cash], ['투자 평가금', s.investValue], ['증권 예수금', s.deposit], ['저축', s.savings],
      ...(s.otherAssets ? [['기타 자산', s.otherAssets]] : []),
    ];
    openSheet({
      title: '총 자산은 이렇게 계산해요',
      body: [
        h('div.list', {}, lines.map(([label, value]) => row({ lead: '＋', title: label, amount: M.won(value) })),
          row({ lead: '＝', title: '총 자산', amount: M.won(s.totalAssets), className: 'total' }),
          row({ lead: '−', title: '순자산에 반영한 빚', amount: M.won(s.netWorthDebt) }),
          row({ lead: '＝', title: '순자산', amount: M.won(s.netWorth) })),
        h('p.form-note', { style: { marginTop: '12px' } },
          '총 자산은 빚을 빼기 전, 내가 가진 돈을 모두 더한 금액이에요. 곧 갚을 카드값처럼 잠깐 생긴 빚은 ‘순자산에서 빼기’를 꺼두면 순자산이 흔들리지 않아요.'),
      ],
      actions: [{ label: '확인', kind: 'primary', run: (sheet) => sheet.close() }],
    });
  }

  /* ==========================================================================
     가계부
     ========================================================================== */

  /* ---------------------------------------------------------- 이번 달 예산 (소비 상한선) */

  const PLAN_COLORS = ['#12b886', '#ffb020', '#3182f6', '#f66570', '#9bc53d', '#22b8cf', '#cc5de8', '#ff922b', '#5c7cfa', '#94a3b8'];
  const roundDown100 = (value) => Math.max(0, Math.floor(value / 100) * 100);
  /** 예상치처럼 대략적인 금액은 만원 단위로 반올림해 보여줘요. */
  const approx = (value) => (Math.abs(value) >= 10000 ? M.wonKorean(Math.round(value / 10000) * 10000) : M.won(value));

  function budgetOf(data, month, ctx) {
    const s = M.summarize(data, { month, subscriptions: ledger.subscriptions, fx: ctx.fx.rate });
    return { s, st: M.budgetStatus(data, s, { today: ctx.today }) };
  }

  function budgetDashboard(data, s, st, month, ctx) {
    const now = month === ctx.nowMonth;
    const left = st.hasCap ? st.cap - st.outflow : s.remaining;
    const base = st.hasCap ? st.cap : s.income;
    const ratio = base > 0 ? s.outflow / base : 0;
    const pace = st.hasCap && st.remainingDays > 0 ? (st.fixed + st.subs + st.expectedByNow) / st.cap : null;
    let line;
    if (!base) line = '들어온 돈을 적으면 남은 돈을 계산해요.';
    else if (st.hasCap && now && left >= 0) line = `하루 ${M.won(roundDown100(st.dailyAllowance))}씩 쓰면 ${K(st.cap)} 안에 들어와요.`;
    else line = `${st.hasCap ? '상한' : '수입'} ${K(base)}${left >= 0 ? ` 중 ${K(left)} 남았어요.` : `보다 ${K(-left)} 더 썼어요.`}`;
    return h('section.card', {},
      h('div.hero-main', {}, h('span.hero-label', {}, `${Number(month.slice(5))}월에 쓴 돈`), h('strong.big', {}, M.won(s.outflow)), h('span.hero-delta', {}, line)),
      base ? h('div.pace', {},
        h('div', { class: `progress${ratio > 1 ? ' over' : ''}`, role: 'img', 'aria-label': `${Math.round(ratio * 100)}% 사용` }, h('i', { style: { width: `${Math.min(ratio, 1) * 100}%` } })),
        pace != null && pace < 1 ? h('span.pace-mark', { style: { left: `${Math.max(pace, 0) * 100}%` } }, h('i'), '오늘') : null) : null,
      fold('flow', { title: '자세히', flat: true },
        h('div.facts', {},
          fact('들어온 돈', M.won(s.income)),
          st.hasCap ? fact('소비 상한', M.won(st.cap)) : null,
          fact('고정비', M.won(s.fixedTotal)), fact('구독', M.won(s.subscriptionTotal)), fact('생활비', M.won(s.spent)),
          st.hasCap ? fact('저축 · 투자 목표', M.won(st.savingTarget)) : null,
          st.hasCap && st.remainingDays > 0 && st.dayIndex >= 5 ? fact('이 속도면 월말', `약 ${approx(st.projectedOutflow)}`, st.projectedOutflow > st.cap ? 'warn-text' : '') : null)),
      h('button.btn.soft.block', { onClick: () => planSheet(month) }, st.hasCap ? '예산 바꾸기' : '한 달에 쓸 돈 정하기'),
      quickAdd(month));
  }
  const fact = (label, value, tone) => h('div.fact', {}, h('span', {}, label), h('b', { class: tone || null }, value));

  function planParts(data, st) {
    const parts = [
      { label: '고정비', value: st.fixed, color: 'var(--g-fixed)' },
      { label: '구독', value: st.subs, color: 'var(--g-subs)' },
      ...data.living.filter((c) => c.budget > 0).map((c, i) => ({ label: c.name, value: c.budget, color: PLAN_COLORS[i % PLAN_COLORS.length] })),
    ];
    if (st.unallocated >= 1000) parts.push({ label: '안 나눈 돈', value: st.unallocated, free: true });
    return parts.filter((part) => part.value > 0);
  }

  /** 상한선을 무엇으로 나눴는지 한 줄 막대와 비율로 */
  function compositionBar(parts, base) {
    const total = Math.max(base, parts.reduce((t, part) => t + part.value, 0), 1);
    return h('div.plan-comp', {},
      h('div.comp-bar.plan', { role: 'img', 'aria-label': parts.map((part) => `${part.label} ${M.won(part.value)}`).join(', ') },
        parts.map((part) => h('i', { class: part.free ? 'free' : null, style: part.free ? { flex: `${part.value} 1 0` } : { flex: `${part.value} 1 0`, background: part.color } }))),
      h('div.plan-legend', {}, parts.map((part) => h('span', {},
        h('i', { class: part.free ? 'free' : null, style: part.free ? {} : { background: part.color } }), part.label,
        h('b', {}, `${Math.round((part.value / total) * 100)}%`)))));
  }

  function renderLedger(ctx) {
    const month = ui.month;
    const data = monthData(month);
    const { s, st } = budgetOf(data, month, ctx);
    return [
      ledgerTabs(),
      h('div.ledger-grid', {},
        budgetDashboard(data, s, st, month, ctx), transactionsCard(data, month),
        h('div.stack', {}, budgetCard(data, s, st, month), fixedCard(data, s, month), incomeCard(data, s, month))),
    ];
  }

  function transactionsCard(data, month) {
    const categories = new Map(data.living.map((c) => [c.id, c]));
    const everything = data.transactions.slice().sort((a, b) => b.date.localeCompare(a.date));
    if (!categories.has(ui.txCategory)) ui.txCategory = null;
    const results = h('div');
    const used = data.living.filter((c) => c.id === ui.txCategory || everything.some((tx) => tx.categoryId === c.id));
    const chips = [[null, '전체'], ...used.map((c) => [c.id, `${c.emoji} ${c.name}`])].map(([id, text]) => {
      const button = h('button.chip-btn', { onClick: () => { ui.txCategory = id; draw(); } }, text);
      return { id, button };
    });

    // 검색어를 칠 때 입력칸은 그대로 두고 목록만 바꿔요. (한글 조합이 끊기지 않게)
    function draw() {
      const query = ui.txQuery.trim().toLowerCase();
      const filtered = Boolean(query || ui.txCategory);
      const all = everything.filter((tx) => (!ui.txCategory || tx.categoryId === ui.txCategory)
        && (!query || `${tx.desc} ${categories.get(tx.categoryId)?.name || ''}`.toLowerCase().includes(query)));
      const byDate = new Map();
      const totals = new Map();
      all.forEach((tx, i) => {
        totals.set(tx.date, (totals.get(tx.date) || 0) + tx.amount);
        if (!ui.txAll && i >= 8) return;
        if (!byDate.has(tx.date)) byDate.set(tx.date, []);
        byDate.get(tx.date).push(tx);
      });
      for (const { id, button } of chips) button.setAttribute('aria-pressed', String(id === ui.txCategory));
      fill(results,
        filtered && all.length ? h('p.fold-note', {}, `${all.length}건 · ${M.won(M.sum(all))}`) : null,
        [...byDate].map(([date, list]) => [
          h('div.day-head', {}, h('span', {}, M.dayLabel(date)), h('span.num', {}, M.won(totals.get(date)))),
          h('div.list', {}, list.map((tx) => {
            const category = categories.get(tx.categoryId);
            return row({ lead: category?.emoji || '🏷️', title: tx.desc || '지출', sub: category?.name || '기타', amount: M.won(tx.amount), onClick: () => transactionForm(tx, month) });
          }))]),
        all.length ? null : filtered ? empty('think', '찾는 지출이 없어요', '다른 낱말이나 분류로 찾아 보세요.') : empty('sleep', '아직 기록이 없어요', '“점심 9000”처럼 적어 보세요.'),
        all.length > 8 ? h('button.more', { onClick: () => { ui.txAll = !ui.txAll; draw(); } }, ui.txAll ? '접기' : `${all.length}건 모두 보기`) : null);
    }
    draw();
    return h('section.card', { id: 'transactions' },
      head('지출 내역', null, h('button.icon-btn.plain', { 'aria-label': '지출 추가', onClick: () => transactionForm(null, month) }, icon('plus', 21))),
      everything.length > 8 || ui.txQuery || ui.txCategory ? h('div.tx-tools', {},
        h('div.catalog-search', {}, icon('search', 20), h('input', { id: 'tx-search', type: 'search', placeholder: '지출 찾기', 'aria-label': '지출 찾기', autocomplete: 'off', value: ui.txQuery,
          onInput: (event) => { ui.txQuery = event.target.value; draw(); } })),
        h('div.chip-scroll', { role: 'group', 'aria-label': '분류로 보기' }, chips.map((chip) => chip.button))) : null,
      results);
  }

  function budgetCard(data, s, st, month) {
    const used = data.living.filter((c) => c.budget > 0 || s.categorySpending[c.id]);
    let sub;
    if (st.hasCap) {
      sub = st.unallocated >= 0
        ? `생활비 한도 ${M.won(Math.max(st.variableCap, 0))} · 안 나눈 돈 ${M.won(st.unallocated)}`
        : `카테고리 예산이 생활비 한도보다 ${M.won(-st.unallocated)} 많아요`;
    } else {
      sub = s.budgetTotal ? `예산 ${M.won(s.budgetTotal)} 중 ${Math.round((s.spent / s.budgetTotal) * 100)}% 사용` : '카테고리마다 한 달 예산을 정할 수 있어요';
    }
    return fold('budget', { title: '분류별 예산', value: K(s.spent) },
      h('p.fold-note', {}, sub),
      st.hasCap ? compositionBar(planParts(data, st), st.cap) : null,
      used.length ? h('div.list', {}, used.map((c) => {
        const spent = s.categorySpending[c.id] || 0;
        const ratio = c.budget ? spent / c.budget : 0;
        return h('button.budget-row', { onClick: () => categoryForm(c, month) },
          h('div.budget-top', {}, h('span.emoji', {}, c.emoji), h('span.name', {}, c.name || '이름 없음'),
            h('span.value', {}, h('b', {}, M.won(spent)), c.budget ? ` / ${M.won(c.budget)}` : ' · 예산 없음')),
          c.budget ? h('div', { class: `progress${ratio > 1 ? ' over' : ratio > 0.85 ? ' warn' : ''}`, role: 'img', 'aria-label': `예산의 ${Math.round(ratio * 100)}% 사용` }, h('i', { style: { width: `${Math.min(ratio, 1) * 100}%` } })) : null);
      })) : null,
      addRow(st.hasCap ? '예산 짜기' : '카테고리 · 예산 관리', () => (st.hasCap ? planSheet(month) : categoryManager(month))));
  }

  function fixedCard(data, s, month) {
    const charges = s.subscriptionCharges;
    return fold('fixed', { title: '고정 지출', value: K(s.fixedTotal + s.subscriptionTotal) },
      data.fixed.length || charges.length ? h('div.list', {},
        data.fixed.map((item) => row({ lead: tint('calendar', 'other'), title: item.name || '고정비', sub: '고정비', amount: M.won(item.amount), onClick: () => fixedForm(item, month) })),
        charges.map((charge) => row({ lead: C.serviceIcon(charge.sub, 40), title: charge.sub.name, sub: `구독 · ${Number(charge.date.slice(8))}일 결제`,
          amount: M.won(charge.amount), onClick: () => subscriptionForm(charge.sub), className: 'sub-row' }))) : null,
      !data.fixed.length && !charges.length ? h('p.card-foot', {}, '월세, 통신비, 보험처럼 매달 같은 돈을 적어두세요.') : null,
      addRow('고정비 추가', () => fixedForm(null, month)));
  }

  function incomeCard(data, s, month) {
    const income = M.incomeBreakdown(data);
    return fold('income', { title: '수입', value: K(income.total) },
      data.incomes.length ? h('div.list', {}, data.incomes.map((item) => {
        const main = M.guessIncomeKind(item) === 'main';
        return row({ lead: tint('coins', main ? 'bank' : 'saving'), title: item.name || '수입', sub: main ? '월급 · 고정 소득' : '부가 수입', amount: M.won(item.amount), onClick: () => incomeForm(item, month) });
      })) : null,
      addRow('수입 추가', () => incomeForm(null, month)));
  }

  /* ==========================================================================
     자산
     ========================================================================== */

  function renderAssets(ctx) {
    const s = ctx.summary;
    const d = ctx.current;
    const byKind = (kind) => d.assets.filter((a) => M.guessAssetKind(a) === kind);
    const debtFirst = s.totalAssets === 0 && s.debtTotal === 0;
    const canLink = ctx.broker.available && !ctx.broker.configs?.kb?.configured;
    const groups = [
      ['bank', '은행 예금', 'bank', s.bank, byKind('bank').map(assetRow), canLink ? linkRow(C.bankIcon('kb', 40), '국민은행 연동하기', '계좌와 잔액을 자동으로 불러와요', () => brokerSheet('kb')) : null],
      ['cash', '현금', 'wallet', s.cash, byKind('cash').map(assetRow)],
      ['saving', '저축', 'saving', s.savings, d.savings.map(savingRow)],
      ['invest', '투자', 'invest', s.investValue, null],
      ['deposit', '증권 예수금', 'coins', s.deposit, byKind('deposit').map(assetRow)],
      ['other', '기타 자산', 'box', s.otherAssets, byKind('other').map(assetRow)],
      ['debt', '빚', 'card', s.debtTotal, d.debts.map(debtRow)],
    ].filter(([key, , , , rows, link]) => (key === 'invest' ? d.investments.length : rows.length || link));
    const byBank = institutionGroups(ctx);
    return [
      assetTabs(),
      h('div.split', {},
        h('div.stack', {},
          h('section.card', {},
            h('div.hero-main', {}, h('span.hero-label', {}, '내 총 자산'), h('strong.big', {}, K(s.totalAssets)),
              h('span.hero-delta', {}, s.netWorthDebt > 0 ? `빚 ${K(s.netWorthDebt)}을 빼면 ${K(s.netWorth)}` : '모은 돈을 모두 더한 금액이에요'))),
          trendCard(ctx)),
        debtFirst && !groups.length
          ? h('section.card', {}, empty('happy', '무엇부터 적어 볼까요?', '통장 잔액 하나만 있어도 시작할 수 있어요.', h('button.btn.primary', { onClick: addAssetSheet }, '자산 추가')))
          : h('section.card', {},
            byBank.length > 1 ? h('div.card-tabs', {}, seg('자산 묶는 방법', [['kind', '종류별'], ['place', '기관별']], ui.assetsBy, (value) => { ui.assetsBy = value; render(); })) : null,
            ui.assetsBy === 'place' && byBank.length > 1
              ? h('div.kind-list', {}, byBank.map((g) => fold(`place-${g.key}`, { lead: g.icon(), title: g.label, sub: Object.entries(g.counts).map(([what, n]) => `${what} ${n}`).join(' · '), value: K(g.total), flat: true },
                h('div.list', {}, g.rows.map((draw) => draw(g.total || 1))))))
              : h('div.kind-list', {}, groups.map(([key, title, iconName, total, rows, link]) => (key === 'invest'
                ? linkRow(tint(iconName, key), title, `${d.investments.length}개`, () => go('invest'), [h('span.row-amount', {}, K(total)), icon('right', 18)])
                : fold(`asset-${key}`, { title, sub: rows.length ? `${rows.length}개` : null, value: rows.length ? K(total) : null, lead: tint(iconName, key), flat: true }, h('div.list', {}, rows, link)))) ),
            addRow('자산 추가', addAssetSheet))),
    ];
  }

  function addAssetSheet() {
    const options = [
      ['bank', 'bank', '은행 예금', '입출금 · 예금 · 파킹통장', () => assetForm(null, { kind: 'bank' })],
      ['wallet', 'cash', '현금', '지갑 · 비상금', () => assetForm(null, { kind: 'cash' })],
      ['saving', 'saving', '저축', '적금 · 청약 · 연금저축', () => savingForm()],
      ['invest', 'invest', '투자', '주식 · ETF · 펀드 · 코인', () => investmentForm()],
      ['coins', 'deposit', '증권 예수금', '증권 계좌에 남아 있는 현금', () => assetForm(null, { kind: 'deposit' })],
      ['card', 'debt', '빚', '대출 · 카드값', () => debtForm()],
      ['box', 'other', '기타', '보증금 · 금 · 포인트', () => assetForm(null, { kind: 'other' })],
    ];
    const sheet = openSheet({ title: '무엇을 추가할까요?', body: h('div.list', {},
      WEB ? null : linkRow(tint('link', 'brand'), '금융기관 연동하기', '국민은행 · 토스증권 · 한국투자증권 · 빗썸', () => { sheet.close(); connectionsSheet(); }),
      options.map(([iconName, tone, title, sub, run]) => linkRow(tint(iconName, tone), title, sub, () => { sheet.close(); run(); }))) });
  }

  function assetRow(asset) {
    const kind = M.guessAssetKind(asset);
    const fromBroker = asset.source === 'broker';
    const days = asset.updatedAt ? M.daysBetween(asset.updatedAt, M.today()) : null;
    const stale = !fromBroker && days != null && days >= 30;
    const lead = asset.brokerId ? C.brokerIcon(asset.brokerId, 40)
      : kind === 'bank' && asset.institution ? C.bankIcon(asset.institution, 40) : tint({ bank: 'bank', cash: 'wallet', deposit: 'coins', other: 'box' }[kind], kind);
    const linked = fromBroker && B.state().configs?.[asset.brokerId]?.configured;
    const sub = fromBroker ? (linked ? [asset.product, asset.label, syncTime(asset.syncedAt)] : ['연동 해지됨', asset.label]).filter(Boolean).join(' · ')
      : [kind === 'bank' && asset.institution ? M.bankName(asset.institution) : null, asset.memo || null, stale ? `${days}일 전 잔액` : null]
        .filter(Boolean).join(' · ') || M.ASSET_KINDS[kind].label;
    return row({
      lead, title: asset.name || M.ASSET_KINDS[kind].label, sub, amount: M.won(asset.amount),
      meta: stale ? '잔액 확인' : null, metaClass: 'warn', className: 'sub-row',
      onClick: fromBroker
        ? () => (linked ? brokerSheet(asset.brokerId) : detachedSheet(asset.brokerId))
        : () => assetForm(asset),
    });
  }

  /** 은행 · 증권사 · 거래소별로 흩어진 돈을 모아 보여줘요. 저축은 금융기관 이름으로 은행을 찾아요. */
  function institutionGroups(ctx) {
    const groups = new Map();
    const add = (key, label, icon, amount, what, draw) => {
      const group = groups.get(key) || { key, label, icon, total: 0, counts: {}, rows: [] };
      group.total += amount;
      group.rows.push(draw);
      group.counts[what] = (group.counts[what] || 0) + 1;
      groups.set(key, group);
    };
    const bank = (id, ...rest) => add(`bank:${id}`, M.bankName(id), () => C.bankIcon(id, 40), ...rest);
    const broker = (id, ...rest) => add(`broker:${id}`, B.adapters[id]?.name || id, () => C.brokerIcon(id, 40), ...rest);
    for (const asset of ctx.current.assets) {
      const kind = M.guessAssetKind(asset);
      if (kind === 'bank') bank(asset.institution || 'other', asset.amount, '계좌', () => assetRow(asset));
      else if (kind === 'deposit' && asset.brokerId) broker(asset.brokerId, asset.amount, '예수금', () => assetRow(asset));
    }
    for (const item of ctx.current.savings) {
      const id = M.guessInstitution(item.place) || M.guessInstitution(item.name);
      if (id) bank(id, item.amount, '저축', () => savingRow(item));
    }
    for (const item of ctx.current.investments) {
      if (item.source !== 'broker') continue;
      const draw = (total) => holdingRow(item, total);
      if (item.brokerId === 'kb') bank('kb', item.amount, '펀드', draw); else broker(item.brokerId.replace('manual-', ''), item.amount, '종목', draw);
    }
    return [...groups.values()].sort((a, b) => b.total - a.total);
  }

  const savingRow = (item) => row({
    lead: tint('saving', 'saving'), title: item.name || '저축', sub: [item.place, item.monthlyContribution ? `매달 ${M.won(item.monthlyContribution)}` : null].filter(Boolean).join(' · ') || '저축',
    amount: M.won(item.amount), onClick: () => savingForm(item),
  });
  const debtRow = (item) => row({
    lead: tint('card', 'debt'), title: item.name || '빚',
    sub: [item.lender, item.payment ? `매달 ${M.won(item.payment)}` : null, item.includeInNetWorth ? null : '순자산 제외'].filter(Boolean).join(' · ') || '빚',
    amount: M.won(item.amount), onClick: () => debtForm(item),
  });

  /** 선 그래프. 누르거나 옆으로 밀면 그 시점의 금액을 아래에 보여줘요. */
  function lineChart(labels, series, { height = 190, label = '' } = {}) {
    const width = 360;
    const pad = { t: 12, r: 14, b: 26, l: 50 };
    const values = series.flatMap((line) => line.values);
    let min = Math.min(0, ...values);
    let max = Math.max(1, ...values);
    const spread = max - min || 1;
    max += spread * 0.08;
    if (min < 0) min -= spread * 0.08;
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const x = (i) => pad.l + (labels.length === 1 ? innerW / 2 : (i / (labels.length - 1)) * innerW);
    const y = (v) => pad.t + ((max - v) / (max - min)) * innerH;
    const grid = svg('g', { class: 'grid' });
    const axis = svg('g', { class: 'axis' });
    for (let i = 0; i <= 3; i += 1) {
      const value = min + ((max - min) / 3) * i;
      grid.append(svg('line', { x1: pad.l, x2: width - pad.r, y1: y(value), y2: y(value) }));
      axis.append(svg('text', { x: pad.l - 8, y: y(value) + 4, 'text-anchor': 'end' }, M.compact(value)));
    }
    const step = Math.max(1, Math.ceil(labels.length / 5));
    labels.forEach((text, i) => {
      if ((labels.length - 1 - i) % step === 0) axis.append(svg('text', { x: x(i), y: height - 8, 'text-anchor': 'middle' }, text));
    });
    const lines = series.map((line) => {
      const d = line.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
      const group = svg('g');
      if (line.area) group.append(svg('path', { class: 's-area', d: `${d} L${x(line.values.length - 1).toFixed(1)} ${y(Math.max(min, 0)).toFixed(1)} L${x(0).toFixed(1)} ${y(Math.max(min, 0)).toFixed(1)} Z` }));
      group.append(svg('path', { class: line.className, d }));
      if (line.dots) line.values.forEach((v, i) => group.append(svg('circle', { class: 'dot', cx: x(i), cy: y(v), r: 3.6 })));
      return group;
    });
    const guideLine = svg('line', { class: 'cursor', y1: pad.t, y2: height - pad.b, visibility: 'hidden' });
    const tip = h('p.chart-tip');
    const point = (i, on) => {
      guideLine.setAttribute('x1', x(i)); guideLine.setAttribute('x2', x(i)); guideLine.setAttribute('visibility', on ? 'visible' : 'hidden');
      fill(tip, h('b', {}, labels[i]), series.map((line) => h('span', {}, `${line.name} ${K(line.values[i])}`)));
    };
    const pick = (event) => {
      const box = node.getBoundingClientRect();
      const at = ((event.clientX - box.left) / box.width) * width;
      point(Math.max(0, Math.min(labels.length - 1, Math.round(((at - pad.l) / innerW) * (labels.length - 1)))), true);
    };
    const node = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label }, grid, axis, lines, guideLine);
    node.addEventListener('pointerdown', pick);
    node.addEventListener('pointermove', pick);
    point(labels.length - 1, false);
    return [node, tip];
  }

  function trendCard(ctx) {
    const options = { subscriptions: ledger.subscriptions, fx: ctx.fx.rate };
    const points = Object.keys(ledger.months).sort().filter((m) => m <= ctx.nowMonth).slice(-12)
      .map((month) => ({ month, s: M.summarize(ledger.months[month], { month, ...options }) }))
      .filter((p) => p.s.totalAssets > 0 || p.s.debtTotal > 0);
    if (points.length < 2) return null;
    const first = points[0].s;
    const last = points[points.length - 1].s;
    const change = last.totalAssets - first.totalAssets;
    return fold('trend', { title: '자산 추이', sub: `${points.length}개월 동안 ${change >= 0 ? '▲' : '▼'} ${K(Math.abs(change))}` },
      h('div.chart', {}, lineChart(points.map((p) => `${Number(p.month.slice(5))}월`), [
        { values: points.map((p) => p.s.totalAssets), name: '총 자산', className: 's-total', area: true, dots: true },
        { values: points.map((p) => p.s.netWorth), name: '순자산', className: 's-net' },
      ], { label: '월별 총 자산과 순자산' })),
      h('div.chart-legend', {},
        h('span', {}, h('i', { style: { background: 'var(--brand)' } }), '총 자산'),
        h('span', {}, h('i', { style: { background: 'var(--c-invest)' } }), '순자산')));
  }

  /* ==========================================================================
     투자
     ========================================================================== */

  const API_BROKERS = ['toss', 'kis', 'bithumb'];
  const ACCOUNT_ORDER = ['kb', 'toss', 'kis', 'bithumb', 'manual-toss', 'manual-kis', 'manual'];

  function accountName(id) {
    if (id === 'manual') return '직접 입력한 투자';
    if (id === 'kb') return '국민은행 펀드';
    const base = B.adapters[id.replace('manual-', '')]?.name || id;
    return id.startsWith('manual-') ? `${base} · 붙여넣기` : base;
  }

  function investAccounts(ctx) {
    const groups = {};
    const get = (id) => groups[id] || (groups[id] = { id, holdings: [], cash: [] });
    for (const item of ctx.current.investments) get(item.source === 'broker' ? item.brokerId : 'manual').holdings.push(item);
    for (const asset of ctx.current.assets) {
      if (M.guessAssetKind(asset) === 'deposit' && asset.brokerId) get(asset.brokerId).cash.push(asset);
    }
    for (const id of API_BROKERS) if (ctx.broker.configs?.[id]?.configured) get(id);
    return ACCOUNT_ORDER.filter((id) => groups[id]).map((id) => {
      const g = groups[id];
      const value = M.sum(g.holdings);
      const withPrincipal = g.holdings.filter((x) => x.principal > 0);
      const base = M.sum(withPrincipal, 'principal');
      const pnl = withPrincipal.reduce((sum, x) => sum + x.amount - x.principal, 0);
      return { ...g, value, pnl, ret: base > 0 ? (pnl / base) * 100 : null, cashTotal: M.sum(g.cash) };
    });
  }

  function renderInvest(ctx) {
    const s = ctx.summary;
    const accounts = investAccounts(ctx);
    const none = !accounts.length && !ctx.current.investments.length;
    return [
      assetTabs(),
      h('div.split', {},
        h('div.stack', {}, none ? null : investHero(s, ctx.current.investments), none ? null : accountsCard(accounts, ctx), none ? null : simulatorCard(ctx)),
        none ? h('section.card', {}, empty('happy', '투자를 한곳에 모아 볼까요?', WEB ? '산 금액과 지금 금액을 적으면 수익률을 계산해 드려요.' : '연동하면 보유 종목과 수익률이 자동으로 채워져요.',
          h('div.empty-actions', {}, WEB ? null : h('button.btn.primary', { onClick: connectionsSheet }, '금융기관 연동'), h(WEB ? 'button.btn.primary' : 'button.btn.soft', { onClick: () => investmentForm() }, '직접 추가')))) : holdingsCard(ctx)),
    ];
  }

  function investHero(s, items) {
    const byType = new Map();
    for (const item of items) if (item.amount > 0) byType.set(item.type || '기타', (byType.get(item.type || '기타') || 0) + item.amount);
    const mix = [...byType.entries()].sort((a, b) => b[1] - a[1]);
    return h('section.card', {},
      h('div.hero-main', {}, h('span.hero-label', {}, '투자 평가금'), h('strong.big', {}, K(s.investValue)),
        h('span.hero-delta', {}, s.investReturn == null ? '원금을 적으면 수익률이 나와요'
          : h('b', { class: `${toneOf(s.investReturn)}-text` }, `${M.pct(s.investReturn, 2)}  ${M.signedWon(s.investPnl)}`))),
      fold('invest', { title: '자세히', flat: true },
        h('div.facts', {}, fact('투자 원금', M.won(s.investPrincipal)), fact('예수금', M.won(s.deposit)), fact('투자 + 예수금', M.won(s.investValue + s.deposit))),
        mix.length > 1 ? h('div.type-mix', {},
          h('div.comp-bar.plan', { role: 'img', 'aria-label': mix.map(([type, value]) => `${type} ${M.won(value)}`).join(', ') },
            mix.map(([type, value]) => h('i', { style: { flex: `${value} 1 0`, background: `var(--t-${C.typeKey(type)})` } }))),
          h('div.plan-legend', {}, mix.map(([type, value]) => h('span', {}, C.holdingShape(type, 10), type,
            h('b', {}, `${Math.round((value / (s.investValue || 1)) * 100)}%`))))) : null));
  }

  function accountsCard(accounts, ctx) {
    return h('section.card', {},
      head('계좌', null, WEB ? null : h('button.btn.ghost.small', { onClick: connectionsSheet }, '연동 관리', icon('right', 16))),
      h('div.list', {}, accounts.map((g) => {
        const failed = ctx.broker.statuses?.[g.id]?.state === 'error' && ctx.broker.configs?.[g.id]?.configured;
        return row({
          lead: g.id === 'manual' ? tint('edit', 'other') : C.brokerIcon(g.id, 40), className: g.id === 'manual' ? '' : 'sub-row',
          title: accountName(g.id), sub: failed ? h('span.warn-text', {}, '확인이 필요해요') : g.cashTotal ? `예수금 ${K(g.cashTotal)}` : `${g.holdings.length}개 종목`,
          amount: K(g.value), meta: g.ret == null ? null : M.pct(g.ret, 2), metaClass: toneOf(g.ret), onClick: () => accountSheet(g, ctx),
        });
      })));
  }

  function accountSheet(g, ctx) {
    const bs = ctx.broker;
    const configured = Boolean(bs.configs?.[g.id]?.configured);
    const snap = bs.snapshots?.[g.id];
    const manualToss = g.id === 'toss' || g.id === 'manual-toss';
    const notes = [];
    if (configured && bs.statuses?.[g.id]?.state === 'error') notes.push(h('p.form-error', {}, bs.statuses[g.id].message));
    if (g.id === 'toss' && snap) notes.push(h('p.form-note', {}, `매수 가능 금액은 ${M.won(snap.summary?.buyingPowerKRW)}이에요. 예수금과 달라서 총 자산에는 넣지 않아요.`));
    if (g.id === 'bithumb' && snap?.summary?.unpricedCount) notes.push(h('p.form-note', {}, `원화 시세가 없는 코인 ${snap.summary.unpricedCount}개는 합계에서 뺐어요.`));
    const actions = [];
    const then = (run) => (sheet) => { sheet.close(); run(); };
    if (g.id.startsWith('manual-')) {
      actions.push({ label: '목록 지우기', kind: 'danger', run: then(() => removeManualAccount(g.id)) }, { label: '다시 붙여넣기', kind: 'primary', run: then(() => csvSheet(g.id.replace('manual-', ''))) });
    } else if (configured) {
      actions.push({ label: '연동 관리', kind: 'soft', run: then(() => brokerSheet(g.id)) }, { label: '새로고침', kind: 'primary', disabled: bs.busy, run: then(() => refreshBroker(g.id)) });
    } else if (g.id !== 'manual') {
      actions.push({ label: '남은 기록 정리', kind: 'soft', run: then(() => detachedSheet(g.id)) });
      if (!WEB) actions.push({ label: '다시 연동', kind: 'primary', run: then(() => brokerSheet(g.id)) });
    }
    openSheet({
      title: accountName(g.id), subtitle: snap ? `${syncTime(snap.syncedAt)} 조회` : null,
      body: h('div.form', {}, notes,
        h('div.facts', {}, fact('평가금', M.won(g.value)), fact('수익률', g.ret == null ? '—' : `${M.pct(g.ret, 2)}  ${M.signedWon(g.pnl)}`, g.ret == null ? '' : `${toneOf(g.ret)}-text`),
          fact(g.id === 'bithumb' ? '원화 잔고' : '예수금', g.cash.length ? M.won(g.cashTotal) : '—')),
        manualToss && !g.cash.length ? h('button.btn.soft.block', { onClick: () => { closeAllSheets(); assetForm(null, { kind: 'deposit', brokerId: 'toss', name: '토스증권 예수금' }); } }, '예수금 직접 적기') : null,
        h('div.list', {}, g.holdings.slice().sort((a, b) => b.amount - a.amount).map((item) => holdingRow(item, g.value || 1)))),
      actions,
    });
  }

  async function refreshBroker(id) {
    const ok = await B.sync(id);
    toast(ok ? `${B.adapters[id].name} 자산을 새로고침했어요` : B.state().statuses?.[id]?.message || '새로고침하지 못했어요.', { error: !ok });
  }

  function removeManualAccount(id) {
    withUndo(`${accountName(id)} 목록을 지웠어요`, () => {
      const data = currentData();
      data.investments = data.investments.filter((x) => !(x.source === 'broker' && x.brokerId === id));
      if (data.appliedBrokerSnapshots) delete data.appliedBrokerSnapshots[id];
    });
  }

  function holdingRow(item, total) {
    const ret = item.principal > 0 ? ((item.amount - item.principal) / item.principal) * 100 : null;
    return row({
      lead: C.holdingShape(item.type, 12), className: 'holding-row', title: item.holdingName || item.place || item.type,
      sub: [`${Math.round((item.amount / total) * 100)}%`, item.quantity && item.type !== '펀드' ? `${qty(item.quantity)}${item.type === '코인' ? '개' : '주'}` : null].filter(Boolean).join(' · '),
      amount: M.won(item.amount), meta: ret == null ? null : M.pct(ret, 2), metaClass: toneOf(ret), onClick: () => investmentForm(item),
    });
  }

  function holdingsCard(ctx) {
    const items = ctx.current.investments.slice().sort((a, b) => b.amount - a.amount);
    const total = M.sum(items) || 1;
    const shown = ui.holdingsAll ? items : items.slice(0, 5);
    return h('section.card', {},
      head('보유 종목', null, h('button.icon-btn.plain', { 'aria-label': '투자 직접 추가', onClick: () => investmentForm() }, icon('plus', 21))),
      items.length ? h('div.list', {}, shown.map((item) => holdingRow(item, total))) : empty('calm', '보유 종목이 없어요', '계좌를 새로고침하거나 직접 추가해 보세요.'),
      items.length > 5 ? h('button.more', { onClick: () => { ui.holdingsAll = !ui.holdingsAll; render(); } }, ui.holdingsAll ? '접기' : `${items.length}개 모두 보기`) : null);
  }

  /** 은행 · 증권사 · 거래소 연동을 한곳에서 관리해요. */
  function connectionsSheet() {
    const bs = B.state();
    const schedule = bs.schedule || {};
    const statusText = (id) => {
      if (!bs.configs?.[id]?.configured) return h('span', {}, B.adapters[id].kind);
      if (bs.statuses?.[id]?.state === 'error') return h('span.warn-text', {}, '확인이 필요해요');
      return h('span.good-text', {}, `연동됨 · ${syncTime(bs.snapshots?.[id]?.syncedAt)}`);
    };
    const sheet = openSheet({
      title: '금융기관 연동', subtitle: '조회만 해요. 이체나 주문은 할 수 없어요.',
      body: [
        bs.available ? null : h('p.form-note', {}, '연동은 모바일 앱에서 할 수 있어요.'),
        h('div.list', {}, Object.keys(B.adapters).map((id) => linkRow(C.brokerIcon(id, 40), B.adapters[id].name, statusText(id), () => { sheet.close(); brokerSheet(id); }))),
        h('div.setting-row', { style: { marginTop: '8px' } },
          h('div', {}, h('b', {}, '매일 자정에 새로고침'), h('small', {}, schedule.enabled === false ? '꺼져 있어요' : schedule.nextAt ? `다음 ${syncTime(schedule.nextAt)}` : '하루 한 번 자동으로 불러와요')),
          h('label.switch', {}, h('input', { type: 'checkbox', 'aria-label': '매일 자정에 새로고침', checked: bs.available && schedule.enabled !== false, disabled: !bs.available,
            onChange: (event) => B.setSchedule(event.target.checked) }), h('span'))),
        bs.available && schedule.enabled !== false && !schedule.exact
          ? h('div.setting-row', {}, h('div', {}, h('b', {}, '정확한 알람 허용'), h('small', {}, '제시간에 실행하려면 필요해요')), h('button.btn.soft.small', { onClick: () => B.requestExactAlarm() }, '허용하기')) : null,
        h('div.setting-row', {}, h('div', {}, h('b', {}, '보유 종목 붙여넣기'), h('small', {}, '키가 없어도 목록을 옮길 수 있어요')), h('button.btn.soft.small', { onClick: () => { sheet.close(); csvSheet('toss'); } }, '붙여넣기')),
      ],
    });
  }

  function weightedRate(data) {
    const rows = data.investments.filter((x) => x.targetReturn && x.amount > 0);
    const total = M.sum(rows);
    return total ? rows.reduce((sum, x) => sum + x.amount * x.targetReturn, 0) / total : null;
  }

  function simulatorCard(ctx) {
    const s = ctx.summary;
    const st = ui.sim;
    const plan = M.budgetStatus(ctx.current, s, { today: ctx.today });
    const rate = st.rate ?? Number((weightedRate(ctx.current) ?? 7).toFixed(1));
    const monthly = st.monthly ?? s.plannedInvest;
    const values = { rate, years: st.years, monthly };
    const start = s.investValue;

    const totalNode = h('strong');
    const detailNode = h('p');
    const chartNode = h('div.chart');
    const labels = { rate: h('b'), years: h('b'), monthly: h('b') };
    const inputs = {};

    function update() {
      const months = values.years * 12;
      const total = M.projectValue(start, values.monthly, values.rate, months);
      const invested = start + values.monthly * months;
      const plusOne = M.projectValue(start, values.monthly, values.rate + 1, months);
      labels.rate.textContent = `연 ${values.rate}%`;
      labels.years.textContent = `${values.years}년`;
      labels.monthly.textContent = M.won(values.monthly);
      totalNode.textContent = K(total);
      detailNode.textContent = `넣은 돈 ${K(invested)} + 불어난 돈 ${K(total - invested)} · 수익률이 1%p 높으면 ${K(plusOne - total)} 더 늘어나요.`;
      const years = Array.from({ length: values.years + 1 }, (_, i) => i);
      chartNode.replaceChildren(...lineChart(years.map((y) => (y ? `${y}년` : '지금')), [
        { values: years.map((y) => M.projectValue(start, values.monthly, values.rate, y * 12)), name: '예상', className: 's-total', area: true },
        { values: years.map((y) => start + values.monthly * y * 12), name: '넣은 돈', className: 's-net' },
      ], { height: 180, label: '예상 평가금 그래프' }));
    }

    const monthlyMax = Math.max(3000000, Math.ceil(Math.max(monthly, plan.savingTarget || 0) / 100000) * 100000);
    const slider = (key, label, min, max, step) => {
      inputs[key] = h('input', { type: 'range', min, max, step, value: values[key], 'aria-label': label,
        onInput: (event) => { values[key] = Number(event.target.value); st[key] = values[key]; update(); } });
      return h('label.sim-field', {}, h('span', {}, label, labels[key]), inputs[key]);
    };
    const useTarget = (amount) => {
      values.monthly = Math.min(monthlyMax, Math.round(amount / 50000) * 50000);
      st.monthly = values.monthly;
      inputs.monthly.value = String(values.monthly);
      update();
    };

    const controls = h('div.sim-controls', {},
      slider('rate', '기대 수익률', -5, 20, 0.5),
      slider('years', '기간', 1, 30, 1),
      slider('monthly', '매달 더 넣는 돈', 0, monthlyMax, 50000));
    const shortcuts = h('div.chip-row', {},
      plan.hasCap && plan.savingTarget > 0 ? h('button.chip-btn', { onClick: () => useTarget(plan.savingTarget) }, `예산의 저축 · 투자 목표 ${K(plan.savingTarget)}`) : null,
      s.plannedInvest ? h('button.chip-btn', { onClick: () => useTarget(s.plannedInvest) }, `지금 투자 계획 ${K(s.plannedInvest)}`) : null);

    update();
    return fold('sim', { id: 'simulator', title: '미래 시뮬레이션', sub: '몇 년 뒤 얼마가 될지 계산해요' },
      h('div.sim', {},
        controls,
        shortcuts.childElementCount ? shortcuts : null,
        h('div.sim-result', {}, h('span', {}, '예상 평가금'), totalNode, detailNode),
        chartNode,
        h('div.chart-legend', {},
          h('span', {}, h('i', { style: { background: 'var(--brand)' } }), '예상 평가금'),
          h('span', {}, h('i', { style: { background: 'var(--c-invest)' } }), '넣은 돈만'))));
  }

  /* ==========================================================================
     구독
     ========================================================================== */

  function cycleText(sub) {
    return sub.cycle === 'yearly' ? `매년 ${sub.billingMonth}월 ${sub.billingDay}일` : `매월 ${sub.billingDay}일`;
  }

  function priceText(sub, fx) {
    return sub.currency === 'USD' ? `${M.usd(sub.price)} ≈ ${M.won(sub.price * fx)}` : M.won(sub.price);
  }

  function renderSubs(ctx) {
    const subs = ledger.subscriptions;
    if (!subs.length) return [ledgerTabs(), subsEmpty()];
    const fx = ctx.fx.rate;
    const totals = M.subscriptionTotals(subs, ctx.nowMonth, fx);
    const active = subs.filter((sub) => !sub.endMonth || sub.endMonth > ctx.nowMonth)
      .map((sub) => ({ sub, next: M.nextCharge(sub, ctx.today) }))
      .sort((a, b) => String(a.next || '9').localeCompare(String(b.next || '9')));
    const cancelled = subs.filter((sub) => sub.endMonth && sub.endMonth <= ctx.nowMonth);
    const usesUsd = subs.some((sub) => sub.currency === 'USD');

    return [
      ledgerTabs(),
      h('section.card', {},
        h('div.hero-main', {}, h('span.hero-label', {}, '이번 달 구독료'), h('strong.big', {}, M.won(totals.thisMonth)),
          h('span.hero-delta', {}, `${totals.activeCount}개 · 1년이면 ${K(totals.yearly)}`)),
        h('div.list', {}, active.map(({ sub, next }) => {
          const days = next ? M.daysBetween(ctx.today, next) : null;
          const notYet = sub.startMonth > ctx.nowMonth;
          return row({
            lead: C.serviceIcon(sub, 40), className: 'sub-row',
            title: sub.name,
            sub: [cycleText(sub), notYet ? `${Number(sub.startMonth.slice(5))}월부터` : null, sub.memo].filter(Boolean).join(' · '),
            amount: sub.currency === 'USD' ? M.won(sub.price * fx) : M.won(sub.price),
            meta: [sub.currency === 'USD' ? M.usd(sub.price) : null, days != null ? ddayText(days) : null].filter(Boolean).join(' · '),
            metaClass: days != null && days <= 3 ? 'up' : '',
            onClick: () => subscriptionForm(sub),
          });
        })),
        addRow('구독 추가', openCatalog)),
      cancelled.length ? fold('cancelled', { title: '해지한 구독', value: `${cancelled.length}개` },
        h('div.list', {}, cancelled.map((sub) => row({ lead: C.serviceIcon(sub, 40), className: 'sub-row', title: sub.name,
          sub: `${M.monthLabel(M.addMonths(sub.endMonth, -1))}까지`, amount: priceText(sub, fx), onClick: () => subscriptionForm(sub) })))) : null,
      usesUsd ? h('section.card', {}, h('div.setting-row', {},
        h('div', {}, h('b', {}, `달러 환율 ${M.won(fx)}`),
          h('small', {}, ctx.fx.source === 'manual' ? '직접 정한 환율' : ctx.fx.source === 'broker' ? `${ctx.fx.name} 조회 환율` : '기본값 · 증권사를 연결하면 최신 환율을 써요')),
        h('button.btn.soft.small', { onClick: fxForm }, '바꾸기'))) : null,
    ];
  }

  function subsEmpty() {
    const popular = ['youtube', 'netflix', 'chatgpt', 'claude', 'naverplus', 'coupangwow', 'notion', 'googleone'];
    return h('section.card', {},
      head('구독을 모아 볼까요?', '결제일을 알려주고, 가계부 지출에 자동으로 넣어요'),
      h('div.catalog-grid', {}, popular.map((id) => {
        const service = C.get(id);
        return h('button.catalog-item', { onClick: () => subscriptionForm(null, service) }, C.serviceIcon(id, 46), service.name);
      })),
      h('button.btn.primary.block', { style: { marginTop: '14px' }, onClick: openCatalog }, '전체 서비스에서 찾기'));
  }

  /* ==========================================================================
     시트 (편집 창)
     ========================================================================== */

  const sheetStack = [];
  let sheetSeq = 0;

  /** 창 안에서만 Tab이 돌게 해요. */
  function trapTab(event, root) {
    if (event.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll('button, input, select, textarea, a[href], summary')].filter((node) => !node.disabled && node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /** 접은 화면에서는 창 윗부분을 아래로 끌어내려 닫을 수 있어요. */
  function dragToClose(handle, sheet, dismiss) {
    let from = null;
    const move = (y) => { sheet.style.transform = y ? `translateY(${y}px)` : ''; };
    handle.addEventListener('pointerdown', (event) => {
      if (innerWidth >= 600 || event.target.closest('button')) return;
      from = event.clientY;
      sheet.style.transition = 'none';
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => { if (from != null) move(Math.max(0, event.clientY - from)); });
    const end = (event) => {
      if (from == null) return;
      const far = event.type === 'pointerup' && event.clientY - from > 90;
      from = null;
      sheet.style.transition = '';
      move(0);
      if (far) dismiss();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  /** dirty가 참을 돌려주면(적던 내용이 있으면) 바깥을 누르거나 뒤로 갈 때 먼저 물어봐요. */
  function openSheet({ title, subtitle, body, actions = [], wide = false, onClose, dirty }) {
    const titleId = `sheet-title-${++sheetSeq}`;
    const bodyNode = h('div.sheet-body', {}, body);
    const foot = h('div.sheet-foot');
    const top = h('div.sheet-head', {},
      h('div', {}, h('h2', { id: titleId }, title), subtitle ? h('p', {}, subtitle) : null),
      h('button.icon-btn.plain', { 'aria-label': '닫기', onClick: () => api.dismiss() }, icon('close', 20)));
    const sheet = h(`div.sheet${wide ? '.wide' : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }, top, bodyNode, foot);
    const overlay = h('div.sheet-overlay', { onClick: (event) => { if (event.target === overlay) api.dismiss(); } }, sheet);
    let asking = false;
    const previousFocus = document.activeElement;

    const api = {
      body: bodyNode,
      sheet,
      closed: false,
      /** 사용자가 창을 그냥 닫으려 할 때. 저장 · 확인 버튼은 close를 바로 불러요. */
      async dismiss() {
        if (api.closed || asking) return;
        if (dirty?.()) {
          asking = true;
          const leave = await confirmSheet({ title: '적던 내용을 버릴까요?', message: '아직 저장하지 않았어요. 닫으면 적던 내용이 사라져요.', confirmLabel: '버리기', cancelLabel: '계속 적기', danger: true });
          asking = false;
          if (!leave) return;
        }
        api.close();
      },
      close() {
        if (api.closed) return;
        api.closed = true;
        overlay.remove();
        sheetStack.splice(sheetStack.indexOf(api), 1);
        if (!sheetStack.length) document.body.style.overflow = '';
        onClose?.();
        if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
      },
      setActions(list) {
        foot.replaceChildren(...list.map((action) => h(`button.btn.${action.kind || 'soft'}`, {
          disabled: action.disabled, onClick: () => action.run(api),
        }, action.label)));
        foot.hidden = !list.length;
      },
    };
    api.setActions(actions);

    sheet.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); api.dismiss(); return; }
      trapTab(event, sheet);
    });
    dragToClose(top, sheet, () => api.dismiss());

    $('#sheets').append(overlay);
    document.body.style.overflow = 'hidden';
    sheetStack.push(api);
    sheet.focus({ preventScroll: true });
    return api;
  }

  function confirmSheet({ title, message, confirmLabel = '확인', cancelLabel = '취소', danger = false }) {
    return new Promise((resolve) => {
      let answered = false;
      openSheet({
        title,
        body: h('p.form-note', {}, message),
        onClose: () => { if (!answered) resolve(false); },
        actions: [
          { label: cancelLabel, kind: 'soft', run: (sheet) => sheet.close() },
          { label: confirmLabel, kind: danger ? 'danger' : 'primary', run: (sheet) => { answered = true; resolve(true); sheet.close(); } },
        ],
      });
    });
  }

  /* ---------------------------------------------------------- 입력 칸 */

  let fieldSeq = 0;

  function formatNumberInput(raw, { decimal = false, negative = false } = {}) {
    const text = String(raw);
    const minus = negative && text.trim().startsWith('-') ? '-' : '';
    let digits = text.replace(decimal ? /[^\d.]/g : /\D/g, '').slice(0, 15);
    if (decimal) {
      const [int, ...rest] = digits.split('.');
      digits = rest.length ? `${int}.${rest.join('').slice(0, 2)}` : int;
    }
    const [int, frac] = digits.split('.');
    const grouped = int ? digitsFormat.format(Number(int)) : '';
    return minus + (frac !== undefined ? `${grouped || '0'}.${frac}` : grouped);
  }
  /** 쉼표를 새로 넣어도 커서가 고치던 자리에 남게 해요. */
  function formatInPlace(input, options) {
    const right = input.value.slice(input.selectionEnd ?? input.value.length).replace(/[^\d.]/g, '').length;
    const text = formatNumberInput(input.value, options);
    input.value = text;
    let at = text.length;
    for (let left = right; left > 0 && at > 0; at -= 1) if (/[\d.]/.test(text[at - 1])) left -= 1;
    if (text[at - 1] === ',') at -= 1; // 쉼표 뒤에 서면 지우기를 눌러도 숫자가 안 지워져요.
    input.setSelectionRange(at, at);
    return text;
  }
  const parseNumberInput = (text) => {
    const value = Number(String(text).replace(/[^\d.-]/g, ''));
    return Number.isFinite(value) ? value : 0;
  };

  function buildField(field, values, changed) {
    const id = `f-${++fieldSeq}`;
    const set = (value) => { values[field.key] = value; changed(); };
    const wrap = h('div.field');
    const label = field.label ? h('label', { for: id }, field.label) : null;
    const hint = field.hint ? h('small', {}, typeof field.hint === 'function' ? field.hint(values) : field.hint) : null;
    const disabled = typeof field.disabled === 'function' ? field.disabled(values) : field.disabled;
    let refresh = null;

    switch (field.type) {
      case 'note':
        return { wrap: h('p.form-note', {}, field.text), refresh: null };
      case 'custom':
        return { wrap: field.render(values, set), refresh: null };
      case 'money':
      case 'decimal':
      case 'percent': {
        const decimal = () => field.type !== 'money' || Boolean(field.decimal?.(values));
        const suffix = () => (typeof field.suffix === 'function' ? field.suffix(values) : field.suffix) || (field.type === 'percent' ? '%' : '원');
        const suffixNode = h('i', {}, suffix());
        const input = h('input', {
          id, type: 'text', inputmode: decimal() ? 'decimal' : 'numeric', autocomplete: 'off', placeholder: field.placeholder || '0', disabled,
          value: values[field.key] ? formatNumberInput(values[field.key], { decimal: decimal(), negative: field.negative }) : '',
          onInput: (event) => {
            set(parseNumberInput(formatInPlace(event.target, { decimal: decimal(), negative: field.negative })));
          },
        });
        refresh = () => {
          suffixNode.textContent = suffix();
          input.inputMode = decimal() ? 'decimal' : 'numeric';
        };
        append(wrap, label, h('div.money', {}, input, suffixNode), hint);
        break;
      }
      case 'select': {
        const options = typeof field.options === 'function' ? field.options(values) : field.options;
        append(wrap, label, h('select', { id, disabled, value: String(values[field.key] ?? ''), onChange: (event) => set(field.number ? Number(event.target.value) : event.target.value) },
          options.map(([value, text]) => h('option', { value: String(value) }, text))), hint);
        break;
      }
      case 'segmented': {
        const buttons = field.options.map(([value, text]) => h('button', {
          'aria-pressed': String(values[field.key] === value),
          onClick: () => { set(value); for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); },
          dataset: { value: String(value) },
        }, text));
        append(wrap, field.label ? h('span.label', {}, field.label) : null, h('div.segmented', { role: 'group', 'aria-label': field.label }, buttons), hint);
        break;
      }
      case 'toggle':
        return {
          wrap: h('div.setting-row', {},
            h('div', {}, h('b', {}, field.label), field.hint ? h('small', {}, field.hint) : null),
            h('label.switch', {}, h('input', { type: 'checkbox', 'aria-label': field.label, checked: Boolean(values[field.key]), onChange: (event) => set(event.target.checked) }), h('span'))),
          refresh: null,
        };
      case 'emoji': {
        const buttons = field.options.map((emoji) => h('button', {
          'aria-label': emoji, 'aria-pressed': String(values[field.key] === emoji),
          onClick: () => { set(emoji); for (const b of buttons) b.setAttribute('aria-pressed', String(b.textContent === emoji)); },
        }, emoji));
        append(wrap, h('span.label', {}, field.label), h('div.emoji-pick', {}, buttons));
        break;
      }
      case 'textarea':
        append(wrap, label, h('textarea', { id, placeholder: field.placeholder || '', value: values[field.key] || '', onInput: (event) => set(event.target.value) }), hint);
        break;
      default:
        append(wrap, label, h('input', {
          id, type: field.type || 'text', disabled, placeholder: field.placeholder || '', maxlength: field.maxLength || 60,
          autocomplete: 'off', value: values[field.key] ?? '', onInput: (event) => set(event.target.value),
          onChange: (event) => set(event.target.value),
        }), hint);
    }
    return { wrap, refresh };
  }

  /**
   * 입력 창 하나를 띄워요. onSave가 문자열을 돌려주면 그 문장을 오류로 보여주고 창을 닫지 않아요.
   */
  function formSheet({ title, subtitle, header, fields, values: initial = {}, note, submitLabel = '저장', onSave, onDelete, deleteLabel = '삭제', extra, autofocus = false }) {
    const values = { ...initial };
    const errorBox = h('p.form-error', { role: 'alert', hidden: true });
    const controls = [];
    const changed = () => {
      for (const c of controls) {
        if (c.field.show) c.wrap.hidden = !c.field.show(values);
        c.refresh?.();
      }
    };
    const form = h('form.form', { onSubmit: (event) => { event.preventDefault(); submit(); } });
    if (header) form.append(header);
    for (const field of fields) {
      const built = buildField(field, values, changed);
      controls.push({ field, ...built });
      form.append(built.wrap);
    }
    if (note) form.append(h('p.form-note', {}, note));
    form.append(errorBox);
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing && event.target.tagName === 'INPUT' && event.target.type !== 'checkbox') { event.preventDefault(); submit(); }
    });
    changed();
    const untouched = JSON.stringify(values);
    let submitting = false;

    const actions = [];
    if (onDelete) actions.push({ label: deleteLabel, kind: 'danger', run: (sheet) => { onDelete(values); sheet.close(); } });
    if (extra) actions.push(...extra(values));
    actions.push({ label: submitLabel, kind: 'primary', run: () => submit() });
    const sheet = openSheet({ title, subtitle, body: form, actions, dirty: () => JSON.stringify(values) !== untouched });

    async function submit() {
      if (submitting || sheet.closed) return; // 빠르게 두 번 눌러도 한 번만 저장해요.
      submitting = true;
      errorBox.hidden = true;
      try {
        const result = await onSave(values, sheet);
        if (typeof result === 'string') { errorBox.textContent = result; errorBox.hidden = false; return; }
        if (result !== false) sheet.close();
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      } finally { submitting = false; }
    }

    if (autofocus) requestAnimationFrame(() => form.querySelector('input:not([type=checkbox]):not([disabled])')?.focus());
    return sheet;
  }

  /* ---------------------------------------------------------- 가계부 입력 창 */

  function incomeForm(item, month = ui.month) {
    const data = monthData(month);
    const hasMain = data.incomes.some((x) => M.guessIncomeKind(x) === 'main');
    formSheet({
      title: item ? '수입 고치기' : '수입 추가', subtitle: M.monthLabel(month), autofocus: !item,
      fields: [
        { key: 'kind', label: '종류', type: 'segmented', options: [['main', '월급 · 고정 소득'], ['side', '부가 수입']] },
        { key: 'amount', label: '금액', type: 'money' },
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 월급, 부업, 이자, 배당, 용돈' },
      ],
      note: '부가 수입은 부업 · 이자 · 배당처럼 달마다 다를 수 있는 돈이에요. 수입은 다음 달에도 그대로 이어지니, 바뀌면 고쳐 주세요.',
      values: item ? { ...item, kind: M.guessIncomeKind(item) } : { kind: hasMain ? 'side' : 'main', name: '', amount: 0 },
      onSave: (v) => {
        if (!v.amount) return '금액을 입력해 주세요.';
        const target = monthData(month, true);
        const name = v.name.trim() || (v.kind === 'main' ? '월급' : '부가 수입');
        if (item) patch(target.incomes, item, { name, amount: v.amount, kind: v.kind });
        else target.incomes.push({ id: M.makeId(), name, amount: v.amount, kind: v.kind });
        commit(item ? '수입을 고쳤어요' : '수입을 추가했어요');
      },
      onDelete: item ? () => withUndo('수입을 지웠어요', () => {
        const target = monthData(month, true);
        target.incomes = target.incomes.filter((x) => x.id !== item.id);
      }) : null,
    });
  }

  /** 예산 짜기: 수입 → 소비 상한선(금액 또는 소득의 %) → 카테고리별로 나누기 */
  function planSheet(month = ui.month) {
    const data = monthData(month);
    const s = M.summarize(data, { month, subscriptions: ledger.subscriptions, fx: fxInfo().rate });
    const income = M.incomeBreakdown(data);
    const locked = s.fixedTotal + s.subscriptionTotal;
    const draft = {
      mode: data.plan?.mode || (income.total ? 'percent' : 'amount'),
      amount: data.plan?.amount || (income.total ? Math.round((income.total * 0.6) / 10000) * 10000 : 0),
      percent: data.plan?.percent || 60,
      budgets: Object.fromEntries(data.living.map((c) => [c.id, c.budget])),
    };
    const capOf = () => (draft.mode === 'percent' ? Math.round((income.total * draft.percent) / 100) : draft.amount);

    const capValue = h('strong');
    const capNote = h('small');
    const status = h('p.alloc-status');
    const comp = h('div');
    const percentLabel = h('b');
    const budgetInputs = new Map();

    const moneyInput = (value, label, onValue) => h('input', {
      type: 'text', inputmode: 'numeric', placeholder: '0', autocomplete: 'off', 'aria-label': label,
      value: value ? formatNumberInput(value) : '',
      onInput: (event) => { onValue(parseNumberInput(formatInPlace(event.target))); refresh(); },
    });

    const amountWrap = h('div.field', {}, h('span.label', {}, '한 달에 쓸 돈'),
      h('div.money', {}, moneyInput(draft.amount, '소비 상한 금액', (v) => { draft.amount = v; }), h('i', {}, '원')));
    const range = h('input', { type: 'range', min: 10, max: 100, step: 5, value: draft.percent, 'aria-label': '소득 대비 비율', onInput: (event) => { draft.percent = Number(event.target.value); refresh(); } });
    const percentWrap = h('div.field', {}, h('span.label', {}, '소득의 ', percentLabel, '를 쓸게요'), range,
      h('div.chip-row', {}, [40, 50, 60, 70, 80].map((p) => h('button.chip-btn', { onClick: () => { draft.percent = p; range.value = String(p); refresh(); } }, `${p}%`))));

    const modeButtons = [['percent', '소득의 %로'], ['amount', '금액으로']].map(([value, text]) => h('button', {
      'aria-pressed': String(draft.mode === value), dataset: { value }, disabled: value === 'percent' && !income.total,
      onClick: () => { draft.mode = value; for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.value === value)); refresh(); },
    }, text));

    const rows = data.living.map((c) => {
      const input = moneyInput(draft.budgets[c.id], `${c.name} 예산`, (v) => { draft.budgets[c.id] = v; });
      budgetInputs.set(c.id, input);
      return h('div.plan-row', {}, h('span.emoji', {}, c.emoji), h('span.name', {}, c.name), h('div.money', {}, input, h('i', {}, '원')));
    });

    function refresh() {
      const cap = capOf();
      const variable = cap - locked;
      const planned = Object.values(draft.budgets).reduce((a, b) => a + (b || 0), 0);
      const free = variable - planned;
      percentLabel.textContent = `${draft.percent}%`;
      amountWrap.hidden = draft.mode !== 'amount';
      percentWrap.hidden = draft.mode !== 'percent';
      capValue.textContent = M.won(cap);
      capNote.textContent = income.total
        ? `저축 · 투자 목표 ${M.won(income.total - cap)} (소득의 ${Math.round(((income.total - cap) / income.total) * 100)}%)`
        : '수입을 넣으면 저축 · 투자 목표도 계산해요';
      status.textContent = cap <= 0 ? '상한선을 정해 주세요.'
        : variable < 0 ? `고정비와 구독만으로 상한을 ${M.won(-variable)} 넘어요. 상한을 올려 주세요.`
          : free >= 0 ? `생활비로 쓸 수 있는 ${M.won(variable)} 중 ${M.won(free)}이 아직 남았어요`
            : `카테고리 합계가 생활비 한도보다 ${M.won(-free)} 많아요`;
      status.className = `alloc-status${cap > 0 && (variable < 0 || free < 0) ? ' warn' : ''}`;
      const parts = [
        { label: '고정비', value: s.fixedTotal, color: 'var(--g-fixed)' },
        { label: '구독', value: s.subscriptionTotal, color: 'var(--g-subs)' },
        ...data.living.filter((c) => draft.budgets[c.id] > 0).map((c, i) => ({ label: c.name, value: draft.budgets[c.id], color: PLAN_COLORS[i % PLAN_COLORS.length] })),
      ];
      if (free >= 1000) parts.push({ label: '안 나눈 돈', value: free, free: true });
      fill(comp, compositionBar(parts.filter((part) => part.value > 0), cap));
    }

    const autoFill = h('button.btn.soft.small', { onClick: () => {
      const { budgets, basedOn } = M.suggestBudgets(ledger, month, data.living, Math.max(capOf() - locked, 0));
      for (const b of budgets) {
        draft.budgets[b.id] = b.budget;
        budgetInputs.get(b.id).value = b.budget ? formatNumberInput(b.budget) : '';
      }
      refresh();
      toast(basedOn === 'history' ? '최근 3개월 동안 쓴 비율로 나눴어요' : '기록이 아직 없어 일반적인 비율로 나눴어요');
    } }, '알아서 나누기');

    const body = h('div.form', {},
      h('div.plan-income', {}, h('span', {}, `${M.monthLabel(month)} 들어오는 돈`), h('strong', {}, M.won(income.total)),
        h('small', {}, income.total ? `월급 ${M.won(income.main)} · 부가 수입 ${M.won(income.side)}` : '먼저 가계부 → 수입에 월급과 부가 수입을 넣어 주세요')),
      h('div.field', {}, h('span.label', {}, '소비 상한선 정하기'), h('div.segmented', { role: 'group', 'aria-label': '상한선 정하는 방식' }, modeButtons)),
      percentWrap, amountWrap,
      h('div.plan-cap-box', {}, h('span', {}, '한 달에 쓸 수 있는 돈'), capValue, capNote),
      h('div.plan-head', {},
        h('div', {}, h('b', {}, '어디에 쓸지 나누기'), h('small', {}, `고정비 ${M.won(s.fixedTotal)} · 구독 ${M.won(s.subscriptionTotal)}은 자동으로 들어가요`)),
        autoFill),
      comp, status,
      h('div.plan-rows', {}, rows),
      h('button.btn.ghost.small', { onClick: () => { sheet.close(); categoryManager(month); } }, '카테고리 추가 · 이름 바꾸기'));
    refresh();
    const untouched = JSON.stringify(draft);

    const actions = [];
    if (data.plan) {
      actions.push({ label: '상한선 없애기', kind: 'danger', run: (api) => {
        api.close();
        withUndo('소비 상한선을 없앴어요', () => { monthData(month, true).plan = null; });
      } });
    }
    actions.push({ label: '저장', kind: 'primary', run: (api) => {
      const cap = capOf();
      if (cap <= 0) { toast('소비 상한선을 정해 주세요.', { error: true }); return; }
      const target = monthData(month, true);
      target.plan = { mode: draft.mode, amount: draft.mode === 'amount' ? draft.amount : 0, percent: draft.percent };
      for (const c of target.living) if (c.id in draft.budgets) c.budget = draft.budgets[c.id] || 0;
      api.close();
      commit('예산을 저장했어요. 다음 달에도 이어져요');
    } });
    const sheet = openSheet({ title: `${M.monthLabel(month)} 예산 짜기`, subtitle: '수입 → 쓸 돈의 한도 → 어디에 쓸지 순서로 정해요', body, actions, wide: true, dirty: () => JSON.stringify(draft) !== untouched });
  }

  function fixedForm(item, month = ui.month) {
    formSheet({
      title: item ? '고정비 고치기' : '고정비 추가', subtitle: `${M.monthLabel(month)} · 다음 달에도 그대로 이어져요`, autofocus: !item,
      fields: [
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 월세, 통신비, 보험' },
        { key: 'amount', label: '매달 금액', type: 'money' },
      ],
      note: 'YouTube · Netflix 같은 구독은 가계부 → 구독에 넣으면 결제일까지 관리돼요.',
      values: item ? { ...item } : { name: '', amount: 0 },
      onSave: (v) => {
        if (!v.name.trim()) return '이름을 입력해 주세요.';
        if (!v.amount) return '금액을 입력해 주세요.';
        const data = monthData(month, true);
        if (item) patch(data.fixed, item, { name: v.name.trim(), amount: v.amount });
        else data.fixed.push({ id: M.makeId(), name: v.name.trim(), amount: v.amount });
        commit(item ? '고정비를 고쳤어요' : '고정비를 추가했어요');
      },
      onDelete: item ? () => withUndo('고정비를 지웠어요', () => {
        const data = monthData(month, true);
        data.fixed = data.fixed.filter((x) => x.id !== item.id);
      }) : null,
    });
  }

  function learnRule(desc, categoryName) {
    const keyword = String(desc).trim().split(/\s+/)[0];
    if (keyword && keyword.length >= 2 && !/^\d/.test(keyword)) ledger.rules[keyword] = categoryName;
  }

  function transactionForm(tx, month = ui.month) {
    const data = monthData(month);
    const defaultDate = month === M.currentMonth() ? M.today() : `${month}-01`;
    formSheet({
      title: tx ? '지출 고치기' : '지출 추가', autofocus: !tx,
      fields: [
        { key: 'amount', label: '금액', type: 'money' },
        { key: 'desc', label: '내용', type: 'text', placeholder: '예) 점심 김밥' },
        { key: 'categoryId', label: '분류', type: 'select', options: data.living.map((c) => [c.id, `${c.emoji} ${c.name}`]) },
        { key: 'date', label: '날짜', type: 'date' },
      ],
      note: tx ? '분류를 바꾸면 다음부터 같은 내용은 그 분류로 기억해요.' : null,
      values: tx ? { ...tx } : { amount: 0, desc: '', categoryId: (data.living.find((c) => c.name === '기타') || data.living[0])?.id, date: defaultDate },
      onSave: (v) => {
        if (!v.amount) return '금액을 입력해 주세요.';
        if (!M.isDate(v.date)) return '날짜를 확인해 주세요.';
        if (v.date > M.today()) return '미래 날짜는 기록할 수 없어요.';
        const source = monthData(month, true);
        const targetMonth = v.date.slice(0, 7);
        const target = monthData(targetMonth, true);
        const category = source.living.find((c) => c.id === v.categoryId) || ensureCategory(source, '기타');
        const targetCategory = targetMonth === month ? category : ensureCategory(target, category.name);
        if (tx) source.transactions = source.transactions.filter((x) => x.id !== tx.id);
        target.transactions.push({ id: tx?.id || M.makeId(), date: v.date, desc: v.desc.trim() || '지출', amount: v.amount, categoryId: targetCategory.id });
        if (tx && tx.categoryId !== v.categoryId) learnRule(v.desc, category.name);
        commit(tx ? '지출을 고쳤어요' : '지출을 기록했어요');
      },
      onDelete: tx ? () => withUndo('지출을 지웠어요', () => {
        const source = monthData(month, true);
        source.transactions = source.transactions.filter((x) => x.id !== tx.id);
      }) : null,
    });
  }

  const EMOJIS = ['🍚', '☕', '🚌', '🛍️', '🧺', '💊', '🎬', '📦', '🏠', '📱', '📚', '✈️', '🎁', '🐾', '🍺', '💇', '🧸', '🏃', '🛡️', '🚗', '🍽️', '🍪', '💡', '🏷️'];

  function categoryForm(category, month = ui.month) {
    formSheet({
      title: category ? '카테고리 고치기' : '카테고리 추가', subtitle: `${M.monthLabel(month)} 예산`,
      fields: [
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 식비', maxLength: 20 },
        { key: 'emoji', label: '아이콘', type: 'emoji', options: EMOJIS },
        { key: 'budget', label: '한 달 예산', type: 'money', hint: '0원이면 예산 없이 쓴 돈만 모아 보여줘요' },
      ],
      values: category ? { ...category } : { name: '', emoji: '🏷️', budget: 0 },
      onSave: (v) => {
        const name = v.name.trim();
        if (!name) return '이름을 입력해 주세요.';
        const data = monthData(month, true);
        if (data.living.some((c) => c.name === name && c.id !== category?.id)) return '같은 이름의 카테고리가 있어요.';
        if (category) patch(data.living, category, { name, emoji: v.emoji, budget: v.budget });
        else data.living.push({ id: M.makeId(), name, emoji: v.emoji, budget: v.budget });
        commit('카테고리를 저장했어요');
      },
      onDelete: category && category.name !== '기타' ? () => withUndo(`${category.name}을 지웠어요. 기록은 ‘기타’로 옮겼어요`, () => {
        const data = monthData(month, true);
        const fallback = ensureCategory(data, '기타');
        for (const tx of data.transactions) if (tx.categoryId === category.id) tx.categoryId = fallback.id;
        data.living = data.living.filter((c) => c.id !== category.id);
      }) : null,
      extra: category && monthData(month).transactions.some((tx) => tx.categoryId === category.id) ? () => [{ label: '지출 보기', kind: 'soft', run: (sheet) => {
        sheet.close();
        Object.assign(ui, { month, txCategory: category.id, txQuery: '', txAll: true });
        go('ledger', { focus: 'transactions' });
      } }] : null,
    });
  }

  function categoryManager(month = ui.month) {
    const data = monthData(month);
    const s = M.summarize(data, { month, subscriptions: ledger.subscriptions, fx: fxInfo().rate });
    const sheet = openSheet({
      title: '카테고리 · 예산', subtitle: `${M.monthLabel(month)} · 눌러서 이름과 예산을 바꿔요`,
      body: h('div.list', {}, data.living.map((c) => row({
        lead: c.emoji, title: c.name || '이름 없음', sub: c.budget ? `예산 ${M.won(c.budget)}` : '예산 없음',
        amount: M.won(s.categorySpending[c.id] || 0), meta: '이번 달 사용',
        onClick: () => { sheet.close(); categoryForm(c, month); },
      }))),
      actions: [{ label: '카테고리 추가', kind: 'primary', run: (api) => { api.close(); categoryForm(null, month); } }],
    });
  }

  /* ---------------------------------------------------------- 자산 입력 창 */

  function assetForm(asset, preset = {}) {
    const placeholders = { bank: '예) 월급통장, 생활비 통장', cash: '예) 지갑, 비상금', deposit: '예) 토스증권 예수금', other: '예) 전세 보증금, 금' };
    formSheet({
      title: asset ? '자산 고치기' : '자산 추가', subtitle: '오늘 기준 잔액을 적어 주세요', autofocus: !asset,
      fields: [
        { key: 'kind', label: '종류', type: 'segmented', options: [['bank', '은행'], ['cash', '현금'], ['deposit', '예수금'], ['other', '기타']] },
        { key: 'institution', label: '은행', type: 'select', show: (v) => v.kind === 'bank', options: [['', '선택 안 함'], ...M.BANKS.map((b) => [b.id, b.name])],
          hint: '고르면 아이콘과 함께 은행별로 모아 보여줘요' },
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 월급통장' },
        { key: 'amount', label: '잔액', type: 'money' },
        { key: 'brokerId', label: '증권사 · 거래소', type: 'select', options: [['', '선택 안 함'], ...API_BROKERS.map((id) => [id, B.adapters[id].name])], show: (v) => v.kind === 'deposit',
          hint: '고르면 투자 화면의 그 계좌에 함께 보여요' },
        { key: 'memo', label: '메모', type: 'text', placeholder: '예) 생활비 통장, 연 2.5%' },
      ],
      note: asset?.updatedAt ? `마지막으로 잔액을 바꾼 날: ${shortDate(asset.updatedAt)}` : null,
      values: asset ? { ...asset, kind: M.guessAssetKind(asset), institution: asset.institution || '', brokerId: asset.brokerId || '' }
        : { kind: preset.kind || 'bank', institution: preset.institution || '', name: preset.name || '', amount: 0, brokerId: preset.brokerId || '', memo: '' },
      onSave: (v) => {
        const institution = v.kind === 'bank' ? v.institution || M.guessInstitution(v.name) : '';
        const name = v.name.trim() || (institution && institution !== 'other' ? `${M.bankName(institution)} 통장` : '');
        if (!name) return `이름을 입력해 주세요. ${placeholders[v.kind] || ''}`;
        const data = currentData();
        const next = { name, amount: v.amount, kind: v.kind, memo: v.memo.trim() };
        if (!asset || asset.amount !== v.amount) next.updatedAt = M.today();
        const brokerId = v.kind === 'deposit' && v.brokerId ? v.brokerId : '';
        if (asset) {
          const target = patch(data.assets, asset, next);
          if (brokerId) target.brokerId = brokerId; else delete target.brokerId;
          if (institution) target.institution = institution; else delete target.institution;
        } else {
          data.assets.push({ id: M.makeId(), ...next, ...(institution ? { institution } : {}), ...(brokerId ? { brokerId } : {}) });
        }
        commit(asset ? '자산을 고쳤어요' : '자산을 추가했어요');
      },
      onDelete: asset ? () => withUndo('자산을 지웠어요', () => {
        const data = currentData();
        data.assets = data.assets.filter((x) => x.id !== asset.id);
      }) : null,
    });
  }

  function savingForm(item) {
    formSheet({
      title: item ? '저축 고치기' : '저축 추가', autofocus: !item,
      fields: [
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 청년도약계좌, 주택청약' },
        { key: 'place', label: '금융기관', type: 'text', placeholder: '예) 기업은행' },
        { key: 'amount', label: '지금까지 모은 돈', type: 'money' },
        { key: 'monthlyContribution', label: '매달 넣는 돈', type: 'money', hint: '다음 달로 넘어갈 때 잔액에 자동으로 더해져요' },
      ],
      values: item ? { ...item } : { name: '', place: '', amount: 0, monthlyContribution: 0 },
      onSave: (v) => {
        if (!v.name.trim()) return '이름을 입력해 주세요.';
        const data = currentData();
        const next = { name: v.name.trim(), place: v.place.trim(), amount: v.amount, monthlyContribution: v.monthlyContribution };
        if (item) patch(data.savings, item, next); else data.savings.push({ id: M.makeId(), note: '', ...next });
        commit(item ? '저축을 고쳤어요' : '저축을 추가했어요');
      },
      onDelete: item ? () => withUndo('저축을 지웠어요', () => {
        const data = currentData();
        data.savings = data.savings.filter((x) => x.id !== item.id);
      }) : null,
    });
  }

  function debtForm(item) {
    formSheet({
      title: item ? '빚 고치기' : '빚 추가', autofocus: !item,
      fields: [
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 학자금 대출, 이번 달 카드값' },
        { key: 'lender', label: '어디서', type: 'text', placeholder: '예) 한국장학재단' },
        { key: 'amount', label: '남은 금액', type: 'money' },
        { key: 'payment', label: '매달 갚는 돈', type: 'money', hint: '다음 달로 넘어갈 때 남은 금액에서 자동으로 빠져요' },
        { key: 'includeInNetWorth', label: '순자산에서 빼기', type: 'toggle', hint: '곧 갚을 카드값처럼 잠깐 생긴 빚은 꺼두세요' },
      ],
      values: item ? { ...item } : { name: '', lender: '', amount: 0, payment: 0, includeInNetWorth: true },
      onSave: (v) => {
        if (!v.name.trim()) return '이름을 입력해 주세요.';
        const data = currentData();
        const next = { name: v.name.trim(), lender: v.lender.trim(), amount: v.amount, payment: v.payment, includeInNetWorth: v.includeInNetWorth };
        if (item) patch(data.debts, item, next); else data.debts.push({ id: M.makeId(), ...next });
        commit(item ? '빚을 고쳤어요' : '빚을 추가했어요');
      },
      onDelete: item ? () => withUndo('빚을 지웠어요', () => {
        const data = currentData();
        data.debts = data.debts.filter((x) => x.id !== item.id);
      }) : null,
    });
  }

  function investmentForm(item) {
    const fromBroker = item?.source === 'broker';
    formSheet({
      title: item ? (fromBroker ? '종목 정보' : '투자 고치기') : '투자 직접 추가', autofocus: !item,
      subtitle: fromBroker ? `${accountName(item.brokerId)}에서 불러온 종목` : null,
      fields: [
        { key: 'type', label: '종류', type: 'select', disabled: fromBroker, options: ['주식', 'ETF', '펀드', '채권', '연금', '코인', '기타'].map((x) => [x, x]) },
        { key: 'place', label: '종목 · 상품 이름', type: 'text', placeholder: '예) TIGER 미국S&P500', disabled: fromBroker, maxLength: 80 },
        { key: 'amount', label: '지금 평가금', type: 'money', disabled: fromBroker },
        { key: 'principal', label: '넣은 원금', type: 'money', disabled: fromBroker, hint: fromBroker ? null : '원금을 적어야 수익률이 계산돼요' },
        { key: 'monthlyContribution', label: '매달 더 넣는 돈', type: 'money' },
        { key: 'targetReturn', label: '기대 연 수익률', type: 'percent', decimal: () => true, negative: true, hint: '미래 시뮬레이션과 다음 달 예상에만 쓰여요' },
      ],
      note: fromBroker ? '평가금과 원금은 증권사에서 다음에 조회할 때 자동으로 바뀌어요. 매달 넣는 돈과 기대 수익률만 고칠 수 있어요.' : null,
      values: item ? { ...item, place: item.holdingName || item.place } : { type: 'ETF', place: '', amount: 0, principal: 0, monthlyContribution: 0, targetReturn: 0 },
      onSave: (v) => {
        const data = currentData();
        if (fromBroker) {
          patch(data.investments, item, { monthlyContribution: v.monthlyContribution, targetReturn: v.targetReturn });
        } else {
          if (!v.place.trim()) return '종목이나 상품 이름을 입력해 주세요.';
          const next = { type: v.type, place: v.place.trim(), amount: v.amount, principal: v.principal, monthlyContribution: v.monthlyContribution, targetReturn: v.targetReturn };
          if (item) patch(data.investments, item, next); else data.investments.push({ id: M.makeId(), note: '', source: 'manual', quantity: 0, ...next });
        }
        commit('투자를 저장했어요');
      },
      onDelete: item && !fromBroker ? () => withUndo('투자를 지웠어요', () => {
        const data = currentData();
        data.investments = data.investments.filter((x) => x.id !== item.id);
      }) : null,
    });
  }

  /* ---------------------------------------------------------- 구독 입력 창 */

  function subscriptionForm(sub, service) {
    const svc = sub ? C.get(sub.service) : service;
    const now = M.currentMonth();
    const cancelled = Boolean(sub?.endMonth && sub.endMonth <= now);
    const setEnd = (endMonth) => { const target = ledger.subscriptions.find((x) => x.id === sub.id); if (target) target.endMonth = endMonth; };
    const values = sub ? { ...sub } : {
      service: svc?.id || 'custom', name: svc?.name || '', price: svc?.price || 0, currency: svc?.currency || 'KRW',
      cycle: svc?.cycle || 'monthly', billingDay: Number(M.today().slice(8)), billingMonth: Number(M.today().slice(5, 7)),
      startMonth: now, endMonth: null, memo: svc?.memo || '',
    };
    const header = h('div.row', { style: { borderBottom: '0', minHeight: '0', padding: '0 0 4px' } },
      h('span.row-lead', { style: { background: 'transparent' } }, C.serviceIcon(sub || values.service !== 'custom' ? (sub || values.service) : { service: 'custom', name: values.name || '?' }, 44)),
      h('span.row-main', {}, h('span.row-title', {}, svc?.name || values.name || '직접 입력'),
        h('span.row-sub', {}, svc ? C.CATEGORIES.find((c) => c.id === svc.cat)?.name || '' : '목록에 없는 구독')),
      h('span'));

    formSheet({
      title: sub ? (cancelled ? '해지한 구독' : '구독 고치기') : '구독 추가',
      header, autofocus: !sub && !svc,
      fields: [
        { key: 'name', label: '이름', type: 'text', placeholder: '예) 헬스장, 넷플릭스 가족 공유' },
        { key: 'currency', label: '결제 통화', type: 'segmented', options: [['KRW', '원화 ₩'], ['USD', '달러 $']] },
        { key: 'price', label: '결제 금액', type: 'money', decimal: (v) => v.currency === 'USD', suffix: (v) => (v.currency === 'USD' ? '$' : '원'),
          hint: (v) => (svc && !sub ? '참고 요금이에요. 실제 결제 금액으로 바꿔 주세요.' : v.currency === 'USD' ? '원화로 환산해 가계부에 넣어요' : null) },
        { key: 'cycle', label: '결제 주기', type: 'segmented', options: [['monthly', '매월'], ['yearly', '매년']] },
        { key: 'billingMonth', label: '결제 월', type: 'select', number: true, show: (v) => v.cycle === 'yearly', options: Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1}월`]) },
        { key: 'billingDay', label: '결제일', type: 'select', number: true, options: Array.from({ length: 31 }, (_, i) => [i + 1, `${i + 1}일${i === 30 ? ' (말일)' : ''}`]) },
        { key: 'startMonth', label: '언제부터', type: 'month', hint: '이 달부터 가계부 지출에 들어가요' },
        { key: 'memo', label: '메모', type: 'text', placeholder: '예) 프리미엄 요금제, 가족 공유' },
      ],
      values,
      onSave: (v) => {
        if (!v.name.trim()) return '이름을 입력해 주세요.';
        if (!(v.price > 0)) return '결제 금액을 입력해 주세요.';
        if (!M.isMonth(v.startMonth)) return '시작 달을 확인해 주세요.';
        const next = M.normalizeSubscription({ ...values, ...v, name: v.name.trim(), memo: v.memo.trim(), id: sub?.id }, now);
        if (sub) patch(ledger.subscriptions, sub, next); else ledger.subscriptions.push(next);
        commit(sub ? '구독을 고쳤어요' : `${next.name} 구독을 등록했어요`);
      },
      onDelete: sub ? () => withUndo('구독 기록을 지웠어요', () => {
        ledger.subscriptions = ledger.subscriptions.filter((x) => x.id !== sub.id);
      }) : null,
      deleteLabel: '기록 삭제',
      extra: sub ? () => [cancelled
        ? { label: '다시 구독', kind: 'soft', run: (sheet) => { sheet.close(); setEnd(null); commit(`${sub.name}을 다시 구독 중으로 바꿨어요`); } }
        : { label: '해지', kind: 'soft', run: async (sheet) => {
          sheet.close();
          const ok = await confirmSheet({ title: `${sub.name} 해지`, message: `${M.monthLabel(now)}까지 쓰고 다음 달부터 가계부에서 빠져요. 지난달 기록은 그대로 남아요.`, confirmLabel: '해지하기' });
          if (!ok) return;
          setEnd(M.addMonths(now, 1));
          commit(`${sub.name}을 해지했어요`);
        } }] : null,
    });
  }

  function openCatalog() {
    const owned = new Set(ledger.subscriptions.filter((s) => !s.endMonth || s.endMonth > M.currentMonth()).map((s) => s.service));
    const results = h('div');
    const search = h('input', { type: 'search', placeholder: '서비스 이름 검색', 'aria-label': '서비스 검색', autocomplete: 'off', onInput: () => draw(search.value) });
    let sheet;

    const item = (service) => h('button.catalog-item', { onClick: () => { sheet.close(); subscriptionForm(null, service); } },
      C.serviceIcon(service.id, 46), service.name, owned.has(service.id) ? h('span.owned', {}, '구독 중') : null);

    function draw(query) {
      const q = query.trim().toLowerCase();
      const custom = h('button.catalog-item', { onClick: () => { sheet.close(); subscriptionForm(null, null); } },
        h('span.row-lead', { style: { width: '46px', height: '46px', fontSize: '22px' } }, '＋'), '직접 입력');
      if (q) {
        const found = C.SERVICES.filter((s) => s.name.toLowerCase().includes(q) || s.id.includes(q));
        fill(results, h('div.catalog-grid', {}, found.map(item), custom),
          found.length ? null : h('p.card-foot', {}, '목록에 없으면 ‘직접 입력’으로 추가해 주세요.'));
        return;
      }
      fill(results,
        h('div.catalog-grid', {}, custom),
        C.CATEGORIES.map((category) => h('div.catalog-group', {}, h('h3', {}, category.name),
          h('div.catalog-grid', {}, C.SERVICES.filter((s) => s.cat === category.id).map(item)))));
    }
    draw('');

    sheet = openSheet({
      title: '구독 추가', subtitle: '서비스를 고르면 참고 요금이 채워져요', wide: true,
      body: [h('div.catalog-search', {}, icon('search', 20), search), results],
    });
  }

  function fxForm() {
    const info = fxInfo();
    formSheet({
      title: '달러 환율', subtitle: '달러로 결제하는 구독을 원화로 바꿀 때 써요',
      fields: [{ key: 'rate', label: '1달러 =', type: 'money', decimal: () => true, placeholder: String(Math.round(info.rate)), hint: '비워두면 증권사 조회 환율, 없으면 1,400원을 써요' }],
      values: { rate: ledger.settings.usdKrw || 0 },
      onSave: (v) => {
        if (v.rate && (v.rate < 100 || v.rate > 10000)) return '환율을 확인해 주세요.';
        ledger.settings.usdKrw = v.rate || null;
        commit('환율을 저장했어요');
      },
    });
  }

  /* ---------------------------------------------------------- 금융기관 연동 창 */

  const doneBanner = (sub) => h('div.done-banner', { role: 'status' }, h('span', {}, icon('check', 20)), h('div', {}, h('b', {}, '연동이 완료되었습니다'), sub ? h('small', {}, sub) : null));

  function brokerSheet(id) {
    if (B.state().configs?.[id]?.configured) connectedSheet(id); else connectSheet(id);
  }

  /** 연동된 상태: 입력칸은 잠그고, 해지는 따로 확인을 받아요. */
  function connectedSheet(id) {
    const adapter = B.adapters[id];
    const bs = B.state();
    const config = bs.configs[id];
    const status = bs.statuses?.[id];
    const snap = bs.snapshots?.[id];
    const locked = (field) => {
      if (field.type === 'select') return field.options.find(([value]) => value === config[field.key])?.[1] || field.options[0][1];
      if (field.once) return '저장하지 않아요';
      if (field.secret) return '••••••••••••';
      const value = String(config[field.key] || '');
      return value ? `${'•'.repeat(Math.max(value.length - 4, 2))}${value.slice(-4)}` : '비워 둠';
    };
    const summary = snap?.summary || {};
    const notes = id === 'kb' && snap ? [
      summary.overdraft ? `마이너스 통장에서 쓴 ${M.won(summary.overdraft)}은 자산에 넣지 않았어요. 필요하면 빚으로 적어 주세요.` : null,
      summary.loanCount ? `대출 ${summary.loanCount}건${summary.loanTotal ? ` · ${M.won(summary.loanTotal)}` : ''}이 있어요. 빚에는 자동으로 넣지 않아요.` : null,
      summary.foreignCount ? `외화 계좌 ${summary.foreignCount}개는 합계에서 뺐어요.` : null,
      summary.pendingFunds ? `오늘 기준가가 아직 없는 펀드 ${summary.pendingFunds}개는 마지막 금액을 쓰거나 합계에서 뺐어요.` : null,
    ].filter(Boolean) : [];
    if (ui.folds[`keys-${id}`] === undefined) ui.folds[`keys-${id}`] = true;
    openSheet({
      title: adapter.name,
      body: h('div.form', {},
        doneBanner(snap ? `${syncTime(snap.syncedAt)}에 불러왔어요${bs.schedule?.enabled === false ? '' : ' · 매일 자정에 새로고침'}` : '아직 불러온 자산이 없어요'),
        status?.state === 'error' ? h('p.form-error', { role: 'alert' }, status.message) : null,
        snap?.accounts?.length ? h('div.list', {}, snap.accounts.map((a) => row({ lead: C.bankIcon(id, 40), className: 'sub-row', title: a.name, sub: `${a.type} · ${a.label}`, amount: M.won(a.amount) }))) : null,
        notes.length ? h('p.form-note', {}, notes.join(' ')) : null,
        fold(`keys-${id}`, { title: '연동 정보', flat: true }, h('div.form', {}, adapter.fields.map((field) => h('div.field', {}, h('label', { for: `locked-${id}-${field.key}` }, field.label),
          h('input', { id: `locked-${id}-${field.key}`, type: 'text', disabled: true, value: locked(field) }))))),
        h('p.form-note', {}, adapter.note)),
      actions: [
        { label: '연동 해지', kind: 'danger', run: (sheet) => disconnectFlow(id, sheet) },
        status?.paused ? null : { label: '새로고침', kind: 'primary', disabled: bs.busy, run: (sheet) => { sheet.close(); if (id === 'kb') toast('국민은행에서 불러오는 중이에요. 1~2분 걸릴 수 있어요.'); refreshBroker(id); } },
      ].filter(Boolean),
    });
  }

  async function disconnectFlow(id, sheet) {
    const { name } = B.adapters[id];
    const ok = await confirmSheet({
      title: '정말 연동을 해지할까요?',
      message: `${name}의 키를 지우고 자동 조회를 멈춰요.${id === 'kb' ? ' CODEF에 등록한 로그인 정보도 함께 지워요.' : ''} 마지막으로 불러온 자산은 남아 있고, 다시 연동하려면 키를 새로 입력해야 해요.`,
      confirmLabel: '해지하기', danger: true,
    });
    if (!ok) return;
    sheet.setActions([{ label: '해지하는 중…', kind: 'soft', disabled: true, run: () => {} }]);
    try {
      const warning = await B.disconnect(id);
      sheet.close();
      if (warning) openSheet({ title: `${name} 연동을 해지했어요`, body: h('p.form-note', {}, warning), actions: [{ label: '확인', kind: 'primary', run: (api) => api.close() }] });
      else toast(`${name} 연동을 해지했어요`);
    } catch (error) { sheet.close(); toast(error.message, { error: true }); }
  }

  /** 키를 넣고 실제로 조회가 되는지 확인해요. 실패하면 입력한 값은 그대로 두고 이유를 보여줘요. */
  function connectSheet(id) {
    const adapter = B.adapters[id];
    const bs = B.state();
    const inputs = {};
    const errorBox = h('p.form-error', { role: 'alert', hidden: true });
    const fields = adapter.fields.map((field) => {
      const fieldId = `broker-${id}-${field.key}`;
      const control = field.type === 'select'
        ? h('select', { id: fieldId, disabled: !bs.available, value: field.options[0][0] }, field.options.map(([value, text]) => h('option', { value }, text)))
        : h('input', { id: fieldId, type: field.secret ? 'password' : 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', disabled: !bs.available,
          inputmode: field.numeric ? 'numeric' : null, placeholder: field.placeholder || '' });
      inputs[field.key] = control;
      return h('div.field', {}, h('label', { for: fieldId }, field.label), control);
    });
    const consent = adapter.consent ? h('input', { type: 'checkbox', id: `consent-${id}`, disabled: !bs.available }) : null;
    const showError = (text) => { errorBox.textContent = text; errorBox.hidden = false; errorBox.scrollIntoView({ block: 'center' }); };
    const lock = (value) => { for (const node of [...Object.values(inputs), consent].filter(Boolean)) node.disabled = value; };

    const idle = [{ label: '연동하기', kind: 'primary', disabled: !bs.available, run: async (sheet) => {
      errorBox.hidden = true;
      const values = Object.fromEntries(Object.entries(inputs).map(([key, node]) => [key, key === 'bankPassword' ? node.value : node.value.trim()]));
      const missing = adapter.fields.find((f) => !values[f.key] && f.key !== 'accountSeq');
      if (missing) { showError(`${missing.label} 값을 입력해 주세요.`); inputs[missing.key].focus(); return; }
      if (consent && !consent.checked) { showError('위 내용에 동의해야 연동할 수 있어요.'); return; }
      lock(true);
      sheet.setActions([{ label: adapter.slow ? '확인하는 중… 1~2분 걸릴 수 있어요' : '확인하는 중…', kind: 'primary', disabled: true, run: () => {} }]);
      try {
        const snapshot = await B.connect(id, values);
        for (const node of Object.values(inputs)) if (node.tagName === 'INPUT') node.value = '';
        sheet.close();
        connectedSheet(id);
        offerDuplicates(snapshot);
      } catch (error) {
        if (sheet.closed) { toast(error.message, { error: true }); return; }
        lock(false);
        sheet.setActions(idle);
        showError(error.message);
      }
    } }];

    openSheet({
      title: `${adapter.name} 연동`, subtitle: '잔액과 보유 자산을 조회만 해요',
      dirty: () => Object.values(inputs).some((node) => node.tagName === 'INPUT' && !node.disabled && node.value),
      body: h('div.form', {},
        bs.available ? null : h('p.form-note', {}, '연동은 모바일 앱에서 할 수 있어요.'),
        fold(`help-${id}`, { title: '키는 어디서 받나요?', flat: true },
          h('ol.form-steps', {}, adapter.steps.map((step) => h('li', {}, step))),
          h('a.btn.soft.small', { href: adapter.docs, target: '_blank', rel: 'noopener noreferrer' }, icon('link', 16), adapter.docsLabel || '발급 화면 열기')),
        fields,
        consent ? h('label.check-line', {}, consent, h('span', {}, adapter.consent)) : null,
        errorBox,
        h('p.form-note', {}, adapter.note, ' 키는 이 휴대폰의 보안 저장소에 암호화해서 보관하고, 백업 파일과 AI에는 넣지 않아요.')),
      actions: idle,
    });
  }

  /** 직접 적어 둔 같은 은행 · 증권사 기록이 있으면 두 번 더해지지 않게 물어봐요. */
  async function offerDuplicates(snapshot) {
    if (!snapshot) return;
    const found = globalThis.LedgerSync.duplicates(currentData(), snapshot, M.guessInstitution);
    const rows = [...found.assets, ...found.savings, ...found.investments];
    if (!rows.length) return;
    const names = rows.slice(0, 3).map((item) => `‘${item.name || item.holdingName || item.place}’`).join(', ');
    const ok = await confirmSheet({
      title: '직접 적어 둔 기록을 지울까요?',
      message: `${names}${rows.length > 3 ? ` 외 ${rows.length - 3}개` : ''}가 ${snapshot.brokerName}에서 불러온 자산과 겹칠 수 있어요. 같은 돈이면 지워야 총 자산에 두 번 들어가지 않아요. 합계는 ${M.won(M.sum(rows))}이에요.`,
      confirmLabel: '겹치는 기록 지우기', cancelLabel: '그대로 두기',
    });
    if (!ok) return;
    const ids = new Set(rows.map((item) => item.id));
    withUndo('겹치는 기록을 지웠어요', () => {
      const data = currentData();
      for (const key of ['assets', 'savings', 'investments']) data[key] = data[key].filter((item) => !ids.has(item.id));
    });
  }

  /** 해지한 뒤 남은 기록 */
  function detachedSheet(id) {
    const { name } = B.adapters[id];
    const finish = (keep) => (sheet) => {
      sheet.close();
      withUndo(keep ? '이제 직접 고칠 수 있어요' : `${name} 기록을 지웠어요`, () => globalThis.LedgerSync.detach(currentData(), id, { keep, date: M.today(), makeId: M.makeId }));
    };
    openSheet({
      title: `${name} 연동을 해지했어요`,
      body: h('p.form-note', {}, '남아 있는 금액은 마지막으로 불러온 값이에요. 직접 관리하는 기록으로 바꾸거나 지울 수 있어요. 다시 연동하면 새 값으로 바뀌어요.'),
      actions: [{ label: '지우기', kind: 'danger', run: finish(false) }, { label: '직접 관리', kind: 'soft', run: finish(true) }, { label: '다시 연동', kind: 'primary', run: (sheet) => { sheet.close(); brokerSheet(id); } }],
    });
  }

  /* ==========================================================================
     화수분 (AI 자산 관리 도우미)
     ========================================================================== */

  const SUGGESTIONS = ['다음에 뭘 준비하면 좋을까?', '이번 달 지출 괜찮아?', '비상금은 얼마가 적당해?', '내 투자 비중 어때?'];

  const digest = () => {
    const names = Object.fromEntries(Object.entries(B.adapters).map(([id, adapter]) => [id, adapter.name]));
    M.ensureMonth(ledger, M.currentMonth());
    return A.buildDigest(M, ledger, { fx: fxInfo().rate, brokers: B.state().snapshots, names });
  };

  function rich(text) {
    const inline = (parts) => parts.map((part) => (part.bold ? h('b', {}, part.text) : part.text));
    return A.parseRich(text).map((block) => (block.type === 'list' ? h('ul', {}, block.items.map((item) => h('li', {}, inline(item)))) : h('p', {}, inline(block.parts))));
  }

  function renderAdvisor() {
    const state = A.state();
    return state.connected ? advisorRoom(state) : advisorIntro(state);
  }

  /** 모델 이름 뒤의 이/가. ‘5.6(육)이’, ‘5.5(오)가’, ‘Neon이’, ‘Luna가’ */
  const answering = (model) => `${model.name}${/[013678lmn]$/i.test(model.name) ? '이' : '가'}`;

  /** 회사 하나의 키를 넣는 칸들. 첫 화면과 연동 창이 함께 써요. */
  function advisorFields(id, { available, key, consent }) {
    const p = A.PROVIDERS[id];
    const note = h('p.form-note');
    const picked = () => A.modelOf(id, ui.advisorModels[id]);
    const explain = () => { note.textContent = available ? `${answering(picked())} 답해요. 요금은 쓴 만큼 내 ${p.company} 계정에서 나가고, 브리핑은 한 번에 ${picked().cost}원 안팎으로 예상해요. ${picked().privacy || p.privacy}` : '화수분은 모바일 앱에서 쓸 수 있어요.'; };
    const model = h('select', { id: `${key.id}-model`, disabled: !available, onChange: () => { ui.advisorModels[id] = model.value; explain(); } },
      p.models.map((m) => h('option', { value: m.id, selected: m.id === picked().id }, `${m.name} · ${m.tag.replace('추천 · ', '')}`)));
    explain();
    return [
      h('div.field', {}, h('label', { for: model.id }, '모델'), model),
      h('div.field', {}, h('label', { for: key.id }, `${p.name} API 키`), key),
      fold(`help-advisor-${id}`, { title: '키는 어디서 받나요?', flat: true },
        h('ol.form-steps', {}, p.steps.map((step) => h('li', {}, step)), h('li', {}, '월 사용 한도도 함께 정해 두면 안심이에요.')),
        h('a.btn.soft.small', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, icon('link', 16), `${p.console} 열기`)),
      h('label.check-line', {}, consent, h('span', {}, `자산 요약(종목 · 저축 · 빚의 이름과 금액, 분류별 지출 합계)을 ${p.company}에 보내 답을 받는 데 동의해요. 계좌번호와 메모는 보내지 않아요.`)),
      note,
    ];
  }
  const keyInput = (id, attrs) => h('input', { id, type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '복사한 키를 붙여넣어 주세요', ...attrs });
  const providerOptions = () => Object.entries(A.PROVIDERS).map(([id, p]) => [id, p.name]);
  const afterConnect = () => {
    toast('연동이 완료되었습니다');
    setTimeout(() => Pal.act('brief', 'hop', 2), 250);
    if (!A.state().schedule.notifications) N.call('notifyPermission').catch(() => {});
  };

  function advisorIntro(state) {
    const id = ui.advisorPick;
    const key = keyInput('advisor-key', { disabled: !state.available, 'data-keep': '1' });
    const consent = h('input', { type: 'checkbox', disabled: !state.available, checked: ui.advisorConsent === id, onChange: (event) => { ui.advisorConsent = event.target.checked ? id : null; } });
    const busy = state.live.busy === 'connect';
    const clearKey = () => { const node = document.getElementById('advisor-key'); if (node) node.value = ''; };
    const fail = (text) => { ui.advisorError = text; document.activeElement?.blur(); render(); requestAnimationFrame(() => document.querySelector('#view .form-error')?.scrollIntoView({ block: 'center' })); };
    const submit = async (event) => {
      event.preventDefault();
      const value = key.value.trim();
      if (!value) { fail('API 키를 입력해 주세요.'); return; }
      if (ui.advisorConsent !== id) { fail('자산 요약을 보내는 데 동의해야 시작할 수 있어요.'); return; }
      ui.advisorError = null;
      try {
        await A.connect(id, A.modelOf(id, ui.advisorModels[id]).id, value);
        clearKey();
        render();
        afterConnect();
      } catch (error) { fail(error.message); }
    };
    // 다른 회사로 바꾸면 넣던 키가 엉뚱한 곳으로 가지 않게 비워요.
    const pick = (next) => { clearKey(); Object.assign(ui, { advisorPick: next, advisorConsent: null, advisorError: null }); render(); };
    return [h('div.advisor-intro', {},
      h('div.intro-top', {}, Pal.get('happy', 136, { slot: 'intro' }), h('h2', {}, ADVISOR_NAME), h('p', {}, '내 자산을 보고 다음에 할 일을 알려주는 AI예요. 매일 저녁 8시에는 브리핑도 해요.')),
      h('form.card.form', { onSubmit: submit },
        busy ? null : seg('답해 줄 AI', providerOptions(), id, pick),
        advisorFields(id, { available: state.available, key, consent }),
        ui.advisorError ? h('p.form-error', { role: 'alert' }, ui.advisorError) : null,
        h('button.btn.primary.block', { type: 'submit', disabled: !state.available || busy }, busy ? '키를 확인하는 중…' : '시작하기'),
        h('button.btn.ghost.small', { onClick: () => digestSheet(id) }, '무엇을 보내는지 보기'))),
    ];
  }

  /** 연동한 회사의 모델 고르기. 이 키로 쓸 수 있는지 확인된 다음에 바뀌어요. */
  function modelPicker(id, onDone) {
    const box = h('div.model-list', { role: 'radiogroup', 'aria-label': '답할 모델' });
    const note = h('p.form-note');
    const draw = (checking) => {
      const current = A.modelOf(id);
      box.replaceChildren(...A.PROVIDERS[id].models.map((m) => h('button', {
        class: `model-option${m.id === current.id ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(m.id === current.id), disabled: Boolean(checking),
        onClick: async () => {
          if (m.id === A.modelOf(id).id) return;
          draw(m.id);
          try { await A.chooseModel(id, m.id); toast(`이제 ${answering(m)} 답해요`); onDone?.(); } catch (error) { toast(error.message, { error: true }); }
          draw();
        },
      }, h('span', {}, h('b', {}, m.name), h('small', {}, checking === m.id ? '이 키로 쓸 수 있는지 확인하는 중…' : m.tag)), h('em', {}, `약 ${m.cost}원`), icon('check', 18))));
      note.textContent = `요금은 브리핑 한 번의 예상이에요. ${current.privacy || A.PROVIDERS[id].privacy}`;
    };
    draw();
    return h('div.field', {}, h('span.field-label', {}, '답할 모델'), box, note);
  }

  /** 회사 하나의 연동 창: 연동 전에는 키 입력, 연동 뒤에는 잠긴 칸과 해지 버튼 */
  function providerSheet(id) {
    const p = A.PROVIDERS[id];
    const state = A.state();
    if (state.providers.includes(id)) {
      const active = state.provider === id;
      const rest = state.providers.filter((other) => other !== id);
      openSheet({
        title: p.name,
        body: h('div.form', {}, doneBanner(active ? '지금 이 AI가 답하고 있어요' : '지금은 쉬고 있어요'),
          modelPicker(id),
          h('div.field', {}, h('label', { for: 'advisor-locked' }, `${p.name} API 키`), h('input', { id: 'advisor-locked', type: 'text', disabled: true, value: '••••••••••••' }))),
        actions: [{ label: '연동 해지', kind: 'danger', run: async (sheet) => {
          const next = active ? rest[0] : state.provider;
          if (!await confirmSheet({ title: '정말 연동을 해지할까요?', confirmLabel: '해지하기', danger: true,
            message: rest.length ? `${p.name} 키를 이 휴대폰에서 지워요.${active ? ` 이제부터 ${A.PROVIDERS[next].name}가 답해요.` : ''} 대화와 브리핑은 남아요.`
              : `${p.name} 키와 대화, 브리핑을 이 휴대폰에서 지우고 저녁 브리핑을 멈춰요. 키 자체는 ${p.console}에서 지울 수 있어요.` })) return;
          sheet.close();
          try { await A.disconnect(id); toast(`${p.name} 연동을 해지했어요`); } catch (error) { toast(error.message, { error: true }); }
        } }, active ? { label: '확인', kind: 'primary', run: (sheet) => sheet.close() }
          : { label: '이 AI로 답하기', kind: 'primary', run: async (sheet) => { sheet.close(); try { await A.use(id); toast(`이제 ${p.name}가 답해요`); } catch (error) { toast(error.message, { error: true }); } } }],
      });
      return;
    }
    const key = keyInput('advisor-new-key', { disabled: !state.available });
    const consent = h('input', { type: 'checkbox', disabled: !state.available });
    const errorBox = h('p.form-error', { role: 'alert', hidden: true });
    const showError = (text) => { errorBox.textContent = text; errorBox.hidden = false; errorBox.scrollIntoView({ block: 'center' }); };
    const idle = [{ label: '연동하기', kind: 'primary', disabled: !state.available, run: async (sheet) => {
      errorBox.hidden = true;
      if (!key.value.trim()) { showError('API 키를 입력해 주세요.'); return; }
      if (!consent.checked) { showError('위 내용에 동의해야 연동할 수 있어요.'); return; }
      key.disabled = consent.disabled = true;
      sheet.setActions([{ label: '키를 확인하는 중…', kind: 'primary', disabled: true, run: () => {} }]);
      try { await A.connect(id, A.modelOf(id, ui.advisorModels[id]).id, key.value.trim()); key.value = ''; sheet.close(); afterConnect(); }
      catch (error) {
        if (sheet.closed) { toast(error.message, { error: true }); return; }
        key.disabled = consent.disabled = false;
        sheet.setActions(idle);
        showError(error.message);
      }
    } }];
    openSheet({ title: `${p.name} 연동`, body: h('div.form', {}, advisorFields(id, { available: state.available, key, consent }), errorBox), actions: idle, dirty: () => !key.disabled && Boolean(key.value) });
  }

  function advisorRoom(state) {
    const { live } = state;
    const brief = state.briefings[state.briefings.length - 1];
    const older = state.briefings.slice(0, -1).reverse().slice(0, 7);
    const messages = state.chat.slice(-60);
    const busy = Boolean(live.busy);
    const input = h('textarea', { id: 'advisor-input', rows: 1, placeholder: '무엇이든 물어보세요', 'aria-label': '화수분에게 질문', maxlength: 2000, 'data-keep': '1',
      onInput: (event) => grow(event.target),
      onKeydown: (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && matchMedia('(hover: hover)').matches) { event.preventDefault(); send(input.value); } } });
    const send = (text) => {
      const question = text.trim();
      if (!question || A.state().live.busy) return;
      input.value = '';
      A.ask(question);
      requestAnimationFrame(scrollToEnd);
    };
    const bubble = (role, content, attrs) => h('div', { class: `msg ${role}` }, role === 'assistant' ? Pal.get('calm', 34, { quiet: true }) : null, h('div.msg-body', attrs || {}, content));
    return [h('div.advisor-room', {},
      h('section.card.brief', {},
        h('div.brief-head', {}, Pal.get(live.busy === 'briefing' ? 'think' : brief ? 'happy' : 'sleep', 72, { slot: 'brief' }),
          h('div', {}, h('small', {}, brief ? `${syncTime(brief.at)} 브리핑` : ADVISOR_NAME),
            h('h2', {}, live.busy === 'briefing' ? '지금 상황을 살펴보고 있어요…' : brief ? brief.title : '첫 브리핑은 저녁 8시에 도착해요'))),
        brief && live.busy !== 'briefing' ? [h('div.rich', {}, rich(brief.text)), copyButton(`${brief.title}\n\n${brief.text}`)] : null,
        state.lastError && !busy ? h('p.form-error', {}, `지난 브리핑을 만들지 못했어요. ${state.lastError}`) : null,
        !brief && !busy ? h('button.btn.soft.block', { onClick: briefNow }, '지금 받아 보기') : null,
        older.length ? fold('briefs', { title: '지난 브리핑', flat: true }, older.map((item) => h('div.old-brief', {}, h('small', {}, syncTime(item.at)), h('b', {}, item.title), h('div.rich', {}, rich(item.text))))) : null),
      h('div.chat', { id: 'chat', 'aria-live': 'polite' },
        messages.map((m, i) => bubble(m.role, m.role === 'assistant' ? [h('div.rich', {}, rich(m.text)), i === messages.length - 1 && !live.question ? copyButton(m.text) : null] : m.text)),
        live.question ? bubble('user', live.question) : null,
        live.busy === 'chat' ? h('div.msg.assistant', {}, Pal.get(live.answer ? 'happy' : 'think', 34, { slot: 'live' }), h('div.msg-body', { id: 'live-answer' }, live.answer ? h('div.rich', {}, rich(live.answer)) : h('span.typing', { 'aria-label': '생각하는 중' }, h('i'), h('i'), h('i')))) : null,
        live.error ? h('div.msg.assistant', {}, Pal.get('worry', 34), h('div.msg-body', {}, h('p', {}, live.error),
          h('div.msg-actions', {}, live.question ? h('button.btn.soft.small', { onClick: () => A.ask(live.question) }, '다시 물어보기') : null, h('button.btn.ghost.small', { onClick: () => A.dismissError() }, '닫기')))) : null),
      h('div.composer', {},
        !messages.length && !live.question ? h('div.suggest', {}, SUGGESTIONS.map((text) => h('button.chip-btn', { disabled: busy, onClick: () => send(text) }, text))) : null,
        h('form.composer-box', { onSubmit: (event) => { event.preventDefault(); send(input.value); } }, input,
          live.busy === 'chat' ? h('button.send', { 'aria-label': live.stopping ? '멈추는 중' : '답 멈추기', disabled: live.stopping, onClick: A.stop }, icon('stop', 20))
            : h('button.send', { type: 'submit', 'aria-label': '보내기', disabled: busy }, icon('send', 20))),
        h('p.composer-note', {}, 'AI가 만든 답이라 틀릴 수 있어요. 투자 결정은 직접 확인하고 하세요.'))),
    ];
  }

  function grow(node) { node.style.height = 'auto'; node.style.height = `${Math.min(node.scrollHeight, 132)}px`; }
  function scrollToEnd() { document.querySelector('#chat')?.lastElementChild?.scrollIntoView({ block: 'end' }); }

  const copyButton = (text) => h('div.msg-actions', {}, h('button.btn.ghost.small', { onClick: () => copyText(text) }, icon('copy', 15), '복사'));
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('복사했어요'); }
    catch { toast('복사하지 못했어요. 글을 길게 눌러 복사해 주세요.', { error: true }); }
  }

  /** 답이 오는 동안에는 말풍선 하나만 바꿔요. 조각이 몰려 와도 화면 한 장에 한 번만 그려요. */
  let progressText = null;
  function advisorProgress(text) {
    if (progressText == null) requestAnimationFrame(() => { const latest = progressText; progressText = null; drawProgress(latest); });
    progressText = text;
  }
  /** 위로 올려 읽는 중이면 따라가지 않아요. */
  function drawProgress(text) {
    const node = document.getElementById('live-answer');
    if (!node) return;
    const near = document.documentElement.scrollHeight - innerHeight - scrollY < 160;
    fill(node, h('div.rich', {}, rich(text)));
    Pal.act('live', 'talk');
    if (near) scrollToEnd();
  }

  async function briefNow() {
    closeAllSheets();
    if (ui.view !== 'advisor') go('advisor');
    try { await A.briefNow(); scrollTo(0, 0); setTimeout(() => Pal.act('brief', 'hop'), 200); }
    catch (error) { await A.refresh(); toast(error.message, { error: true }); }
  }

  function digestSheet(id) {
    const p = A.PROVIDERS[id];
    openSheet({ title: '이만큼만 보내요', subtitle: `질문이나 브리핑을 할 때마다 ${p.company}에 보내는 자산 요약이에요`, wide: true,
      body: [h('p.form-note', {}, `질문할 때는 최근 대화도 함께 보내요. API 키는 인증에만 쓰고, 계좌번호 · 메모 · 지출 하나하나의 내용은 넣지 않아요. ${p.privacy}`),
        h('pre.digest', {}, JSON.stringify(digest(), null, 1).replace(/[{}[\]",]/g, '').replace(/^\s*\n/gm, ''))] });
  }

  function advisorSheet() {
    const { schedule, provider, providers } = A.state();
    const act = (run, message) => async () => { try { await run(); if (message) toast(message); } catch (error) { toast(error.message, { error: true }); } };
    const setting = (title, sub, control) => h('div.setting-row', {}, h('div', {}, h('b', {}, title), sub ? h('small', {}, sub) : null), control);
    const sheet = openSheet({
      title: ADVISOR_NAME,
      body: h('div.form', {},
        h('div.list', {}, Object.entries(A.PROVIDERS).map(([id, p]) => linkRow(h('span.ai-badge', { 'aria-hidden': 'true' }, p.name[0]), p.name,
          id === provider ? h('span.good-text', {}, `${answering(A.modelOf(id))} 답해요`) : providers.includes(id) ? '연동됨' : '연동하기', () => { sheet.close(); providerSheet(id); }))),
        h('div', {},
          setting('답하는 모델', A.modelOf(provider).name, h('button.btn.soft.small', { onClick: () => { sheet.close(); providerSheet(provider); } }, '바꾸기')),
          setting('매일 저녁 8시 브리핑', schedule.enabled ? (schedule.nextAt ? `다음 ${syncTime(schedule.nextAt)}` : null) : '꺼져 있어요', h('label.switch', {}, h('input', { type: 'checkbox', 'aria-label': '매일 저녁 8시 브리핑', checked: Boolean(schedule.enabled),
            onChange: (event) => act(() => A.setBriefing(event.target.checked))() }), h('span'))),
          schedule.enabled && !schedule.notifications ? setting('알림이 꺼져 있어요', '브리핑이 와도 알려드리지 못해요', h('button.btn.soft.small', { onClick: () => { sheet.close(); N.call('notifyPermission').catch(() => {}); } }, '알림 켜기')) : null,
          schedule.enabled && !schedule.exact ? setting('정확한 알람 허용', '8시에 맞춰 보내려면 필요해요', h('button.btn.soft.small', { onClick: () => { sheet.close(); B.requestExactAlarm(); } }, '허용하기')) : null,
          setting('지금 브리핑 받기', '한 번 요청할 때마다 요금이 들어요', h('button.btn.soft.small', { onClick: briefNow }, '받기')),
          setting('보내는 내용', '계좌번호와 메모는 넣지 않아요', h('button.btn.soft.small', { onClick: () => digestSheet(provider) }, '보기')),
          setting('대화 지우기', '이 휴대폰에만 저장돼 있어요', h('button.btn.soft.small', { onClick: async () => {
            if (await confirmSheet({ title: '대화를 모두 지울까요?', message: '브리핑은 남아 있어요. 지운 대화는 되돌릴 수 없어요.', confirmLabel: '지우기', danger: true })) { sheet.close(); act(A.clearChat, '대화를 지웠어요')(); }
          } }, '지우기')))),
    });
  }

  function csvSheet(brokerKey = 'toss') {
    const values = { broker: brokerKey, text: '' };
    const fileInput = h('input', { type: 'file', accept: '.csv,text/csv,text/plain', hidden: true, onChange: async (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      if (file.size > 1_000_000) { toast('CSV는 1MB 이하로 불러와 주세요.', { error: true }); return; }
      const area = sheet.body.querySelector('textarea');
      area.value = await file.text();
      area.dispatchEvent(new Event('input')); // 저장되는 값은 입력 이벤트로만 바뀌어요.
    } });
    const sheet = formSheet({
      title: '보유 종목 붙여넣기', subtitle: 'API 없이 증권 앱의 목록을 옮겨요',
      fields: [
        { key: 'broker', label: '증권사', type: 'segmented', options: [['toss', '토스증권'], ['kis', '한국투자증권']] },
        { key: 'text', label: '종목명, 수량, 매입금액, 평가금액', type: 'textarea', placeholder: '삼성전자, 10, 700000, 812000\nTIGER 미국S&P500, 40, 600000, 715000' },
        { type: 'custom', key: 'file', render: () => h('div', {}, fileInput, h('button.btn.soft.small', { onClick: () => fileInput.click() }, icon('upload', 16), 'CSV 파일 불러오기')) },
      ],
      note: '같은 증권사로 다시 붙여넣으면 이전 목록을 새 목록으로 바꿔요. API로 연결한 종목과는 따로 관리돼요.',
      values,
      submitLabel: '불러오기',
      onSave: (v) => {
        const snapshot = B.manualSnapshot(v.broker, v.text);
        applyBrokerSnapshot(snapshot, { manual: true });
        toast(`${snapshot.holdings.length}개 종목을 불러왔어요`);
      },
    });
  }

  /* ---------------------------------------------------------- 설정 */

  function openSettings() {
    const theme = themePref();
    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onChange: (event) => importBackup(event.target.files[0], event.target) });
    const themeButtons = [['auto', '자동'], ['light', '라이트'], ['dark', '다크']].map(([value, text]) => h('button', {
      'aria-pressed': String(theme === value),
      onClick: () => { prefs.set(PREF.theme, value); applyTheme(); for (const b of themeButtons) b.setAttribute('aria-pressed', String(b.dataset.value === value)); },
      dataset: { value },
    }, text));
    const settingRow = (title, sub, control) => h('div.setting-row', {}, h('div', {}, h('b', {}, title), sub ? h('small', {}, sub) : null), control);

    openSheet({
      title: '설정',
      body: [
        WEB ? null : h('div.list', {},
          linkRow(tint('link', 'brand'), '금융기관 연동', connectedIds(B.state()).map((id) => B.adapters[id].name).join(' · ') || '은행 · 증권사 · 거래소', () => { closeAllSheets(); connectionsSheet(); }),
          linkRow(Pal.get('calm', 40, { quiet: true }), ADVISOR_NAME, A.state().connected ? `${A.PROVIDERS[A.state().provider].name} 연동됨` : 'AI 자산 관리 도우미', () => { closeAllSheets(); if (A.state().connected) advisorSheet(); else go('advisor'); })),
        h('p.section-label', { style: { marginTop: '18px' } }, '화면'),
        h('div.segmented', { role: 'group', 'aria-label': '화면 테마' }, themeButtons),
        h('p.section-label', { style: { marginTop: '18px' } }, '데이터'),
        settingRow('백업 저장', WEB ? '내 기록을 파일 하나로 저장해요' : 'JSON 파일로 내려받아요. API 키는 들어가지 않아요.', h('button.btn.soft.small', { onClick: exportBackup }, icon('download', 16), '저장')),
        settingRow('백업 불러오기', '지금 기록이 백업 내용으로 바뀌어요', h('div', {}, fileInput, h('button.btn.soft.small', { onClick: () => fileInput.click() }, icon('upload', 16), '열기'))),
        ledger.subscriptions.some((s) => s.currency === 'USD') || ledger.settings.usdKrw
          ? settingRow('달러 환율', `${M.won(fxInfo().rate)} · 구독 원화 환산`, h('button.btn.soft.small', { onClick: fxForm }, '바꾸기')) : null,
        ledger.settings.demo
          ? settingRow('예시 데이터 지우기', '빈 가계부로 새로 시작해요', h('button.btn.danger.small', { onClick: clearDemo }, '지우기'))
          : isEmptyLedger() ? settingRow('예시 데이터로 둘러보기', '언제든 지우고 시작할 수 있어요', h('button.btn.soft.small', { onClick: loadDemo }, '불러오기')) : null,
        h('p.section-label', { style: { marginTop: '18px' } }, '도움말'),
        settingRow('사용법 다시 보기', '처음 보여드린 안내를 다시 열어요', h('button.btn.soft.small', { onClick: () => { closeAllSheets(); openGuide(); } }, icon('book', 16), '보기')),
        settingRow('엘릭서', `버전 ${APP_VERSION}`, h('span')),
      ],
    });
  }

  function closeAllSheets() {
    while (sheetStack.length) sheetStack[sheetStack.length - 1].close();
  }

  async function exportBackup() {
    flushNative();
    const data = JSON.stringify(M.serializeLedger(ledger), null, 2);
    if (N.available) {
      try {
        const saved = await N.call('exportBackup', { data });
        toast(saved ? '백업 파일을 저장했어요' : '백업 저장을 취소했어요');
      } catch (error) { toast(error.message, { error: true }); }
      return;
    }
    const name = `엘릭서-백업-${M.today()}.json`;
    // 휴대폰의 홈 화면 앱에서는 내려받기가 막힐 수 있어서 공유 창(파일에 저장)을 먼저 써요.
    const file = WEB && globalThis.matchMedia?.('(pointer: coarse)').matches ? new File([data], name, { type: 'application/json' }) : null;
    if (file && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); toast('백업 파일을 내보냈어요'); return; }
      catch (error) { if (error.name === 'AbortError') { toast('백업 저장을 취소했어요'); return; } }
    }
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = h('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('백업 파일을 저장했어요');
  }

  async function importBackup(file, input) {
    if (input) input.value = '';
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error('백업은 5MB 이하여야 해요.');
      const parsed = JSON.parse(await file.text());
      M.validateBackup(parsed);
      const ok = await confirmSheet({ title: '백업 불러오기', message: '지금 기록이 백업 파일 내용으로 모두 바뀌어요. 계속할까요?', confirmLabel: '불러오기', danger: true });
      if (!ok) return;
      ledger = M.normalizeLedger(parsed);
      M.ensureMonth(ledger, M.currentMonth());
      ui.month = M.currentMonth();
      closeAllSheets();
      commit('백업을 불러왔어요');
    } catch (error) {
      toast(error instanceof SyntaxError ? '백업 파일을 읽지 못했어요.' : error.message, { error: true });
    }
  }

  /* ==========================================================================
     연동한 금융기관 → 가계부 반영
     ========================================================================== */

  function applyBrokerSnapshot(snapshot, options = {}) {
    if (!snapshot) return false;
    const targetMonth = options.manual ? M.currentMonth() : globalThis.LedgerSync.monthOf(snapshot.syncedAt);
    if (!M.isMonth(targetMonth) || targetMonth > M.currentMonth()) return false;
    const target = M.ensureMonth(ledger, targetMonth);
    if (!globalThis.LedgerSync.reconcile(target, snapshot, M.makeId)) return false;
    save();
    requestRender();
    return true;
  }

  let brokerSignature = '';
  function brokerChanged() {
    const s = B.state();
    const signature = JSON.stringify([s.available, s.online, s.busy, s.configs, s.statuses, s.schedule,
      s.working, Object.values(s.snapshots || {}).map((x) => x?.syncedAt)]);
    if (signature === brokerSignature) return;
    brokerSignature = signature;
    requestRender();
  }

  /* ==========================================================================
     사용법 안내 (처음 한 번)
     ========================================================================== */

  const GUIDE = [
    { mood: 'happy', act: 'wave', title: '안녕하세요,\n방울이예요', body: [h('p', {}, '흩어진 내 돈을 한 화면에 모아 드릴게요. 기록은 이 기기에만 저장돼요.')] },
    { mood: 'calm', act: 'eat', title: '지출은\n한 줄이면 끝', body: [h('p.guide-sample', {}, '점심 김밥 9000'), h('p', {}, '날짜와 분류는 알아서 붙여요. 한 달에 쓸 돈을 정하면 오늘 쓸 수 있는 돈도 알려드려요.')] },
    WEB ? { mood: 'happy', act: 'hop', title: '통장, 저축, 투자도\n한눈에', body: [h('p', {}, '금액만 적어 두면 총 자산과 흐름을 그려 드려요. 대충 적고 나중에 고쳐도 괜찮아요.')] } : null,
    WEB ? null : { mood: 'happy', act: 'hop', title: '은행과 증권사를\n연동해 보세요', body: [h('p', {}, '국민은행 · 토스증권 · 한국투자증권 · 빗썸의 잔액을 하루에 한 번 자동으로 불러와요. 조회만 하고 이체나 주문은 못 해요.')] },
    WEB ? null : { mood: 'think', act: 'hum', title: '다음에 할 일은\n화수분에게', body: [h('p', {}, 'AI가 내 자산을 보고 답하고, 매일 저녁 8시에 브리핑해요. Claude · Gemini · OpenAI 중 하나의 API 키를 넣으면 켜져요.')] },
    { mood: 'calm', act: 'nod', title: '가끔\n백업해 주세요', body: [h('p', {}, `${WEB ? '홈 화면에서 지우거나 브라우저 데이터를 지우면' : '앱을 지우면'} 기록도 사라져요. 설정 → 백업 저장으로 파일을 남겨 두세요.`)] },
  ].filter(Boolean);

  const guide = { node: null };

  function openGuide() {
    if (guide.node) return;
    const previousFocus = document.activeElement;
    let index = 0;
    const progress = h('span.guide-progress');
    const body = h('div.guide-body');
    const dots = h('div.guide-dots', { 'aria-hidden': 'true' }, GUIDE.map(() => h('i')));
    const prev = h('button.btn.soft', { onClick: () => show(index - 1) }, '이전');
    const next = h('button.btn.primary', { onClick: () => (index === GUIDE.length - 1 ? close() : show(index + 1)) }, '다음');
    const skip = h('button.guide-skip', { onClick: () => close() }, '건너뛰기');
    const sheet = h('div.guide-sheet', { tabindex: '-1' },
      h('div.guide-top', {}, progress, skip), body, dots, h('div.guide-actions', {}, prev, next));
    const overlay = h('div.guide-overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'guide-title' }, sheet);

    function show(i) {
      index = Math.max(0, Math.min(GUIDE.length - 1, i));
      const step = GUIDE[index];
      body.replaceChildren(h('section.guide-step', {},
        Pal.get(step.mood, 140, { slot: 'guide' }),
        h('h2', { id: 'guide-title' }, step.title),
        step.body));
      [...dots.children].forEach((dot, n) => dot.classList.toggle('on', n === index));
      progress.textContent = `${index + 1} / ${GUIDE.length}`;
      prev.hidden = index === 0;
      skip.hidden = index === GUIDE.length - 1;
      next.textContent = index === GUIDE.length - 1 ? '시작하기' : '다음';
      body.scrollTop = 0;
      if (guide.node) Pal.act('guide', step.act);
    }

    function close() {
      overlay.remove();
      guide.node = null;
      document.body.style.overflow = sheetStack.length ? 'hidden' : '';
      prefs.set(PREF.guide, 'yes');
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
    }
    guide.close = close;

    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'ArrowRight') show(index + 1);
      if (event.key === 'ArrowLeft') show(index - 1);
      trapTab(event, sheet);
    });
    let touchX = null;
    let touchY = null;
    body.addEventListener('touchstart', (event) => { touchX = event.changedTouches[0].clientX; touchY = event.changedTouches[0].clientY; }, { passive: true });
    body.addEventListener('touchend', (event) => {
      if (touchX == null) return;
      const dx = event.changedTouches[0].clientX - touchX;
      const dy = event.changedTouches[0].clientY - touchY;
      touchX = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
    }, { passive: true });

    show(0);
    document.body.append(overlay);
    document.body.style.overflow = 'hidden';
    guide.node = overlay;
    setTimeout(() => Pal.act('guide', GUIDE[index].act), 450);
    // '다음' 버튼이 아니라 시트에 포커스를 줘서, 외부 Enter 입력으로 단계가 넘어가지 않게 해요.
    sheet.focus({ preventScroll: true });
  }

  /* ==========================================================================
     예시 데이터
     ========================================================================== */

  function demoLedger() {
    const now = M.currentMonth();
    const today = M.today();
    const data = { months: {}, rules: {}, settings: { demo: true }, activeMonth: now };
    const budgets = { 식비: 450000, 카페: 70000, 교통: 110000, 쇼핑: 200000, 생활: 90000, 의료: 40000, 문화: 60000, 기타: 50000 };
    const sample = [[2, '장보기 이마트', 68000, '식비'], [3, '스타벅스 라떼', 5900, '카페'], [5, '지하철 충전', 50000, '교통'], [7, '점심 김밥', 8500, '식비'],
      [9, '다이소 생활용품', 12000, '생활'], [11, '저녁 치킨 배달', 23000, '식비'], [13, '무신사 니트', 59000, '쇼핑'], [15, '영화 CGV', 14000, '문화'],
      [17, '점심 국밥', 10000, '식비'], [19, '카페 디저트', 8800, '카페'], [21, '약국', 7500, '의료'], [23, '택시', 13800, '교통'],
      [25, '장보기 마트', 54000, '식비'], [27, '친구 생일 선물', 30000, '기타']];
    const growth = [0.93, 0.97, 0.95, 1.0, 1.04, 1.07];

    for (let back = 5; back >= 0; back -= 1) {
      const month = M.addMonths(now, -back);
      const step = 5 - back;
      const m = M.emptyMonth(month);
      m.living.forEach((c) => { c.budget = budgets[c.name] || 0; });
      const cat = (name) => m.living.find((c) => c.name === name).id;
      m.incomes = [{ id: M.makeId(), name: '월급', amount: 3650000 }];
      if (back % 2 === 0) m.incomes.push({ id: M.makeId(), name: '부업 · 디자인 외주', amount: 300000 });
      m.fixed = [{ id: M.makeId(), name: '월세', amount: 600000 }, { id: M.makeId(), name: '통신비', amount: 59000 }, { id: M.makeId(), name: '실손보험', amount: 38000 }];
      m.plan = { mode: 'percent', percent: 50, amount: 0 };
      const lastDay = month === now ? Number(today.slice(8)) : M.daysInMonth(month);
      m.transactions = sample.filter(([day]) => day <= lastDay).map(([day, desc, amount, name], i) => ({
        id: M.makeId(), date: M.dateInMonth(month, day), desc, categoryId: cat(name),
        amount: Math.round((amount * (1 + (((i + back) % 3) - 1) * 0.12)) / 100) * 100,
      }));
      m.assets = [
        { id: 'demo-bank1', name: 'KB국민 월급통장', kind: 'bank', institution: 'kb', amount: 2400000 + step * 180000, memo: '월급 · 생활비', updatedAt: today },
        { id: 'demo-bank2', name: '케이뱅크 파킹통장', kind: 'bank', amount: 8000000 + step * 400000, memo: '비상금 · 연 2.5%' },
        { id: 'demo-cash', name: '지갑 현금', kind: 'cash', amount: 180000, memo: '' },
        { id: 'demo-deposit', name: '토스증권 예수금', kind: 'deposit', brokerId: 'toss', amount: 420000 + step * 30000, memo: '' },
      ];
      m.savings = [
        { id: 'demo-save1', name: '청년도약계좌', place: 'IBK기업은행', amount: 9800000 + step * 700000, monthlyContribution: 700000, note: '' },
        { id: 'demo-save2', name: '주택청약', place: '우리은행', amount: 4200000 + step * 100000, monthlyContribution: 100000, note: '' },
      ];
      m.debts = [
        { id: 'demo-debt1', name: '학자금 대출', lender: '한국장학재단', amount: 6400000 - step * 150000, payment: 150000, includeInNetWorth: true },
        { id: 'demo-debt2', name: '이번 달 카드값', lender: '현대카드', amount: 820000, payment: 0, includeInNetWorth: false },
      ];
      const g = growth[step];
      m.investments = [
        { id: 'demo-inv1', type: 'ETF', place: 'TIGER 미국S&P500', principal: 9200000 + step * 300000, monthlyContribution: 300000, targetReturn: 8, source: 'manual' },
        { id: 'demo-inv2', type: '주식', place: '삼성전자', principal: 4200000, monthlyContribution: 0, targetReturn: 5, source: 'manual' },
        { id: 'demo-inv3', type: '연금', place: 'IRP · TDF2050', principal: 5000000 + step * 200000, monthlyContribution: 200000, targetReturn: 5, source: 'manual' },
        { id: 'demo-inv4', type: '주식', place: 'NVIDIA', principal: 1500000, monthlyContribution: 0, targetReturn: 10, source: 'manual' },
        { id: 'demo-inv5', type: '코인', place: '비트코인', principal: 1200000, monthlyContribution: 0, targetReturn: 0, source: 'manual' },
      ].map((x, i) => ({ ...x, note: '', quantity: 0, amount: Math.round(x.principal * [1.07 * g, 0.86 * g, 1.03 * g, 1.32 * g, 1.18 * g][i] / 1000) * 1000 }));
      data.months[month] = m;
    }

    const start = M.addMonths(now, -8);
    const sub = (service, extra) => {
      const svc = C.get(service);
      return { id: `demo-${service}`, service, name: svc.name, price: svc.price, currency: svc.currency || 'KRW', cycle: svc.cycle || 'monthly', startMonth: start, memo: svc.memo || '', ...extra };
    };
    data.subscriptions = [
      sub('youtube', { billingDay: 3 }), sub('netflix', { billingDay: 17, memo: '스탠다드' }), sub('chatgpt', { billingDay: 9 }),
      sub('claude', { billingDay: 24 }), sub('notion', { billingDay: 12 }), sub('googleone', { billingDay: 1 }),
      sub('naverplus', { billingDay: 28 }), sub('x', { billingDay: 15 }), sub('coupangwow', { billingDay: 5 }),
      sub('nintendo', { billingMonth: 3, billingDay: 10 }), sub('watcha', { billingDay: 20, endMonth: M.addMonths(now, -2) }),
    ];
    return M.normalizeLedger(data);
  }

  async function loadDemo() {
    if (!isEmptyLedger()) {
      const ok = await confirmSheet({ title: '예시 데이터 불러오기', message: '지금 기록이 예시 데이터로 바뀌어요. 먼저 백업해 두세요.', confirmLabel: '바꾸기', danger: true });
      if (!ok) return;
    }
    closeAllSheets();
    ledger = demoLedger();
    ui.month = M.currentMonth();
    commit('예시 데이터를 불러왔어요. 설정에서 언제든 지울 수 있어요.');
    go('home');
  }

  async function clearDemo() {
    const ok = await confirmSheet({ title: '예시 데이터 지우기', message: '예시 기록을 모두 지우고 빈 가계부로 시작해요.', confirmLabel: '지우고 시작하기', danger: true });
    if (!ok) return;
    closeAllSheets();
    ledger = M.normalizeLedger({});
    M.ensureMonth(ledger, M.currentMonth());
    ui.month = M.currentMonth();
    commit('빈 가계부로 시작해요');
    go('home');
  }

  /* ==========================================================================
     테마
     ========================================================================== */

  let systemNight = N.available
    ? Boolean(N.boot?.night)
    : Boolean(globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches);

  function themePref() {
    const saved = prefs.get(PREF.theme);
    if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
    let legacy = null;
    try { legacy = localStorage.getItem('monthly-budget-app:theme'); } catch { /* 없음 */ }
    return legacy === 'light' || legacy === 'dark' ? legacy : 'auto';
  }

  function applyTheme() {
    const pref = themePref();
    const dark = pref === 'dark' || (pref === 'auto' && systemNight);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name="theme-color"]')?.setAttribute('content', dark ? '#08110e' : '#eff6f4');
    if (N.available) N.call('systemBars', { dark }).catch(() => {});
  }

  globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', (event) => {
    if (N.available) return;
    systemNight = event.matches;
    applyTheme();
  });
  addEventListener('native-night', (event) => { systemNight = Boolean(event.detail); applyTheme(); });

  /* ==========================================================================
     그리기
     ========================================================================== */

  const VIEWS = { home: renderHome, ledger: renderLedger, assets: renderAssets, invest: renderInvest, subs: renderSubs, ...(WEB ? {} : { advisor: renderAdvisor }) };

  let renderQueued = false;
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    queueMicrotask(() => { renderQueued = false; render(); });
  }

  function render() {
    const view = $('#view');
    // 다시 그려도 입력 중이던 글자와 포커스를 잃지 않게 해요.
    const kept = new Map([...view.querySelectorAll('[data-keep]')].map((node) => [node.id, node.value]));
    const active = view.contains(document.activeElement) ? document.activeElement : null;
    const activeId = active?.id;
    const caret = active?.matches('input[type=text], input[type=search], textarea') ? [active.selectionStart, active.selectionEnd] : null;

    const ctx = context();
    renderNav();
    renderTopbar(ctx);
    view.dataset.view = ui.view;
    view.replaceChildren(...[VIEWS[ui.view](ctx)].flat(Infinity).filter(Boolean));

    for (const [id, value] of kept) {
      const node = document.getElementById(id);
      if (node && value && !node.value) { node.value = value; node.dispatchEvent(new Event('input')); } // 미리보기와 칸 높이도 되살려요.
    }
    const focusId = ui.refocus || activeId;
    ui.refocus = null;
    const focused = focusId ? document.getElementById(focusId) : null;
    focused?.focus({ preventScroll: true });
    if (focused && caret && focusId === activeId) focused.setSelectionRange(...caret);
    document.documentElement.dataset.ready = 'true';
  }

  /* ==========================================================================
     시작
     ========================================================================== */

  window.LedgerBack = () => {
    if (guide.node) { guide.close(); return true; }
    if (sheetStack.length) { sheetStack[sheetStack.length - 1].dismiss(); return true; }
    if (ui.view === 'subs' || ui.view === 'invest') { go(ui.view === 'subs' ? 'ledger' : 'assets'); return true; }
    if (ui.view !== 'home') { go('home'); return true; }
    return false;
  };

  function onResume() {
    if (!ledger.months[M.currentMonth()]) { M.ensureMonth(ledger, M.currentMonth()); save(); }
    requestRender();
  }
  addEventListener('native-resume', onResume);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { flushNative(); A.flush(); } else onResume(); });
  addEventListener('pagehide', flushNative);

  globalThis.LedgerApp = {
    applyBrokerSnapshot,
    validateBackup: M.validateBackup,
    get ledger() { return ledger; },
    go,
    openGuide,
    loadDemo,
  };

  applyTheme();
  save();
  render();
  B.init({ onApply: applyBrokerSnapshot, onChange: brokerChanged });
  A.init({ digest, onChange: requestRender, onProgress: advisorProgress });
  addEventListener('native-open', (event) => { closeAllSheets(); A.refresh(); go(event.detail); });
  if (N.boot?.open) go(N.boot.open);
  setTimeout(() => { if (!guide.node) Pal.act('home', 'wave'); }, 700);
  if (prefs.get(PREF.guide) !== 'yes') openGuide();
})();
