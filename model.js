/* ==========================================================================
   가계부 데이터 모델과 계산
   --------------------------------------------------------------------------
   화면(DOM)과 무관한 순수 함수만 둡니다. 브라우저·안드로이드 앱·테스트가 함께 써요.
   저장 형식: { app, version: 7, activeMonth, months: { "YYYY-MM": Month }, rules,
               subscriptions: [Subscription], settings }
   ========================================================================== */

(function (root) {
  'use strict';

  const APP = 'monthly-budget-app';
  const VERSION = 7;
  const MAX = 1e15;
  const ZONE = 'Asia/Seoul';

  /* ------------------------------------------------------------ 날짜 */

  const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

  function today(now = new Date()) {
    const parts = Object.fromEntries(dateParts.formatToParts(now).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  const currentMonth = (now) => today(now).slice(0, 7);
  const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value));
  const looksLikeDate = (value) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(value));
  /** 2월 31일처럼 달력에 없는 날은 날짜로 보지 않아요. */
  const isDate = (value) => looksLikeDate(value) && Number(String(value).slice(8)) <= daysInMonth(String(value).slice(0, 7));

  function addMonths(month, count) {
    const [y, m] = month.split('-').map(Number);
    const index = y * 12 + (m - 1) + count;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  }
  function monthsBetween(from, to) {
    const [fy, fm] = from.split('-').map(Number);
    const [ty, tm] = to.split('-').map(Number);
    return (ty - fy) * 12 + (tm - fm);
  }
  function daysInMonth(month) {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function dateInMonth(month, day) {
    return `${month}-${String(Math.min(Math.max(day, 1), daysInMonth(month))).padStart(2, '0')}`;
  }
  function daysBetween(fromDate, toDate) {
    return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000);
  }
  function monthLabel(month) {
    const [y, m] = month.split('-').map(Number);
    return `${y}년 ${m}월`;
  }
  function dayLabel(date, base = today()) {
    const diff = daysBetween(date, base);
    if (diff === 0) return '오늘';
    if (diff === 1) return '어제';
    const [, m, d] = date.split('-').map(Number);
    const weekday = '일월화수목금토'[new Date(`${date}T00:00:00Z`).getUTCDay()];
    return `${m}월 ${d}일 (${weekday})`;
  }

  /* ------------------------------------------------------------ 숫자 · 서식 */

  function num(value) {
    const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^\d.\-]/g, ''));
    return Number.isFinite(parsed) && Math.abs(parsed) < MAX ? parsed : 0;
  }
  const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + num(row[key]), 0);
  const group = new Intl.NumberFormat('ko-KR');
  const dollars = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

  function won(value) {
    return `${group.format(Math.round(num(value)))}원`;
  }
  function signedWon(value) {
    const rounded = Math.round(num(value));
    return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${group.format(Math.abs(rounded))}원`;
  }
  /**
   * 3억 5,241만원 처럼 한국식 단위로.
   * short면 100만원 이상일 때만 만원 미만을 반올림해요. 그보다 작으면 반올림 오차가 커서 그대로 보여줘요.
   */
  function wonKorean(value, { short = false } = {}) {
    let v = Math.round(num(value));
    if (v < 0) return `−${wonKorean(-v, { short })}`;
    if (short && v >= 1000000) v = Math.round(v / 10000) * 10000;
    if (v < 10000) return `${group.format(v)}원`;
    const eok = Math.floor(v / 1e8);
    const man = Math.floor((v % 1e8) / 1e4);
    const rest = v % 1e4;
    const parts = [];
    if (eok) parts.push(`${group.format(eok)}억`);
    if (man) parts.push(`${group.format(man)}만`);
    if (rest) parts.push(group.format(rest));
    return `${parts.join(' ')}원`;
  }
  /** 차트 축처럼 좁은 곳에 쓰는 짧은 표기 */
  function compact(value) {
    const v = Math.round(num(value));
    const abs = Math.abs(v);
    const sign = v < 0 ? '−' : '';
    if (abs >= 1e8) return `${sign}${Number((abs / 1e8).toFixed(abs >= 1e9 ? 0 : 1))}억`;
    if (abs >= 1e4) return `${sign}${group.format(Math.round(abs / 1e4))}만`;
    return `${sign}${group.format(abs)}`;
  }
  function pct(value, digits = 1) {
    if (!Number.isFinite(value)) return '0%';
    const rounded = Number(value.toFixed(digits));
    return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}%`;
  }
  function usd(value) {
    return `$${dollars.format(num(value))}`;
  }

  /* ------------------------------------------------------------ 식별자 */

  function makeId() {
    return root.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  /* ------------------------------------------------------------ 기본값 */

  const DEFAULT_CATEGORIES = [
    ['식비', '🍚'], ['카페', '☕'], ['교통', '🚌'], ['쇼핑', '🛍️'],
    ['생활', '🧺'], ['의료', '💊'], ['문화', '🎬'], ['기타', '📦'],
  ];
  const CATEGORY_EMOJI = {
    식비: '🍚', 카페: '☕', 교통: '🚌', 쇼핑: '🛍️', 생활: '🧺', 의료: '💊', 문화: '🎬', 기타: '📦',
    주거: '🏠', 통신: '📱', 교육: '📚', 여행: '✈️', 경조사: '🎁', 반려동물: '🐾', 술: '🍺', 미용: '💇',
    육아: '🧸', 운동: '🏃', 보험: '🛡️', 자동차: '🚗', 구독: '🔁', 선물: '🎁', 간식: '🍪', 외식: '🍽️',
  };
  const DEFAULT_RULES = {
    점심: '식비', 저녁: '식비', 아침: '식비', 식사: '식비', 밥: '식비', 배달: '식비', 장보기: '식비', 마트: '식비',
    편의점: '식비', 치킨: '식비', 피자: '식비', 김밥: '식비', 국밥: '식비',
    커피: '카페', 카페: '카페', 스타벅스: '카페', 디저트: '카페', 빵: '카페', 라떼: '카페',
    버스: '교통', 지하철: '교통', 택시: '교통', 주유: '교통', 기차: '교통', ktx: '교통', 주차: '교통', 톨게이트: '교통',
    옷: '쇼핑', 신발: '쇼핑', 쿠팡: '쇼핑', 다이소: '쇼핑', 올리브영: '쇼핑', 무신사: '쇼핑',
    세제: '생활', 휴지: '생활', 관리비: '생활', 전기: '생활', 가스: '생활',
    병원: '의료', 약국: '의료', 약: '의료', 치과: '의료',
    영화: '문화', 공연: '문화', 게임: '문화', 책: '문화', 전시: '문화',
  };
  const categoryEmoji = (name) => CATEGORY_EMOJI[String(name || '').trim()] || '🏷️';

  const ASSET_KINDS = {
    bank: { label: '은행 예금', emoji: '🏦' },
    cash: { label: '현금', emoji: '💵' },
    deposit: { label: '증권 예수금', emoji: '💹' },
    other: { label: '기타 자산', emoji: '🪙' },
  };

  /** 은행 · 금융기관. 이름에서 기관을 추정할 때 쓰는 별칭도 함께 둬요. */
  const BANKS = [
    ['kb', '국민은행', ['kb국민', '국민은행', 'kb', '케이비']],
    ['shinhan', '신한은행', ['신한', 'sol뱅크']],
    ['woori', '우리은행', ['우리은행']],
    ['hana', '하나은행', ['하나은행']],
    ['nh', 'NH농협은행', ['농협', 'nh']],
    ['ibk', 'IBK기업은행', ['기업은행', 'ibk']],
    ['kakaobank', '카카오뱅크', ['카카오뱅크', '카뱅']],
    ['tossbank', '토스뱅크', ['토스뱅크']],
    ['kbank', '케이뱅크', ['케이뱅크', 'k뱅크', 'kbank']],
    ['sc', 'SC제일은행', ['sc제일', '제일은행']],
    ['citi', '한국씨티은행', ['씨티', 'citi']],
    ['post', '우체국', ['우체국']],
    ['mg', '새마을금고', ['새마을']],
    ['cu', '신협', ['신협']],
    ['suhyup', '수협은행', ['수협']],
    ['busan', 'BNK부산은행', ['부산은행', 'bnk']],
    ['im', 'iM뱅크', ['im뱅크', '대구은행']],
    ['kdb', 'KDB산업은행', ['산업은행', 'kdb']],
    ['other', '기타 금융기관', []],
  ].map(([id, name, aliases]) => ({ id, name, aliases }));
  const BANK_IDS = new Set(BANKS.map((bank) => bank.id));
  // 긴 별칭부터 맞춰야 'kbank'가 'kb'로 잘못 잡히지 않아요.
  const BANK_ALIASES = BANKS.flatMap((bank) => bank.aliases.map((alias) => [alias, bank.id])).sort((a, b) => b[0].length - a[0].length);

  // ‘국민연금’, ‘우리집 비상금’, ‘하나뿐인 적금’처럼 흔한 낱말이라, 혼자 쓰거나 금융 낱말이 바로 뒤에 올 때만 은행으로 봐요.
  const COMMON_WORDS = { 국민: 'kb', 우리: 'woori', 하나: 'hana' };
  const COMMON_BANK = /(?:^|[^가-힣])(국민|우리|하나)[\s·-]*(?:은행|통장|계좌|적금|예금|저축|청약|카드|입출금|월급|급여|주거래|파킹)/;

  function guessInstitution(name) {
    const text = String(name || '').trim().toLowerCase();
    const lower = text.replace(/\s+/g, '');
    for (const [alias, id] of BANK_ALIASES) if (lower.includes(alias)) return id;
    return COMMON_WORDS[text] || COMMON_WORDS[text.match(COMMON_BANK)?.[1]] || '';
  }
  const bankName = (id) => BANKS.find((bank) => bank.id === id)?.name || '';

  /** 월급처럼 고정으로 들어오는 돈(main)과 부업·이자 같은 부가 수입(side) */
  function guessIncomeKind(row) {
    if (row.kind === 'main' || row.kind === 'side') return row.kind;
    return /월급|급여|연봉|봉급|salary|pay/i.test(String(row.name || '')) ? 'main' : 'side';
  }

  function guessAssetKind(row) {
    // 은행을 연동하면 계좌 잔액이, 증권사 · 거래소를 연동하면 예수금이 들어와요.
    if (row.source === 'broker') return row.kind === 'bank' ? 'bank' : 'deposit';
    if (ASSET_KINDS[row.kind]) return row.kind;
    const name = String(row.name || '');
    if (/예수금/.test(name)) return 'deposit';
    if (/현금|지갑|비상금|금고/.test(name)) return 'cash';
    return 'bank';
  }

  /* ------------------------------------------------------------ 정규화 */

  const str = (value, max = 200) => String(value ?? '').slice(0, max);

  function emptyMonth(month) {
    return {
      month,
      incomes: [],
      fixed: [],
      living: DEFAULT_CATEGORIES.map(([name, emoji]) => ({ id: makeId(), name, emoji, budget: 0 })),
      transactions: [],
      assets: [],
      savings: [],
      debts: [],
      investments: [],
      appliedBrokerSnapshots: {},
      plan: null,
    };
  }

  /** 배열이 아니거나 망가진 행(null, 글자 등)은 건너뛰어요. 한 줄 때문에 전체 기록을 못 여는 일이 없게요. */
  const objects = (rows) => (Array.isArray(rows) ? rows.filter((row) => row && typeof row === 'object' && !Array.isArray(row)) : []);
  /** 같은 id가 두 번 나오면 하나를 고치거나 지울 때 둘 다 바뀌어요. 뒤에 나온 행에 새 id를 줘요. */
  function uniqueIds(rows) {
    const seen = new Set();
    for (const row of rows) { if (seen.has(row.id)) row.id = makeId(); seen.add(row.id); }
    return rows;
  }
  /** 예전에 저장된 없는 날짜(2월 31일)는 그달의 마지막 날로 옮겨요. */
  const storedDate = (value, month) => (looksLikeDate(value) ? dateInMonth(value.slice(0, 7), Number(value.slice(8))) : `${month}-01`);

  function normalizeMonth(raw, month) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const legacyAccounts = objects(data.accounts);
    const categories = objects(data.living);

    let living = categories.length
      ? categories.map((row) => ({
        id: str(row.id) || makeId(),
        name: str(row.name, 40),
        emoji: str(row.emoji, 8) || categoryEmoji(row.name),
        budget: num(row.budget ?? row.amount),
        legacy: row.budget === undefined ? num(row.amount) : 0,
      }))
      : emptyMonth(month).living.map((row) => ({ ...row, legacy: 0 }));

    const categoryIds = new Set(living.map((row) => row.id));
    const fallbackCategory = (living.find((row) => row.name === '기타') || living[0]).id;

    const transactions = Array.isArray(data.transactions)
      ? objects(data.transactions).map((row) => ({
        id: str(row.id) || makeId(),
        date: storedDate(row.date, month),
        desc: str(row.desc, 120),
        amount: num(row.amount),
        categoryId: categoryIds.has(row.categoryId) ? row.categoryId : fallbackCategory,
      }))
      : living.filter((row) => row.legacy > 0).map((row) => ({
        id: makeId(), date: `${month}-01`, desc: `${row.name || '생활비'} (이전 기록)`, amount: row.legacy, categoryId: row.id,
      }));
    living = living.map(({ legacy, ...row }) => row);

    const incomes = Array.isArray(data.incomes)
      ? objects(data.incomes).map((row) => ({ id: str(row.id) || makeId(), name: str(row.name, 60), amount: num(row.amount), kind: guessIncomeKind(row) }))
      : num(data.income) ? [{ id: makeId(), name: '월급', amount: num(data.income), kind: 'main' }] : [];

    const money = (rows) => objects(rows)
      .map((row) => ({ id: str(row.id) || makeId(), name: str(row.name, 60), amount: num(row.amount) }));

    const assetsSource = Array.isArray(data.assets) ? objects(data.assets) : legacyAccounts.filter((row) => row.type !== 'liability');
    const assets = assetsSource.map((row) => {
      const next = {
        id: str(row.id) || makeId(),
        name: str(row.name, 60),
        amount: num(row.amount),
        kind: guessAssetKind(row),
        memo: str(row.memo, 120),
      };
      for (const key of ['source', 'brokerId', 'syncedAt', 'updatedAt', 'accountKey', 'label', 'product']) if (row[key]) next[key] = str(row[key], 80);
      if (next.kind === 'bank') {
        const institution = BANK_IDS.has(row.institution) ? row.institution : guessInstitution(row.name);
        if (institution) next.institution = institution;
      }
      return next;
    });

    const debtsSource = Array.isArray(data.debts) ? objects(data.debts) : legacyAccounts.filter((row) => row.type === 'liability');
    const debts = debtsSource.map((row) => ({
      id: str(row.id) || makeId(),
      name: str(row.name, 60),
      lender: str(row.lender, 60),
      amount: num(row.amount),
      payment: num(row.payment),
      includeInNetWorth: row.includeInNetWorth !== false,
    }));

    const savings = objects(data.savings).map((row) => ({
      id: str(row.id) || makeId(),
      name: str(row.name, 60),
      place: str(row.place, 60),
      amount: num(row.amount),
      monthlyContribution: num(row.monthlyContribution),
      note: str(row.note, 120),
    }));

    const investments = objects(data.investments).map((row) => {
      const next = {
        id: str(row.id) || makeId(),
        type: str(row.type, 20) || '주식',
        place: str(row.place, 80),
        amount: num(row.amount),
        principal: num(row.principal),
        monthlyContribution: num(row.monthlyContribution),
        targetReturn: num(row.targetReturn),
        note: str(row.note, 120),
        source: row.source === 'broker' ? 'broker' : 'manual',
        quantity: num(row.quantity),
      };
      for (const key of ['brokerId', 'accountKey', 'symbol', 'holdingName', 'market', 'currency', 'syncedAt']) if (row[key]) next[key] = str(row[key], 120);
      return next;
    }).filter((row) => row.source === 'broker' || row.amount || row.principal || row.place || row.monthlyContribution);

    return {
      month,
      incomes: uniqueIds(incomes),
      fixed: uniqueIds(money(data.fixed).filter((row) => row.name || row.amount)),
      living,
      transactions: uniqueIds(transactions),
      assets: uniqueIds(assets.filter((row) => row.source === 'broker' || row.name || row.amount)),
      savings: uniqueIds(savings.filter((row) => row.name || row.amount || row.monthlyContribution)),
      debts: uniqueIds(debts.filter((row) => row.name || row.amount)),
      investments: uniqueIds(investments),
      appliedBrokerSnapshots: data.appliedBrokerSnapshots && typeof data.appliedBrokerSnapshots === 'object'
        ? { ...data.appliedBrokerSnapshots } : {},
      plan: normalizePlan(data.plan),
    };
  }

  /** 소비 상한선. 금액으로 정하거나(amount) 소득의 몇 %로 정해요(percent). */
  function normalizePlan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const mode = raw.mode === 'percent' ? 'percent' : 'amount';
    const plan = { mode, amount: Math.max(0, num(raw.amount)), percent: Math.min(Math.max(num(raw.percent), 0), 100) };
    return (mode === 'amount' && plan.amount > 0) || (mode === 'percent' && plan.percent > 0) ? plan : null;
  }

  function normalizeSubscription(raw, fallbackMonth) {
    const cycle = raw.cycle === 'yearly' ? 'yearly' : 'monthly';
    return {
      id: str(raw.id) || makeId(),
      service: str(raw.service, 40) || 'custom',
      name: str(raw.name, 60) || '구독',
      price: Math.max(0, num(raw.price)),
      currency: raw.currency === 'USD' ? 'USD' : 'KRW',
      cycle,
      billingDay: Math.min(Math.max(Math.round(num(raw.billingDay)) || 1, 1), 31),
      billingMonth: Math.min(Math.max(Math.round(num(raw.billingMonth)) || 1, 1), 12),
      startMonth: isMonth(raw.startMonth) ? raw.startMonth : fallbackMonth,
      endMonth: isMonth(raw.endMonth) ? raw.endMonth : null,
      memo: str(raw.memo, 80),
    };
  }

  function normalizeLedger(raw, now = new Date()) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const months = {};

    if (data.months && typeof data.months === 'object') {
      for (const [month, value] of Object.entries(data.months)) {
        if (isMonth(month) && value && typeof value === 'object') months[month] = normalizeMonth(value, month);
      }
    } else if (data.month || data.incomes || data.accounts) {
      const month = isMonth(data.month) ? data.month : currentMonth(now);
      months[month] = normalizeMonth(data, month);
    }

    const sorted = Object.keys(months).sort();
    const activeMonth = isMonth(data.activeMonth) && months[data.activeMonth] ? data.activeMonth : sorted[sorted.length - 1] || currentMonth(now);

    const rules = {};
    if (data.rules && typeof data.rules === 'object') {
      for (const [keyword, category] of Object.entries(data.rules)) {
        if (keyword.trim() && typeof category === 'string') rules[keyword.trim().slice(0, 40)] = category.slice(0, 40);
      }
    }

    const subscriptions = (Array.isArray(data.subscriptions) ? data.subscriptions : [])
      .filter((row) => row && typeof row === 'object')
      .map((row) => normalizeSubscription(row, sorted[0] || currentMonth(now)));

    const usdKrw = num(data.settings?.usdKrw);
    return {
      app: APP,
      version: VERSION,
      activeMonth,
      months,
      rules,
      subscriptions,
      settings: { usdKrw: usdKrw > 0 ? usdKrw : null, demo: data.settings?.demo === true },
    };
  }

  function serializeLedger(ledger) {
    return {
      app: APP,
      version: VERSION,
      exportedAt: new Date().toISOString(),
      activeMonth: ledger.activeMonth,
      months: ledger.months,
      rules: ledger.rules || {},
      subscriptions: ledger.subscriptions || [],
      settings: ledger.settings || {},
    };
  }

  /** 백업 파일이 현재 데이터를 바꾸기 전에 형식을 확인해요. */
  function validateBackup(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('올바른 가계부 백업이 아니에요.');
    const months = value.months ? Object.entries(value.months) : [[value.month, value]];
    if (!months.length || months.length > 1200) throw new Error('백업의 월 정보를 확인해 주세요.');
    const lists = ['incomes', 'fixed', 'living', 'assets', 'accounts', 'investments', 'savings', 'debts', 'transactions'];
    for (const [key, month] of months) {
      if (!isMonth(key) || !month || typeof month !== 'object' || Array.isArray(month)) throw new Error('백업 날짜가 잘못됐어요.');
      if (!['incomes', 'fixed', 'living', 'assets', 'accounts', 'investments'].some((k) => Array.isArray(month[k]))) {
        throw new Error('가계부 기록이 없어요.');
      }
      for (const list of lists) {
        if (month[list] === undefined) continue;
        if (!Array.isArray(month[list]) || month[list].length > 50000) throw new Error('가계부 항목 형식이 잘못됐어요.');
        for (const row of month[list]) {
          if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('가계부 행이 잘못됐어요.');
          for (const field of ['amount', 'principal', 'budget', 'payment', 'monthlyContribution', 'targetReturn', 'quantity']) {
            if (row[field] !== undefined && (!Number.isFinite(Number(row[field])) || Math.abs(Number(row[field])) >= MAX)) {
              throw new Error('금액이 올바르지 않아요.');
            }
          }
        }
      }
    }
    if (value.subscriptions !== undefined) {
      if (!Array.isArray(value.subscriptions) || value.subscriptions.length > 1000) throw new Error('구독 목록 형식이 잘못됐어요.');
      for (const sub of value.subscriptions) {
        if (!sub || typeof sub !== 'object' || !Number.isFinite(Number(sub.price ?? 0))) throw new Error('구독 항목이 잘못됐어요.');
      }
    }
  }

  /* ------------------------------------------------------------ 월 만들기 · 이월 */

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /** 직전 달을 바탕으로 새 달을 만들어요. 지출 기록은 비우고 납입·상환은 개월 수만큼 반영해요. */
  function rollover(base, baseMonth, month) {
    const steps = Math.max(monthsBetween(baseMonth, month), 1);
    const next = normalizeMonth(clone(base), month);
    next.transactions = [];
    next.appliedBrokerSnapshots = {};
    for (const row of next.savings) row.amount += row.monthlyContribution * steps;
    for (const row of next.investments) {
      if (row.source === 'broker') continue; // 연동 잔고에는 예상 수익을 더하지 않아요.
      row.amount = Math.round(projectValue(row.amount, row.monthlyContribution, row.targetReturn, steps));
      row.principal += row.monthlyContribution * steps;
    }
    for (const row of next.debts) row.amount = Math.max(0, row.amount - row.payment * steps);
    return next;
  }

  function ensureMonth(ledger, month) {
    if (ledger.months[month]) return ledger.months[month];
    const saved = Object.keys(ledger.months).sort();
    const previous = saved.filter((m) => m < month).pop();
    let created;
    if (previous) {
      created = rollover(ledger.months[previous], previous, month);
    } else if (saved.length) {
      created = normalizeMonth(clone(ledger.months[saved[0]]), month);
      created.transactions = [];
      created.appliedBrokerSnapshots = {};
    } else {
      created = emptyMonth(month);
    }
    ledger.months[month] = created;
    return created;
  }

  /* ------------------------------------------------------------ 구독 */

  function priceKrw(sub, fx) {
    return sub.currency === 'USD' ? sub.price * fx : sub.price;
  }
  function monthlyKrw(sub, fx) {
    return sub.cycle === 'yearly' ? priceKrw(sub, fx) / 12 : priceKrw(sub, fx);
  }
  function isActiveIn(sub, month) {
    return sub.startMonth <= month && (!sub.endMonth || month < sub.endMonth);
  }
  /** 그 달에 실제로 결제되는 날짜. 결제가 없으면 null. */
  function chargeDate(sub, month) {
    if (!isActiveIn(sub, month)) return null;
    if (sub.cycle === 'yearly' && Number(month.slice(5)) !== sub.billingMonth) return null;
    return dateInMonth(month, sub.billingDay);
  }
  function chargesInMonth(subs, month, fx) {
    return subs
      .map((sub) => ({ sub, date: chargeDate(sub, month) }))
      .filter((row) => row.date)
      .map((row) => ({ ...row, amount: priceKrw(row.sub, fx) }));
  }
  /** fromDate 이후(당일 포함) 가장 가까운 결제일 */
  function nextCharge(sub, fromDate) {
    let month = fromDate.slice(0, 7);
    for (let i = 0; i < 14; i += 1, month = addMonths(month, 1)) {
      if (sub.endMonth && month >= sub.endMonth) return null;
      const date = chargeDate(sub, month);
      if (date && date >= fromDate) return date;
    }
    return null;
  }
  function upcomingCharges(subs, fromDate, days, fx) {
    return subs
      .map((sub) => ({ sub, date: nextCharge(sub, fromDate) }))
      .filter((row) => row.date && daysBetween(fromDate, row.date) <= days)
      .map((row) => ({ ...row, dday: daysBetween(fromDate, row.date), amount: priceKrw(row.sub, fx) }))
      .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  }
  function subscriptionTotals(subs, month, fx) {
    const active = subs.filter((sub) => isActiveIn(sub, month));
    const monthly = active.reduce((total, sub) => total + monthlyKrw(sub, fx), 0);
    return {
      activeCount: active.length,
      thisMonth: chargesInMonth(subs, month, fx).reduce((total, row) => total + row.amount, 0),
      monthlyAverage: monthly,
      yearly: monthly * 12,
    };
  }

  /* ------------------------------------------------------------ 요약 계산 */

  /**
   * 한 달의 모든 숫자를 계산해요.
   * 총 자산 = 은행 예금 + 현금 + 기타 자산 + 증권 예수금 + 저축 + 투자 평가금
   * 순자산 = 총 자산 − '순자산 반영'으로 둔 부채
   */
  function summarize(monthData, { month = monthData.month, subscriptions = [], fx = 1400 } = {}) {
    const income = sum(monthData.incomes);
    const fixedTotal = sum(monthData.fixed);
    const charges = chargesInMonth(subscriptions, month, fx);
    const subscriptionTotal = charges.reduce((total, row) => total + row.amount, 0);
    const spent = sum(monthData.transactions);
    const outflow = fixedTotal + subscriptionTotal + spent;
    const remaining = income - outflow;

    const categorySpending = {};
    for (const row of monthData.transactions) {
      categorySpending[row.categoryId] = (categorySpending[row.categoryId] || 0) + num(row.amount);
    }
    const budgetTotal = sum(monthData.living, 'budget');

    const byKind = { bank: 0, cash: 0, deposit: 0, other: 0 };
    for (const row of monthData.assets) byKind[guessAssetKind(row)] += num(row.amount);

    const savingsTotal = sum(monthData.savings);
    const investValue = sum(monthData.investments);
    const withPrincipal = monthData.investments.filter((row) => num(row.principal) > 0);
    const investBase = sum(withPrincipal, 'principal');
    const investPnl = withPrincipal.reduce((total, row) => total + num(row.amount) - num(row.principal), 0);
    const investReturn = investBase > 0 ? (investPnl / investBase) * 100 : null;

    const totalAssets = byKind.bank + byKind.cash + byKind.other + byKind.deposit + savingsTotal + investValue;
    const debtTotal = sum(monthData.debts);
    const netWorthDebt = sum(monthData.debts.filter((row) => row.includeInNetWorth !== false));

    return {
      month,
      income,
      fixedTotal,
      subscriptionTotal,
      subscriptionCharges: charges,
      spent,
      outflow,
      remaining,
      savingsRate: income > 0 ? (remaining / income) * 100 : null,
      categorySpending,
      budgetTotal,
      bank: byKind.bank,
      cash: byKind.cash,
      deposit: byKind.deposit,
      otherAssets: byKind.other,
      savings: savingsTotal,
      investValue,
      investPrincipal: investBase,
      investPnl,
      investReturn,
      totalAssets,
      debtTotal,
      netWorthDebt,
      netWorth: totalAssets - netWorthDebt,
      debtPayment: sum(monthData.debts, 'payment'),
      plannedInvest: sum(monthData.investments, 'monthlyContribution'),
      plannedSaving: sum(monthData.savings, 'monthlyContribution'),
    };
  }

  /* ------------------------------------------------------------ 빠른 지출 입력 */

  /** "점심 김밥 9000", "7/12 택시 1.2만", "5일 커피 4천" 을 읽어요. */
  function parseQuickAdd(text, month, todayDate = today()) {
    const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return null;

    let day = null;
    let monthNumber = null;
    const withMonth = tokens[0].match(/^(\d{1,2})[/.](\d{1,2})$/);
    const dayOnly = tokens[0].match(/^(\d{1,2})일$/);
    if (withMonth) { monthNumber = Number(withMonth[1]); day = Number(withMonth[2]); tokens.shift(); }
    else if (dayOnly) { day = Number(dayOnly[1]); tokens.shift(); }

    const amountOf = (token) => {
      const cleaned = token.replace(/[,원₩]/g, '');
      const unit = cleaned.match(/^(\d+(?:\.\d+)?)(만|천)$/);
      if (unit) return Math.round(Number(unit[1]) * (unit[2] === '만' ? 10000 : 1000));
      return /^\d+$/.test(cleaned) ? Number(cleaned) : 0;
    };

    let amount = 0;
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      const value = amountOf(tokens[i]);
      if (value > 0) { amount = value; tokens.splice(i, 1); break; }
    }
    if (!amount || amount >= MAX) return null;

    const [year, activeMonthNumber] = month.split('-').map(Number);
    const useMonth = monthNumber && monthNumber >= 1 && monthNumber <= 12 ? monthNumber : activeMonthNumber;
    const inYear = (y) => {
      const targetMonth = `${y}-${String(useMonth).padStart(2, '0')}`;
      return dateInMonth(targetMonth, day || (todayDate.startsWith(targetMonth) ? Number(todayDate.slice(8)) : 1));
    };
    // 해가 바뀔 무렵에는 가까운 쪽의 해로 읽어요. 1월에 적은 ‘12/30’은 지난해, 12월 화면에서 적은 ‘1/2’는 (이미 지났다면) 다음 해예요.
    let date = inYear(year);
    if (useMonth - activeMonthNumber > 6 && date > todayDate) date = inYear(year - 1);
    else if (activeMonthNumber - useMonth > 6 && inYear(year + 1) <= todayDate) date = inYear(year + 1);
    return { date, desc: tokens.join(' ') || '지출', amount };
  }

  function categorize(desc, rules = {}) {
    const lower = String(desc).toLowerCase();
    for (const table of [rules, DEFAULT_RULES]) {
      for (const [keyword, category] of Object.entries(table)) {
        if (keyword && lower.includes(keyword.toLowerCase())) return category;
      }
    }
    return '기타';
  }

  /* ------------------------------------------------------------ 투자 예측 */

  /* ------------------------------------------------------------ 소비 상한선 · 예산 계획 */

  function incomeBreakdown(monthData) {
    let main = 0;
    let side = 0;
    for (const row of monthData.incomes) {
      if (guessIncomeKind(row) === 'main') main += num(row.amount); else side += num(row.amount);
    }
    return { main, side, total: main + side };
  }

  function capOf(plan, income) {
    if (!plan) return null;
    return plan.mode === 'percent' ? Math.round((income * plan.percent) / 100) : plan.amount;
  }

  /**
   * 이번 달 예산 현황.
   * 상한선 = 고정비 + 구독 + 카테고리 예산 + 미배분. 고정비·구독은 달 초에 이미 나간 것으로 보고,
   * 생활비(지출 기록)만 날짜에 따라 페이스를 계산해요.
   */
  function budgetStatus(monthData, summary, { today: todayDate = today() } = {}) {
    const month = monthData.month;
    const income = incomeBreakdown(monthData);
    const cap = capOf(monthData.plan, income.total);
    const dim = daysInMonth(month);
    const current = todayDate.slice(0, 7);
    const dayIndex = month < current ? dim : month > current ? 0 : Number(todayDate.slice(8));
    const fixed = summary.fixedTotal;
    const subs = summary.subscriptionTotal;
    const planned = sum(monthData.living, 'budget');
    const spent = summary.spent;
    const base = { month, income, cap, hasCap: cap != null, fixed, subs, planned, spent, outflow: summary.outflow, dim, dayIndex };
    if (cap == null) return { ...base, savingTarget: null };

    const variableCap = cap - fixed - subs;
    const remainingDays = month === current ? dim - dayIndex + 1 : 0;
    const projectedSpent = month === current && dayIndex > 0 ? (spent * dim) / dayIndex : spent;
    // 오늘 예산은 아침에 정해지고, 오늘 쓴 만큼 줄어들어요. (쓸 때마다 하루 예산 자체가 바뀌면 헷갈려요)
    const spentToday = month === current ? sum(monthData.transactions.filter((row) => row.date === todayDate)) : 0;
    const todayBudget = remainingDays > 0 ? Math.max(0, variableCap - (spent - spentToday)) / remainingDays : 0;
    return {
      ...base,
      variableCap,
      unallocated: variableCap - planned,
      capLeft: cap - summary.outflow,
      savingTarget: income.total - cap,
      expectedByNow: dayIndex ? (Math.max(variableCap, 0) * dayIndex) / dim : 0,
      projectedOutflow: fixed + subs + projectedSpent,
      remainingDays,
      spentToday,
      todayBudget,
      todayLeft: todayBudget - spentToday,
      dailyAllowance: remainingDays > 0 ? Math.max(0, variableCap - spent) / remainingDays : 0,
    };
  }

  const DEFAULT_WEIGHTS = { 식비: 35, 카페: 6, 교통: 10, 쇼핑: 15, 생활: 10, 의료: 4, 문화: 8, 기타: 12 };

  /**
   * 생활비 상한을 카테고리에 나눠요. 지난 3개월 동안 실제로 쓴 비율을 따르고,
   * 기록이 없으면 일반적인 비율을 써요. 1,000원 단위로 맞추고 남는 돈은 가장 큰 칸에 더해요.
   */
  function suggestBudgets(ledger, month, categories, amount) {
    const spentByName = {};
    for (let back = 1; back <= 3; back += 1) {
      const data = ledger.months[addMonths(month, -back)];
      if (!data) continue;
      const names = new Map(data.living.map((c) => [c.id, c.name]));
      for (const tx of data.transactions) {
        const name = names.get(tx.categoryId) || '기타';
        spentByName[name] = (spentByName[name] || 0) + num(tx.amount);
      }
    }
    const history = categories.some((c) => spentByName[c.name] > 0);
    const weights = categories.map((c) => (history ? spentByName[c.name] || 0 : DEFAULT_WEIGHTS[c.name] ?? 5));
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    const budget = Math.max(0, Math.floor(amount / 1000) * 1000);
    const result = categories.map((c, i) => ({ id: c.id, budget: Math.floor((budget * weights[i]) / totalWeight / 1000) * 1000 }));
    const rest = budget - result.reduce((a, r) => a + r.budget, 0);
    if (result.length && rest > 0) result[weights.indexOf(Math.max(...weights))].budget += rest;
    return { budgets: result, basedOn: history ? 'history' : 'default' };
  }

  function projectValue(start, monthly, annualRate, months) {
    const rate = num(annualRate) / 100 / 12;
    let value = num(start);
    for (let i = 0; i < months; i += 1) value = value * (1 + rate) + num(monthly);
    return value;
  }

  const api = {
    APP, VERSION, ZONE, DEFAULT_CATEGORIES, DEFAULT_RULES, ASSET_KINDS,
    today, currentMonth, isMonth, isDate, addMonths, monthsBetween, daysInMonth, dateInMonth, daysBetween, monthLabel, dayLabel,
    num, sum, won, signedWon, wonKorean, compact, pct, usd, makeId,
    BANKS, guessInstitution, bankName, guessIncomeKind, incomeBreakdown, capOf, budgetStatus, suggestBudgets,
    categoryEmoji, guessAssetKind, emptyMonth, normalizeMonth, normalizeSubscription, normalizeLedger, serializeLedger,
    validateBackup, rollover, ensureMonth,
    priceKrw, monthlyKrw, isActiveIn, chargeDate, chargesInMonth, nextCharge, upcomingCharges, subscriptionTotals,
    summarize, parseQuickAdd, categorize, projectValue,
  };

  root.LedgerModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
