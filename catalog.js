/* ==========================================================================
   구독 서비스 카탈로그와 아이콘
   --------------------------------------------------------------------------
   앱은 외부 이미지를 불러오지 않아요(CSP). 그래서 각 서비스는 브랜드 색과
   단순화한 기호로 직접 그린 SVG 아이콘을 써요. 요금은 추가할 때 채워지는
   참고값이고, 실제 결제 금액으로 바꿔 쓰면 돼요.
   ========================================================================== */

(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const W = '#ffffff';

  const T = (text, fill, size = 26, extra = {}) => ['text', {
    x: 24, y: 24, fill, 'font-size': size, 'font-weight': 800, 'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-family': 'system-ui, -apple-system, "Noto Sans KR", sans-serif', 'letter-spacing': size > 20 ? -1 : -0.5, ...extra,
  }, text];
  const P = (d, fill = W, extra = {}) => ['path', { d, fill, ...extra }];
  const S = (d, stroke = W, width = 2.4, extra = {}) => ['path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra }];

  const rays = (count, inner, outer, stroke, width) => Array.from({ length: count }, (_, i) => {
    const a = (Math.PI * 2 * i) / count - Math.PI / 2;
    const len = i % 2 ? outer - 2.5 : outer;
    return ['line', {
      x1: 24 + Math.cos(a) * inner, y1: 24 + Math.sin(a) * inner, x2: 24 + Math.cos(a) * len, y2: 24 + Math.sin(a) * len,
      stroke, 'stroke-width': width, 'stroke-linecap': 'round',
    }];
  });

  /** id, 이름, 분류, 기본 요금, 통화, 주기, 배경색, 기호 */
  const SERVICES = [
    // 영상
    { id: 'youtube', name: 'YouTube Premium', cat: 'video', price: 14900, bg: '#ffffff',
      glyph: [['rect', { x: 8, y: 13, width: 32, height: 22, rx: 7, fill: '#FF0000' }], P('M21 18.5v11l9.5-5.5z')] },
    { id: 'netflix', name: 'Netflix', cat: 'video', price: 13500, bg: '#000000', glyph: [T('N', '#E50914', 32)] },
    { id: 'tving', name: '티빙', cat: 'video', price: 9500, bg: '#000000', glyph: [T('T', '#FF153C', 30)] },
    { id: 'coupangplay', name: '쿠팡플레이', cat: 'video', price: 7890, bg: '#0E1B2C', glyph: [P('M18 14.5v19l16-9.5z', '#22B8F0')], memo: '와우 멤버십 포함' },
    { id: 'disney', name: 'Disney+', cat: 'video', price: 9900, bg: '#0B1A4A', glyph: [T('D+', W, 19, { 'font-style': 'italic' })] },
    { id: 'wavve', name: '웨이브', cat: 'video', price: 7900, bg: '#1351F9', glyph: [S('M12 19l5 11 4-8 3 8 4-8 3 8 5-11', W, 3)] },
    { id: 'watcha', name: '왓챠', cat: 'video', price: 7900, bg: '#FF0558', glyph: [T('W', W, 26)] },
    { id: 'appletv', name: 'Apple TV+', cat: 'video', price: 6500, bg: '#000000', glyph: [T('tv', W, 22)] },
    { id: 'laftel', name: '라프텔', cat: 'video', price: 9900, bg: '#816BFF', glyph: [T('L', W, 28)] },

    // 음악
    { id: 'ytmusic', name: 'YouTube Music', cat: 'music', price: 11990, bg: '#FF0000',
      glyph: [['circle', { cx: 24, cy: 24, r: 11.5, fill: 'none', stroke: W, 'stroke-width': 2.6 }], P('M21.5 19.5v9l7.5-4.5z')] },
    { id: 'spotify', name: 'Spotify', cat: 'music', price: 11990, bg: '#1DB954',
      glyph: [S('M13.5 19.5c7.5-2.3 15-1.7 21 1.6', '#000', 3.2), S('M15 25c6-1.7 12-1.1 17.2 1.6', '#000', 2.7), S('M16.5 30.3c4.6-1.2 9.2-.8 13.2 1', '#000', 2.2)] },
    { id: 'melon', name: '멜론', cat: 'music', price: 10900, bg: '#00CD3C',
      glyph: [['circle', { cx: 24, cy: 25, r: 10, fill: 'none', stroke: W, 'stroke-width': 3 }], S('M24 15c0-3 2-4.5 4-4.5', W, 2.6)] },
    { id: 'applemusic', name: 'Apple Music', cat: 'music', price: 11000, bg: '#FA2D48',
      glyph: [P('M31 12v16.2a4.3 4.3 0 1 1-2.6-4V17.4l-9 2.1v10.9a4.3 4.3 0 1 1-2.6-4V15.3z')] },

    // AI
    { id: 'chatgpt', name: 'ChatGPT Plus', cat: 'ai', price: 20, currency: 'USD', bg: '#000000',
      glyph: Array.from({ length: 6 }, (_, i) => ['ellipse', { cx: 24, cy: 18.5, rx: 4.6, ry: 7.6, fill: 'none', stroke: W, 'stroke-width': 2.1, transform: `rotate(${i * 60} 24 24)` }]) },
    { id: 'claude', name: 'Claude Pro', cat: 'ai', price: 20, currency: 'USD', bg: '#D97757', glyph: rays(12, 3.5, 14.5, W, 3) },
    { id: 'gemini', name: 'Google AI Pro (Gemini)', cat: 'ai', price: 29000, bg: '#ffffff',
      glyph: [P('M24 8c1.2 8.6 7.4 14.8 16 16-8.6 1.2-14.8 7.4-16 16-1.2-8.6-7.4-14.8-16-16 8.6-1.2 14.8-7.4 16-16z', '#4C8DF6')] },
    { id: 'perplexity', name: 'Perplexity Pro', cat: 'ai', price: 20, currency: 'USD', bg: '#1F3B3F', glyph: rays(8, 2.5, 13.5, '#20C5C6', 2.6) },
    { id: 'copilot', name: 'GitHub Copilot', cat: 'ai', price: 10, currency: 'USD', bg: '#000000',
      glyph: [['rect', { x: 11, y: 15, width: 26, height: 19, rx: 8, fill: 'none', stroke: W, 'stroke-width': 2.6 }],
        ['rect', { x: 17, y: 21, width: 3.2, height: 6, rx: 1.6, fill: W }], ['rect', { x: 27.8, y: 21, width: 3.2, height: 6, rx: 1.6, fill: W }]] },
    { id: 'cursor', name: 'Cursor Pro', cat: 'ai', price: 20, currency: 'USD', bg: '#14120B',
      glyph: [S('M24 11l11.5 6.5v13L24 37l-11.5-6.5v-13z', W, 2.1), S('M12.5 17.5 24 24l11.5-6.5M24 24v13', W, 2.1)] },
    { id: 'midjourney', name: 'Midjourney', cat: 'ai', price: 10, currency: 'USD', bg: '#0D0D0D',
      glyph: [P('M25 11c5 6 7 13 6 20H25z'), P('M23 15c-3 5-5 10-5.5 16H23z'), P('M13 33h22c-1.5 2.4-4 3.5-7 3.5h-8c-3 0-5.5-1.1-7-3.5z')] },

    // 생산성 · 클라우드
    { id: 'notion', name: 'Notion Plus', cat: 'work', price: 12, currency: 'USD', bg: '#ffffff',
      glyph: [['rect', { x: 12, y: 11, width: 24, height: 26, rx: 3.5, fill: W, stroke: '#111', 'stroke-width': 2.6 }],
        T('N', '#111', 19, { 'font-family': 'Georgia, "Times New Roman", serif', 'font-weight': 700, y: 24.5 })] },
    { id: 'googleone', name: 'Google One', cat: 'work', price: 2400, bg: '#ffffff', memo: '100GB',
      glyph: [S('M24 11a13 13 0 0 1 13 13', '#4285F4', 3.6), S('M37 24a13 13 0 0 1-13 13', '#34A853', 3.6),
        S('M24 37a13 13 0 0 1-13-13', '#FBBC04', 3.6), S('M11 24a13 13 0 0 1 13-13', '#EA4335', 3.6), T('1', '#5F6368', 15)] },
    { id: 'icloud', name: 'iCloud+', cat: 'work', price: 1100, bg: '#3E8EF7', memo: '50GB',
      glyph: [P('M16.5 32.5h16.5a6 6 0 0 0 .6-12 8.6 8.6 0 0 0-16.4-1.6 6.9 6.9 0 0 0-.7 13.6z')] },
    { id: 'microsoft365', name: 'Microsoft 365', cat: 'work', price: 8900, bg: '#ffffff',
      glyph: [['rect', { x: 12, y: 12, width: 11, height: 11, fill: '#F25022' }], ['rect', { x: 25, y: 12, width: 11, height: 11, fill: '#7FBA00' }],
        ['rect', { x: 12, y: 25, width: 11, height: 11, fill: '#00A4EF' }], ['rect', { x: 25, y: 25, width: 11, height: 11, fill: '#FFB900' }]] },
    { id: 'adobe', name: 'Adobe Creative Cloud', cat: 'work', price: 24000, bg: '#E8261C', memo: '단일 앱 기준',
      glyph: [P('M20.5 12H12v24zM27.5 12H36v24zM24 20.5l5.6 15.5h-4l-1.7-4.6h-4.4z')] },
    { id: 'canva', name: 'Canva Pro', cat: 'work', price: 14000, bg: '#00C4CC', glyph: [T('C', W, 28, { 'font-style': 'italic' })] },
    { id: 'figma', name: 'Figma', cat: 'work', price: 15, currency: 'USD', bg: '#1E1E1E',
      glyph: [P('M19 10h5v9h-5a4.5 4.5 0 0 1 0-9z', '#F24E1E'), P('M24 10h5a4.5 4.5 0 0 1 0 9h-5z', '#FF7262'),
        P('M19 19h5v9h-5a4.5 4.5 0 0 1 0-9z', '#A259FF'), ['circle', { cx: 28.5, cy: 23.5, r: 4.5, fill: '#1ABCFE' }],
        P('M19 28h5v4.5a4.5 4.5 0 1 1-5-4.5z', '#0ACF83')] },
    { id: 'dropbox', name: 'Dropbox Plus', cat: 'work', price: 11.99, currency: 'USD', bg: '#0061FF',
      glyph: [P('M17 13l7 4.5-7 4.5-7-4.5zM31 13l7 4.5-7 4.5-7-4.5zM17 22l7 4.5-7 4.5-7-4.5zM31 22l7 4.5-7 4.5-7-4.5zM24 28.5l7 4.5-7 4.5-7-4.5z')] },

    // 쇼핑 · 생활
    { id: 'naverplus', name: '네이버플러스 멤버십', cat: 'life', price: 4900, bg: '#03C75A', glyph: [P('M14 13h7.4l6 9.3V13H34v22h-7.4l-6-9.3V35H14z')] },
    { id: 'coupangwow', name: '쿠팡 와우', cat: 'life', price: 7890, bg: '#ffffff',
      glyph: [T('c', '#E23E2B', 30, { 'font-family': 'Georgia, serif', 'font-weight': 700 }), ['circle', { cx: 33, cy: 15, r: 3, fill: '#2C7CF6' }]] },
    { id: 'baemin', name: '배민클럽', cat: 'life', price: 3990, bg: '#2AC1BC', glyph: [T('배민', W, 15)] },
    { id: 'kurly', name: '컬리멤버스', cat: 'life', price: 1900, bg: '#5F0080', glyph: [T('K', W, 26)] },
    { id: 'tossprime', name: '토스 프라임', cat: 'life', price: 4900, bg: '#0064FF', glyph: [T('toss', W, 13)] },
    { id: 'emoticon', name: '이모티콘 플러스', cat: 'life', price: 4900, bg: '#FEE500',
      glyph: [P('M24 13c-7.2 0-13 4.6-13 10.2 0 3.6 2.4 6.8 6 8.6l-1.3 4.7c-.1.4.3.7.7.5l5.5-3.7c.7.1 1.4.1 2.1.1 7.2 0 13-4.6 13-10.2S31.2 13 24 13z', '#3C1E1E')] },

    // 독서 · 교육
    { id: 'millie', name: '밀리의 서재', cat: 'reading', price: 9900, bg: '#FFD43B', glyph: [T('밀리', '#222', 15)] },
    { id: 'ridi', name: '리디셀렉트', cat: 'reading', price: 4900, bg: '#1E9EFF', glyph: [T('R', W, 28)] },
    { id: 'duolingo', name: 'Duolingo Super', cat: 'reading', price: 12500, bg: '#58CC02',
      glyph: [['circle', { cx: 19, cy: 22, r: 5, fill: W }], ['circle', { cx: 29, cy: 22, r: 5, fill: W }],
        ['circle', { cx: 19.5, cy: 22.5, r: 2.2, fill: '#1A1A1A' }], ['circle', { cx: 28.5, cy: 22.5, r: 2.2, fill: '#1A1A1A' }], P('M22 28.5h4l-2 3z', '#FFC800')] },

    // 소셜 · 게임
    { id: 'x', name: 'X Premium', cat: 'social', price: 8, currency: 'USD', bg: '#000000',
      glyph: [P('M12.5 12h7.6l15.4 24h-7.6z'), S('M35 12.5 13 35.5', W, 2.4)] },
    { id: 'discord', name: 'Discord Nitro', cat: 'social', price: 9.99, currency: 'USD', bg: '#5865F2',
      glyph: [P('M15.2 16.5c2.8-1.9 5.8-2.8 8.8-2.8s6 .9 8.8 2.8c2.3 3.8 3.4 8 3.2 12.8-2.2 2-4.8 3.3-7.3 3.9l-1.5-2.6c1.3-.5 2.4-1.1 3.4-1.9-2.8 1.3-5.4 1.8-6.6 1.8s-3.8-.5-6.6-1.8c1 .8 2.1 1.4 3.4 1.9L18.6 33c-2.5-.6-5.1-1.9-7.3-3.9-.2-4.8.9-9 3.9-12.6z'),
        ['circle', { cx: 19.8, cy: 25, r: 2.4, fill: '#5865F2' }], ['circle', { cx: 28.2, cy: 25, r: 2.4, fill: '#5865F2' }]] },
    { id: 'nintendo', name: 'Nintendo Switch Online', cat: 'social', price: 19900, cycle: 'yearly', bg: '#E60012',
      glyph: [['rect', { x: 13, y: 12, width: 10, height: 24, rx: 5, fill: 'none', stroke: W, 'stroke-width': 2.4 }],
        ['rect', { x: 25, y: 12, width: 10, height: 24, rx: 5, fill: W }], ['circle', { cx: 18, cy: 19, r: 2, fill: W }], ['circle', { cx: 30, cy: 28, r: 2, fill: '#E60012' }]] },
  ];

  const CATEGORIES = [
    { id: 'video', name: '영상' },
    { id: 'music', name: '음악' },
    { id: 'ai', name: 'AI' },
    { id: 'work', name: '생산성 · 클라우드' },
    { id: 'life', name: '쇼핑 · 생활' },
    { id: 'reading', name: '독서 · 교육' },
    { id: 'social', name: '소셜 · 게임' },
  ];

  const byId = new Map(SERVICES.map((service) => [service.id, service]));

  /* ------------------------------------------------------------ SVG 그리기 */

  function draw(spec, parent) {
    const [tag, attrs, text] = spec;
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text != null) node.textContent = text;
    parent.append(node);
  }

  function isLight(hex) {
    const v = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    return 0.299 * r + 0.587 * g + 0.114 * b > 200;
  }

  /** 이름에서 색과 첫 글자를 뽑아 직접 입력한 구독의 아이콘을 만들어요. */
  function customSpec(name) {
    const palette = ['#2F6B5A', '#4A6F92', '#8A6C39', '#A4615A', '#6B5B95', '#3D7A8A', '#7A7F3F', '#9A5B7B'];
    const label = String(name || '?').trim() || '?';
    let hash = 0;
    for (const ch of label) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    const first = Array.from(label)[0].toUpperCase();
    return { bg: palette[hash % palette.length], glyph: [T(first, W, /[가-힣]/.test(first) ? 20 : 24)] };
  }

  /** 구독(또는 서비스 id)에 맞는 아이콘 <svg> */
  function serviceIcon(subOrId, size = 40) {
    const id = typeof subOrId === 'string' ? subOrId : subOrId?.service;
    const name = typeof subOrId === 'string' ? '' : subOrId?.name;
    const spec = byId.get(id) || customSpec(name);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('service-icon');
    draw(['rect', { width: 48, height: 48, rx: 12, fill: spec.bg }], svg);
    if (isLight(spec.bg)) draw(['rect', { x: 0.5, y: 0.5, width: 47, height: 47, rx: 11.5, fill: 'none', stroke: '#00000018' }], svg);
    for (const part of spec.glyph) draw(part, svg);
    return svg;
  }

  /* ------------------------------------------------------------ 화면 아이콘 (24px 선) */

  const UI = {
    home: ['M3.5 10.5 12 3.8l8.5 6.7', 'M5.5 9v10.5a1 1 0 0 0 1 1h3.8v-6h3.4v6h3.8a1 1 0 0 0 1-1V9'],
    ledger: ['M6.5 3.5h11a1 1 0 0 1 1 1v16l-2.6-1.6-2.6 1.6-2.6-1.6-2.6 1.6-2.6-1.6V4.5a1 1 0 0 1 1-1z', 'M9 8.5h6M9 12h6M9 15.5h3.5'],
    assets: ['M3.5 9.2 12 4.5l8.5 4.7', 'M5.5 10.5v7M9.8 10.5v7M14.2 10.5v7M18.5 10.5v7', 'M3.5 20h17'],
    invest: ['M4 17.5 9.2 12l3.8 3 7-8', 'M15.2 7H20v4.8'],
    subs: ['M17 3.5 20 6.5l-3 3', 'M4 11.5v-1a4 4 0 0 1 4-4h12', 'M7 20.5l-3-3 3-3', 'M20 12.5v1a4 4 0 0 1-4 4H4'],
    settings: ['M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1', 'M15 5v4M9 10v4M17 15v4'],
    plus: ['M12 5v14M5 12h14'],
    left: ['M14.5 6 8.5 12l6 6'],
    right: ['M9.5 6l6 6-6 6'],
    close: ['M6.5 6.5l11 11M17.5 6.5l-11 11'],
    refresh: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 4.5v4h-4'],
    search: ['M10.8 17.5a6.7 6.7 0 1 0 0-13.4 6.7 6.7 0 0 0 0 13.4z', 'M15.6 15.6 20 20'],
    info: ['M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17z', 'M12 11v5.5M12 7.8v.2'],
    link: ['M13.5 4.5H19.5v6', 'M19.5 4.5l-8.5 8.5', 'M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10'],
    edit: ['M4.5 19.5h4l10-10-4-4-10 10z', 'M13 7l4 4'],
    calendar: ['M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z', 'M4 10h16M8 4v4M16 4v4'],
    alert: ['M12 4.5 20.5 19h-17z', 'M12 10v4M12 16.5v.2'],
    download: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M5 19.5h14'],
    upload: ['M12 15V4', 'M7.5 8.5 12 4l4.5 4.5', 'M5 19.5h14'],
    book: ['M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z', 'M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3'],
    moon: ['M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z'],
    sun: ['M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z', 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4'],
    shield: ['M12 3.5 19 6v5.5c0 4.4-2.9 8-7 9.5-4.1-1.5-7-5.1-7-9.5V6z', 'M9 12l2.2 2.2L15.5 10'],
    bank: ['M3.5 9.2 12 4.5l8.5 4.7z', 'M6 12v5M12 12v5M18 12v5', 'M4 19.5h16'],
    wallet: ['M5.5 6.5h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', 'M19.5 11h-4a2 2 0 0 0 0 4h4'],
    saving: ['M12 20.5v-9', 'M12 13.5c0-4 2.5-6.5 7.5-6.5 0 4.5-2.8 6.5-7.5 6.5z', 'M12 11.5C12 8 9.7 5.500 5 5.500c0 4 2.500 6 7 6z'],
    card: ['M4.500 6h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z', 'M3.500 10h17M7 14.500h3'],
    coins: ['M12 10.500c4 0 7-1.300 7-3s-3-3-7-3-7 1.300-7 3 3 3 7 3z', 'M5 7.500v9c0 1.700 3 3 7 3s7-1.300 7-3v-9', 'M5 12c0 1.700 3 3 7 3s7-1.300 7-3'],
    box: ['M12 3.800 19.500 8v8L12 20.200 4.500 16V8z', 'M4.700 8.100 12 12.200l7.300-4.100M12 12.200v7.800'],
    drop: ['M10.300 6.400c.1-3.200 3.400-3.700 3.600-1.200.1.900.6 1.200 1.500 1.600 3 1.400 4.600 4.300 4.600 7.300 0 4.200-3 5.900-8 5.900s-8-1.700-8-5.900c0-3.700 2.600-6.700 6.300-7.700z', 'M9.700 13.300v.5M14.700 13.300v.5'],
    send: ['M12 19V5.500', 'M6 11.500l6-6 6 6'],
    bell: ['M6.500 16.500v-5.500a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5z', 'M10.300 20.500h3.400'],
    check: ['M5.500 12.500l4.200 4.200L18.500 8'],
    stop: ['M8.500 7.500h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z'],
    copy: ['M10.500 9h7A1.500 1.500 0 0 1 19 10.500v7a1.500 1.500 0 0 1-1.500 1.500h-7A1.500 1.500 0 0 1 9 17.500v-7A1.500 1.500 0 0 1 10.500 9z', 'M6 15a1 1 0 0 1-1-1V6.500A1.500 1.500 0 0 1 6.500 5H14a1 1 0 0 1 1 1'],
    chat: ['M12 4.500c-4.700 0-8.500 3-8.500 6.800 0 2.300 1.400 4.300 3.500 5.500l-.6 3.200 3.800-2.100c.6.1 1.200.1 1.800.1 4.700 0 8.500-3 8.500-6.700S16.700 4.500 12 4.500z'],
    trash: ['M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7'],
  };

  function uiIcon(name, size = 22) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.classList.add('ui-icon');
    for (const d of UI[name] || []) draw(['path', { d }], svg);
    return svg;
  }

  /** 증권사 표시용 아이콘 */
  const BROKERS = {
    kb: { bg: '#FFBC00', glyph: [T('KB', '#4A4538', 17)] },
    toss: { bg: '#0064FF', glyph: [T('t', W, 28)] },
    kis: { bg: '#1A2E5C', glyph: [T('K', '#F5B335', 26)] },
    bithumb: { bg: '#F37321', glyph: [T('B', W, 26)] },
  };

  /** 은행 · 금융기관 아이콘: 기관 색 + 짧은 글자 */
  const BANK_SPECS = {
    kb: { bg: '#FFBC00', glyph: [T('KB', '#4A4538', 17)] },
    shinhan: { bg: '#0046FF', glyph: [T('S', W, 26)] },
    woori: { bg: '#0067AC', glyph: [T('W', W, 24)] },
    hana: { bg: '#008C8C', glyph: [T('하나', W, 15)] },
    nh: { bg: '#00A35A', glyph: [T('NH', W, 17)] },
    ibk: { bg: '#0F4C9A', glyph: [T('IBK', W, 13)] },
    kakaobank: { bg: '#FFE300', glyph: [T('k', '#3C1E1E', 27)] },
    tossbank: { bg: '#0064FF', glyph: [T('t', W, 28)] },
    kbank: { bg: '#272466', glyph: [T('K', W, 24)] },
    sc: { bg: '#0473EA', glyph: [T('SC', W, 16)] },
    citi: { bg: '#056DAE', glyph: [T('citi', W, 13)] },
    post: { bg: '#E60012', glyph: [T('우', W, 22)] },
    mg: { bg: '#0060AF', glyph: [T('MG', W, 17)] },
    cu: { bg: '#009CDE', glyph: [T('신협', W, 14)] },
    suhyup: { bg: '#0065B3', glyph: [T('수협', W, 14)] },
    busan: { bg: '#D6001C', glyph: [T('BNK', W, 13)] },
    im: { bg: '#00A6A8', glyph: [T('iM', W, 18)] },
    kdb: { bg: '#004C97', glyph: [T('KDB', W, 13)] },
    other: { bg: '#6A7671', glyph: [T('₩', W, 22)] },
  };
  function bankIcon(id, size = 40) {
    const spec = BANK_SPECS[id] || BANK_SPECS.other;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('service-icon');
    draw(['rect', { width: 48, height: 48, rx: 12, fill: spec.bg }], svg);
    for (const part of spec.glyph) draw(part, svg);
    return svg;
  }

  /** 종목 종류를 작은 도형 하나로: 주식 ●, ETF ■, 펀드 ▲, 채권 ▬, 연금 ★, 코인 ◆ */
  const TYPE_KEYS = { 주식: 'stock', ETF: 'etf', 펀드: 'fund', 채권: 'bond', 연금: 'pension', 코인: 'coin' };
  const typeKey = (type) => TYPE_KEYS[type] || 'etc';
  const SHAPES = {
    stock: ['circle', { cx: 6, cy: 6, r: 5 }],
    etf: ['rect', { x: 1.5, y: 1.5, width: 9, height: 9, rx: 2 }],
    fund: ['path', { d: 'M6 1.2 11 10.6H1z' }],
    bond: ['rect', { x: 0.8, y: 3.2, width: 10.4, height: 5.6, rx: 2.8 }],
    pension: ['path', { d: 'M6 .8 7.6 4.4l3.9.4-2.9 2.6.8 3.8L6 9.3l-3.4 1.9.8-3.8L.5 4.8l3.9-.4z' }],
    coin: ['path', { d: 'M6 .6 11.4 6 6 11.4.6 6z' }],
    etc: ['circle', { cx: 6, cy: 6, r: 3.6 }],
  };
  function holdingShape(type, size = 12) {
    const key = typeKey(type);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('holding-shape');
    const [tag, attrs] = SHAPES[key];
    draw([tag, { ...attrs, style: `fill: var(--t-${key})` }], svg);
    return svg;
  }
  function brokerIcon(brokerId, size = 40) {
    const key = String(brokerId || '').replace(/^manual-/, '');
    const spec = BROKERS[key] || { bg: '#4A6F92', glyph: [T('₩', W, 22)] };
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('service-icon');
    draw(['rect', { width: 48, height: 48, rx: 12, fill: spec.bg }], svg);
    for (const part of spec.glyph) draw(part, svg);
    return svg;
  }

  root.Catalog = {
    SERVICES,
    CATEGORIES,
    get: (id) => byId.get(id) || null,
    serviceIcon,
    brokerIcon,
    bankIcon,
    holdingShape,
    typeKey,
    uiIcon,
  };
})(globalThis);
