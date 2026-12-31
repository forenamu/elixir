/* 엘릭서 웹판 — 홈 화면 설치 안내, 오프라인, 움직임. 가계부 기능은 공통 app.js가 맡아요. */
(function () {
  'use strict';
  globalThis.LedgerEdition = 'web';
  const root = document.documentElement;
  root.classList.add('is-web');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (!/Android/.test(ua) && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const kakao = /KAKAOTALK/i.test(ua);
  const inApp = kakao || /Instagram|FBAN|FBAV|Line\/|NAVER\(inapp|DaumApps/i.test(ua);
  const phone = ios || /Android/.test(ua);

  /* ---------------------------------------------------------------- 오프라인 */
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  // 저장 공간이 모자랄 때 브라우저가 기록을 먼저 지우지 않게 부탁해요.
  if (standalone || !phone) navigator.storage?.persist?.().catch(() => {});

  /* ---------------------------------------------------------------- 움직임 */
  const aura = document.createElement('div');
  aura.className = 'aura';
  aura.setAttribute('aria-hidden', 'true');
  aura.append(...Array.from({ length: 4 }, () => document.createElement('i')));
  document.body.prepend(aura);

  const view = document.querySelector('#view');
  let lastView = null;
  let lastTotal = null;
  let enterTimer = 0;
  let counting = 0;

  /** '1억 2,345만원'처럼 단위가 섞여 있어도 숫자만 0에서 올려요. */
  function countUp(node, text) {
    cancelAnimationFrame(counting);
    if (calm.matches || !/[1-9]/.test(text)) return;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 900);
      const eased = 1 - (1 - t) ** 4;
      node.textContent = t === 1 ? text : text.replace(/[\d,]+/g, (n) => Math.round(Number(n.replace(/,/g, '')) * eased).toLocaleString('ko-KR'));
      if (t < 1 && node.isConnected) counting = requestAnimationFrame(step);
    };
    step(start);
  }

  new MutationObserver(() => {
    // 화면을 다시 그려도 물결이 처음으로 튀지 않게 이어 가요.
    root.style.setProperty('--phase', `-${Math.round(performance.now())}ms`);
    const bar = view.querySelector('.today .progress > i');
    if (bar) bar.closest('.today').style.setProperty('--left', String(Math.max(0, 1 - parseFloat(bar.style.width || '0') / 100)));
    if (view.dataset.view !== lastView) {
      lastView = view.dataset.view;
      view.classList.remove('enter');
      void view.offsetWidth;
      view.classList.add('enter');
      clearTimeout(enterTimer);
      enterTimer = setTimeout(() => view.classList.remove('enter'), 1200);
    }
    const total = view.querySelector('#total-assets');
    if (total && total.textContent !== lastTotal) { lastTotal = total.textContent; countUp(total, lastTotal); }
  }).observe(view, { childList: true });

  /* ---------------------------------------------------------------- 홈 화면에 추가
     iPhone은 Safari와 홈 화면 앱의 저장 공간이 서로 달라요. 기록을 시작하기 전에 먼저 안내해요. */
  const el = (tag, className, ...children) => { const n = document.createElement(tag); if (className) n.className = className; n.append(...children); return n; };
  const NS = 'http://www.w3.org/2000/svg';
  function glyph(d) {
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); svg.append(path);
    return svg;
  }
  const SHARE = 'M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2';
  const PLUS = 'M4 4h16v16H4zM12 8v8M8 12h8';
  const CHECK = 'M5 12.5 10 17.5 19 7';
  const item = (title, sub, d) => el('li', '', el('span', '', title, sub ? el('small', '', sub) : ''), glyph(d));

  let installEvent = null;
  let gate = null;
  addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); installEvent = event; if (gate) { closeGate(); openGate(); } });
  addEventListener('appinstalled', () => { installEvent = null; });

  function closeGate() {
    gate?.remove();
    gate = null;
    document.querySelector('#app').inert = false;
    document.querySelector('.guide-sheet')?.focus({ preventScroll: true });
  }

  function openGate() {
    const icon = el('img'); icon.src = './icon.svg'; icon.alt = '';
    const title = el('h2', ''); title.id = 'gate-title';
    const box = el('div', 'gate-box', icon, title);
    const later = el('button', 'btn ghost', '설치하지 않고 둘러보기'); later.type = 'button'; later.onclick = closeGate;
    if (inApp) {
      title.textContent = ios ? 'Safari에서 열어 주세요' : '브라우저에서 열어 주세요';
      box.append(el('p', '', `지금은 다른 앱 안에서 열려 있어요. ${ios ? 'Safari' : 'Chrome'}로 열어야 홈 화면에 넣을 수 있어요.`));
      if (kakao) {
        const open = el('a', 'btn primary', ios ? 'Safari로 열기' : '브라우저로 열기');
        open.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.origin + location.pathname)}`;
        box.append(el('p', 'gate-note', ''), open);
      }
      box.append(el('p', 'gate-note', `${kakao ? '버튼이 안 되면 ' : ''}화면 구석의 공유나 ⋯ 버튼에서 ‘${ios ? 'Safari로 열기' : '다른 브라우저로 열기'}’를 눌러 주세요.`), later);
    } else if (ios) {
      title.textContent = '홈 화면에 넣고 시작해요';
      box.append(el('p', '', '앱처럼 바로 열리고, 인터넷이 없어도 쓸 수 있어요.'),
        el('ol', '', item('공유 버튼을 눌러요', '안 보이면 ⋯ 버튼을 먼저 눌러요', SHARE), item('‘홈 화면에 추가’를 골라요', '목록을 아래로 내리면 있어요', PLUS), item('오른쪽 위 ‘추가’를 눌러요', '이제 홈 화면의 엘릭서로 열어요', CHECK)),
        el('p', 'gate-note', '여기서 적은 기록은 홈 화면 앱으로 옮겨지지 않아요. 꼭 홈 화면에서 시작해 주세요.'), later);
    } else {
      title.textContent = '홈 화면에 넣고 시작해요';
      box.append(el('p', '', '앱처럼 바로 열리고, 인터넷이 없어도 쓸 수 있어요.'));
      if (installEvent) {
        const add = el('button', 'btn primary', '홈 화면에 추가'); add.type = 'button';
        add.onclick = async () => { const e = installEvent; installEvent = null; await e.prompt(); await e.userChoice; closeGate(); };
        box.append(el('p', 'gate-note', ''), add);
      } else box.append(el('ol', '', item('브라우저의 ⋮ 메뉴를 눌러요', '', 'M12 5v.01M12 12v.01M12 19v.01'), item('‘홈 화면에 추가’를 골라요', '', PLUS)));
      box.append(later);
    }
    gate = el('div', 'gate', box);
    gate.setAttribute('role', 'dialog'); gate.setAttribute('aria-modal', 'true'); gate.setAttribute('aria-labelledby', 'gate-title'); gate.tabIndex = -1;
    document.body.append(gate);
    document.querySelector('#app').inert = true;
    gate.focus({ preventScroll: true });
  }
  if (phone && !standalone) openGate();
})();
