(function (global) {
  'use strict';
  const available = typeof global.LedgerNative?.postMessage === 'function';
  const platform = available ? (global.LedgerNative.platform || 'android') : 'web';
  const pending = new Map();
  let sequence = 0;
  /** 은행 조회는 몇 분까지 걸릴 수 있어요. */
  const TIMEOUT = { exportBackup: 1800000, connect: 900000, sync: 900000, disconnect: 600000, advisorChat: 600000, advisorBriefing: 600000 };
  function call(action, args = {}, { onProgress } = {}) {
    if (!available) return Promise.reject(new Error('API 연동은 모바일 앱에서 사용할 수 있어요.'));
    return new Promise((resolve, reject) => {
      const id = String(++sequence);
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('처리가 지연되고 있어요. 잠시 후 상태를 확인해 주세요.')); }, TIMEOUT[action] || 300000);
      pending.set(id, { resolve, reject, timer, onProgress });
      try { global.LedgerNative.postMessage(JSON.stringify({ id, action, args })); }
      catch { clearTimeout(timer); pending.delete(id); reject(new Error('앱과 연결하지 못했어요. 앱을 다시 열어 주세요.')); }
    });
  }
  if (available) global.LedgerNative.onmessage = event => {
    let response;
    try { response = JSON.parse(event.data); } catch { return; }
    const task = pending.get(response.id); if (!task) return;
    if (response.progress !== undefined) { task.onProgress?.(response.progress); return; }
    clearTimeout(task.timer); pending.delete(response.id);
    if (response.error) task.reject(new Error(response.error)); else task.resolve(response.result);
  };
  const ready = available ? call('bootstrap').then(data => {
    global.NativeLedger.boot = data;
    // WebView 저장소는 디스크에 늦게 기록돼서, 저장 직후 앱이 종료되면 예전 내용이 남을 수 있어요.
    // 기기 보안 사본과 비교해 더 최근에 저장된 쪽을 써요. (둘 다 저장할 때마다 exportedAt이 갱신돼요)
    if (data.ledger) {
      const secure = JSON.parse(data.ledger);
      if (secure.app !== 'monthly-budget-app' || !secure.months) throw new Error('보안 사본의 형식을 확인하지 못했어요.');
      let local = null;
      try { local = JSON.parse(localStorage.getItem('monthly-budget-app:v7') || localStorage.getItem('monthly-budget-app:v6') || 'null'); } catch { local = null; }
      const savedAt = (ledger) => Date.parse(ledger?.exportedAt || '') || 0;
      if (!local || savedAt(secure) > savedAt(local)) localStorage.setItem('monthly-budget-app:v7', data.ledger);
    }
    return data;
  }) : Promise.resolve(null);
  global.NativeLedger = { available, platform, call, ready };
  document.documentElement.classList.toggle('is-native', available);
  document.documentElement.classList.toggle('is-android', available && platform === 'android');
  document.documentElement.classList.toggle('is-ios', available && platform === 'ios');
})(globalThis);
