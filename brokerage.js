/* ==========================================================================
   은행 · 증권사 · 거래소 연동 서비스 (화면 없음)
   --------------------------------------------------------------------------
   키 저장·토큰·네트워크는 전부 네이티브 계층에서 처리하고,
   여기서는 상태를 들고 있다가 화면(app.js)에 알려주기만 해요.
   브라우저에서는 API 연결 없이 CSV 직접 입력만 쓸 수 있어요.
   ========================================================================== */

(function (global) {
  'use strict';

  /**
   * fields: secret은 화면에 다시 보여주지 않는 값, once는 연결할 때 한 번만 쓰고 이 앱에 저장하지 않는 값이에요.
   */
  const adapters = {
    kb: {
      name: '국민은행',
      kind: '은행',
      docs: 'https://codef.io',
      docsLabel: 'CODEF 열기',
      fields: [
        { key: 'clientId', label: 'CODEF Client ID', secret: true },
        { key: 'clientSecret', label: 'CODEF Client Secret', secret: true },
        { key: 'publicKey', label: 'CODEF Public Key', secret: true },
        { key: 'mode', label: '키 종류', type: 'select', options: [['demo', '데모버전'], ['real', '정식버전']] },
        { key: 'bankId', label: '국민은행 인터넷뱅킹 아이디', once: true },
        { key: 'bankPassword', label: '국민은행 인터넷뱅킹 비밀번호', secret: true, once: true },
      ],
      steps: [
        'codef.io에 가입하고 ‘데모버전’을 신청해요.',
        '마이페이지 → 키 관리에서 Client ID, Client Secret, Public Key를 복사해요.',
        '국민은행 인터넷뱅킹 아이디와 비밀번호를 함께 넣고 연동해요. 공동인증서는 필요 없어요.',
      ],
      note: '국민은행은 개인에게 조회 API를 열지 않아서, 계좌 조회 서비스인 CODEF(헥토데이터)를 거쳐요. 데모버전은 1개월 동안 하루 100번까지 무료이고, 그 뒤에는 CODEF와 요금을 상담해야 해요.',
      consent: '인터넷뱅킹 아이디와 비밀번호를 CODEF에 등록하는 데 동의해요. 비밀번호는 암호화해서 보내고 이 앱에는 저장하지 않아요.',
      slow: '은행에서 확인하는 데 1~2분 걸릴 수 있어요.',
    },
    toss: {
      name: '토스증권',
      kind: '증권',
      docs: 'https://developers.tossinvest.com/docs',
      fields: [
        { key: 'clientId', label: 'Client ID', secret: true },
        { key: 'clientSecret', label: 'Client Secret', secret: true },
        { key: 'accountSeq', label: '계좌 식별번호 (선택)', placeholder: '계좌가 하나면 비워두세요', numeric: true },
      ],
      steps: [
        '토스증권 웹 → 설정 → Open API에서 Client ID와 Secret을 발급해요.',
        '허용 IP에 지금 쓰는 네트워크의 공인 IP를 등록해요. Wi-Fi · LTE가 바뀌면 다시 등록해야 해요.',
      ],
      note: '토스 API는 예수금을 주지 않아요. 예수금은 자산 화면에서 직접 적어 주세요.',
    },
    kis: {
      name: '한국투자증권',
      kind: '증권',
      docs: 'https://apiportal.koreainvestment.com',
      fields: [
        { key: 'appKey', label: 'APP KEY', secret: true },
        { key: 'appSecret', label: 'APP SECRET', secret: true },
        { key: 'accountNo', label: '계좌번호', placeholder: '12345678-01', numeric: true },
        { key: 'mode', label: '계좌 구분', type: 'select', options: [['real', '실전투자'], ['demo', '모의투자']] },
      ],
      steps: [
        'KIS Developers에서 Open API를 신청하고 APP KEY와 SECRET을 받아요.',
        '계좌번호는 앞 8자리와 뒤 2자리를 모두 적어요.',
      ],
      note: '국내 · 미국 주식과 원화 · 달러 예수금을 불러와요. 조회만 하고 주문 기능은 없어요.',
    },
    bithumb: {
      name: '빗썸',
      kind: '거래소',
      docs: 'https://apidocs.bithumb.com',
      fields: [
        { key: 'accessKey', label: 'API Key', secret: true },
        { key: 'secretKey', label: 'Secret Key', secret: true },
      ],
      steps: [
        '빗썸 웹의 API 관리에서 API 2.0 키를 만들어요. 권한은 ‘자산조회’만 켜 주세요.',
        '허용 IP를 등록하라고 하면 지금 쓰는 네트워크의 공인 IP를 넣어요.',
      ],
      note: '원화 마켓에 있는 코인을 현재가로 계산하고, 원화 잔고는 예수금으로 보여줘요.',
    },
  };

  let data = { configs: {}, snapshots: {}, statuses: {}, schedule: {} };
  let hooks = {};
  let busy = null; // 지금 처리 중인 금융기관 id
  let refreshing = false;
  const logs = [];

  const native = () => global.NativeLedger;
  const available = () => Boolean(native()?.available);
  const changed = () => hooks.onChange?.();

  function log(text, level = 'info') {
    logs.unshift({ text, level, at: Date.now() });
    logs.length = Math.min(logs.length, 12);
    changed();
  }

  function applyAll() {
    for (const snapshot of Object.values(data.snapshots || {})) {
      try { hooks.onApply?.(snapshot, { automatic: true }); }
      catch (error) { log(error.message, 'error'); }
    }
  }

  function absorb(next) {
    if (!next) return;
    for (const key of ['configs', 'snapshots', 'statuses', 'schedule']) {
      if (next[key] !== undefined) data[key] = next[key] || {};
    }
  }

  async function refresh(apply = true) {
    if (!available() || refreshing) return;
    refreshing = true;
    try {
      absorb(await native().call('status'));
      if (apply) applyAll();
      changed();
    } catch (error) {
      log(error.message, 'error');
    } finally {
      refreshing = false;
    }
  }

  async function guarded(id, task) {
    if (!available()) throw new Error('금융기관 연동은 모바일 앱에서 사용할 수 있어요.');
    if (busy) throw new Error('다른 작업을 처리하고 있어요. 잠시만 기다려 주세요.');
    busy = id;
    changed();
    try { return await task(); }
    finally { busy = null; changed(); }
  }

  async function sync(id) {
    try {
      await guarded(id, () => native().call('sync', { brokerId: id }));
      await refresh();
      log(`${adapters[id].name} 자산을 새로고침했어요.`, 'success');
      return true;
    } catch (error) {
      log(`${adapters[id].name}: ${error.message}`, 'error');
      await refresh();
      return false;
    }
  }

  async function syncAll() {
    const ids = Object.keys(adapters).filter((id) => data.configs?.[id]?.configured && !data.statuses?.[id]?.paused);
    if (!ids.length) { log('먼저 금융기관을 연동해 주세요.'); return; }
    for (const id of ids) await sync(id);
  }

  /** 실제로 조회에 성공해야 연동돼요. 실패하면 키를 저장하지 않고 이유를 던져요. */
  async function connect(id, values) {
    const state = await guarded(id, () => native().call('connect', { brokerId: id, credentials: values }));
    absorb(state);
    applyAll();
    log(`${adapters[id].name} 연동이 완료되었습니다.`, 'success');
    return data.snapshots[id];
  }

  /** 해지 결과로 사용자가 알아야 할 내용이 있으면 문장으로 돌려줘요. */
  async function disconnect(id) {
    const state = await guarded(id, () => native().call('disconnect', { brokerId: id }));
    absorb(state);
    log(`${adapters[id].name} 연동을 해지했어요.`);
    return state.warning || null;
  }

  async function setSchedule(enabled) {
    try {
      data.schedule = await native().call('schedule', { enabled });
      changed();
    } catch (error) { log(error.message, 'error'); }
  }

  function requestExactAlarm() {
    native()?.call('exactPermission').catch((error) => log(error.message, 'error'));
  }

  /* ------------------------------------------------------------ CSV 직접 입력 */

  function csvFields(line) {
    const fields = [];
    let field = '';
    let quote = false;
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (c === '"') {
        if (quote && line[i + 1] === '"') { field += '"'; i += 1; } else quote = !quote;
      } else if ((c === ',' || c === '\t' || c === ';') && !quote) { fields.push(field.trim()); field = ''; }
      else field += c;
    }
    if (quote) throw new Error('CSV 따옴표가 닫히지 않았어요.');
    fields.push(field.trim());
    return fields;
  }

  function parseManualHoldings(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((line) => line.trim());
    const names = new Set();
    const result = [];
    lines.forEach((line, i) => {
      const parts = csvFields(line);
      if (i === 0 && /^(종목명|종목|name|symbol)$/i.test(parts[0])) return;
      if (parts.length !== 4 || !parts[0]) throw new Error(`${i + 1}번째 줄은 종목명, 수량, 매입금액, 평가금액 네 칸이어야 해요.`);
      const numbers = parts.slice(1).map((value) => {
        if (!/^(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(value)) throw new Error(`${i + 1}번째 줄 숫자를 확인해 주세요.`);
        const parsed = Number(value.replaceAll(',', ''));
        if (!Number.isFinite(parsed) || parsed >= 1e15) throw new Error('금액이 너무 커요.');
        return parsed;
      });
      if (names.has(parts[0])) throw new Error(`‘${parts[0]}’이 두 번 있어요. 한 줄로 합쳐주세요.`);
      names.add(parts[0]);
      const [quantity, principal, value] = numbers;
      if (quantity === 0 && (principal !== 0 || value !== 0)) throw new Error('수량이 0인 종목의 금액을 확인해 주세요.');
      result.push({ name: parts[0], symbol: '', quantity, principal, value, pnl: value - principal,
        returnRate: principal > 0 ? ((value - principal) / principal) * 100 : 0, type: '주식', currency: 'KRW' });
    });
    if (!result.length) throw new Error('불러올 종목을 입력해 주세요.');
    return result;
  }

  /** 붙여넣은 종목으로 연동과 같은 형태의 스냅샷을 만들어요. */
  function manualSnapshot(brokerKey, text) {
    if (!adapters[brokerKey]) throw new Error('증권사를 골라 주세요.');
    const holdings = parseManualHoldings(text);
    const value = holdings.reduce((total, h) => total + h.value, 0);
    const principal = holdings.reduce((total, h) => total + h.principal, 0);
    return {
      brokerId: `manual-${brokerKey}`,
      brokerName: adapters[brokerKey].name,
      source: 'manual',
      complete: true,
      accountKey: `manual-${brokerKey}`,
      syncedAt: new Date().toISOString(),
      holdings,
      summary: { value, principal, pnl: value - principal, cash: null },
    };
  }

  /* ------------------------------------------------------------ 시작 */

  async function init(options = {}) {
    hooks = options;
    const initial = await native()?.ready;
    absorb(initial);
    applyAll();
    changed();

    global.addEventListener('online', () => refresh());
    global.addEventListener('offline', changed);
    global.addEventListener('native-resume', () => refresh());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    // 자동 조회가 끝나면 네이티브가 알려줘요. 그때만 다시 읽어요.
    global.addEventListener('native-changed', () => { if (!busy) refresh(); });
  }

  function state() {
    return { available: available(), online: navigator.onLine, busy: Boolean(busy), working: busy, ...data, logs: logs.slice() };
  }

  global.Brokerage = {
    adapters,
    init,
    state,
    refresh,
    sync,
    syncAll,
    connect,
    disconnect,
    setSchedule,
    requestExactAlarm,
    parseManualHoldings,
    manualSnapshot,
    log,
  };
})(globalThis);
