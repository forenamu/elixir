(function (root) {
  'use strict';
  const number = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e15;
  const seoulMonth = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' });
  function monthOf(iso) {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) throw new Error('조회 시각이 올바르지 않아요.');
    return seoulMonth.format(date);
  }
  function reconcile(month, snapshot, makeId) {
    if (!snapshot || snapshot.complete !== true || !Array.isArray(snapshot.holdings) || !snapshot.summary || !/^(kb|kis|toss|bithumb|manual-kis|manual-toss)$/.test(snapshot.brokerId)) throw new Error('완료된 잔고 조회만 반영할 수 있어요.');
    monthOf(snapshot.syncedAt);
    const id = snapshot.brokerId, seen = new Set();
    for (const item of snapshot.holdings) {
      if (!item || !number(item.value) || !number(item.principal) || !number(item.quantity) || item.quantity < 0 || typeof item.name !== 'string') throw new Error('잘못된 종목 금액이 있어 반영하지 않았어요.');
      const key = (item.market || '') + ':' + (item.symbol || item.name);
      if (seen.has(key)) throw new Error('중복 종목이 있어 반영하지 않았어요.');
      seen.add(key);
    }
    const cash = snapshot.summary.cash;
    if (cash !== null && cash !== undefined && !number(cash)) throw new Error('예수금 형식이 올바르지 않아요.');
    const accounts = snapshot.accounts || [];
    const keys = new Set();
    for (const item of accounts) {
      if (!item || !number(item.amount) || typeof item.name !== 'string' || typeof item.key !== 'string' || !item.key || keys.has(item.key)) throw new Error('잘못된 계좌 정보가 있어 반영하지 않았어요.');
      keys.add(item.key);
    }
    const version = `${snapshot.accountKey || id}:${snapshot.syncedAt}`;
    if (month.appliedBrokerSnapshots?.[id] === version) return false;
    const old = month.investments || [];
    const current = snapshot.holdings.filter(h => h.quantity > 0).map(h => {
      const prior = old.find(x => x.source === 'broker' && x.brokerId === id &&
        (!x.accountKey || x.accountKey === snapshot.accountKey) && (x.symbol || x.holdingName) === (h.symbol || h.name) && (x.market || '') === (h.market || ''));
      return {
        id: prior?.id || makeId(), type: h.type || '주식', place: `${snapshot.brokerName} · ${h.name}`,
        amount: Math.round(h.value), principal: Math.round(h.principal),
        monthlyContribution: prior?.monthlyContribution || 0, targetReturn: prior?.targetReturn || 0,
        note: h.type === '펀드' ? '' : `${h.quantity}${h.type === '코인' ? '개' : '주'}${h.currency === 'USD' ? ' · 달러 자산 원화 환산' : ''}`,
        source: 'broker', brokerId: id, accountKey: snapshot.accountKey || '', symbol: h.symbol || '', holdingName: h.name,
        quantity: h.quantity, market: h.market || '', currency: h.currency || 'KRW', syncedAt: snapshot.syncedAt,
      };
    });
    // A complete empty response must remove positions sold since the previous snapshot.
    month.investments = old.filter(x => !(x.source === 'broker' && x.brokerId === id)).concat(current);
    month.assets = (month.assets || []).filter(x => !(x.source === 'broker' && x.brokerId === id));
    if (number(cash)) month.assets.push({ id: `broker-cash-${id}`, name: `${snapshot.brokerName} · 예수금`, amount: Math.round(cash), source: 'broker', brokerId: id, syncedAt: snapshot.syncedAt });
    for (const item of accounts) {
      month.assets.push({ id: `broker-${id}-${item.key}`, name: item.name, amount: Math.round(item.amount), kind: 'bank', institution: id,
        label: item.label || '', product: item.type || '', source: 'broker', brokerId: id, syncedAt: snapshot.syncedAt });
    }
    month.appliedBrokerSnapshots = { ...month.appliedBrokerSnapshots, [id]: version };
    return true;
  }
  /** 연동을 해지한 뒤 남은 기록을 직접 관리하는 기록으로 바꾸거나(keep) 지워요. */
  function detach(month, id, { keep, date, makeId }) {
    const linked = row => row.source === 'broker' && row.brokerId === id;
    const pick = (rows, convert) => (rows || []).flatMap(row => !linked(row) ? [row] : keep ? [convert(row)] : []);
    month.assets = pick(month.assets, ({ source, syncedAt, label, product, brokerId, ...row }) => ({
      ...row, id: makeId(), updatedAt: date, memo: label || row.memo || '', ...(row.kind === 'bank' ? {} : { kind: 'deposit', brokerId }) }));
    month.investments = pick(month.investments, ({ brokerId, accountKey, syncedAt, ...row }) => ({ ...row, source: 'manual' }));
    if (month.appliedBrokerSnapshots) delete month.appliedBrokerSnapshots[id];
  }

  /** 연동한 곳과 겹치는, 직접 적어 둔 기록. 그대로 두면 총 자산에 두 번 들어가요. */
  function duplicates(month, snapshot, guessInstitution) {
    const id = snapshot.brokerId, own = row => row.source !== 'broker';
    const bank = Boolean(snapshot.accounts);
    const cash = !bank && number(snapshot.summary?.cash);
    return {
      assets: (month.assets || []).filter(row => own(row) && (bank ? row.kind === 'bank' && row.institution === id : cash && row.brokerId === id)),
      savings: bank ? (month.savings || []).filter(row => (guessInstitution(row.place) || guessInstitution(row.name)) === id) : [],
      investments: (month.investments || []).filter(row => row.source === 'broker' && row.brokerId === `manual-${id}`),
    };
  }

  const api = { reconcile, monthOf, detach, duplicates };
  root.LedgerSync = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
