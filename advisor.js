/* ==========================================================================
   화수분 — AI 자산 관리 도우미 (화면 없음)
   --------------------------------------------------------------------------
   API 키 · 네트워크 · 대화 보관은 네이티브 계층이 맡아요.
   여기서는 AI에게 보낼 자산 요약을 만들고, 대화 상태를 화면에 알려줘요.
   요약에는 계좌번호 · 메모 · 지출 하나하나의 내용 · API 키를 넣지 않아요.
   ========================================================================== */

(function (root) {
  'use strict';

  const round = (value) => Math.round(value || 0);
  const percent = (value) => (value == null ? null : Number(value.toFixed(1)));

  /** 네이티브(AdvisorRepository.refresh)가 ‘자산’과 ‘연결된금융사’를 읽어서, 이름을 바꾸면 그쪽도 같이 바꿔야 해요. */
  function buildDigest(M, ledger, { fx = 1400, brokers = {}, names = {}, now = new Date() } = {}) {
    const today = M.today(now);
    const month = today.slice(0, 7);
    const data = ledger.months[month] || M.emptyMonth(month);
    const options = { subscriptions: ledger.subscriptions, fx };
    const s = M.summarize(data, { month, ...options });
    const plan = M.budgetStatus(data, s, { today });
    const months = Object.keys(ledger.months).filter((key) => key <= month).sort().slice(-6);

    const digest = {
      기준일: today,
      요약시각: now.toISOString(),
      자산: {
        총자산: round(s.totalAssets), 순자산: round(s.netWorth), 은행예금: round(s.bank), 현금: round(s.cash),
        투자평가금: round(s.investValue), 증권예수금: round(s.deposit), 저축: round(s.savings), 기타: round(s.otherAssets),
      },
      투자: {
        원금: round(s.investPrincipal), 손익: round(s.investPnl), 수익률퍼센트: percent(s.investReturn), 매달넣는돈: round(s.plannedInvest),
        종목: data.investments.slice().sort((a, b) => b.amount - a.amount).slice(0, 15).map((x) => ({
          이름: x.holdingName || x.place || x.type, 종류: x.type, 평가금: round(x.amount),
          비중퍼센트: percent(s.investValue ? (x.amount / s.investValue) * 100 : 0),
          수익률퍼센트: x.principal > 0 ? percent(((x.amount - x.principal) / x.principal) * 100) : null,
        })),
      },
      저축: data.savings.map((x) => ({ 이름: x.name, 모은돈: round(x.amount), 매달넣는돈: round(x.monthlyContribution) })),
      빚: data.debts.map((x) => ({ 이름: x.name, 남은금액: round(x.amount), 매달갚는돈: round(x.payment), 순자산에서뺌: x.includeInNetWorth })),
      이번달: {
        월급: round(plan.income.main), 부가수입: round(plan.income.side), 고정비: round(s.fixedTotal), 구독: round(s.subscriptionTotal),
        생활비지출: round(s.spent), 남은돈: round(s.remaining),
        ...(plan.hasCap ? { 소비상한: round(plan.cap), 저축투자목표: round(plan.savingTarget), 이속도면월말지출: round(plan.projectedOutflow), 남은날: plan.remainingDays, 하루예산: round(plan.dailyAllowance) } : { 소비상한: '정하지 않음' }),
        분류별: data.living.map((c) => ({ 이름: c.name, 쓴돈: round(s.categorySpending[c.id]), 예산: round(c.budget) })).filter((c) => c.쓴돈 || c.예산),
      },
      구독목록: ledger.subscriptions.filter((sub) => M.isActiveIn(sub, month)).map((sub) => ({ 이름: sub.name, 한달요금: round(M.monthlyKrw(sub, fx)), 다음결제일: M.nextCharge(sub, today) })),
      월별흐름: months.map((key) => {
        const m = M.summarize(ledger.months[key], { month: key, ...options });
        return { 월: key, 총자산: round(m.totalAssets), 순자산: round(m.netWorth), 수입: round(m.income), 나간돈: round(m.outflow) };
      }),
      연결된금융사: {},
    };
    for (const [id, snapshot] of Object.entries(brokers)) {
      if (!snapshot?.summary) continue;
      const linked = (rows) => M.sum(rows.filter((row) => row.source === 'broker' && row.brokerId === id));
      digest.연결된금융사[id] = { 이름: names[id] || id, 합계: round(linked(data.assets) + linked(data.investments)), 조회시각: snapshot.syncedAt };
    }
    if (ledger.settings?.demo) digest.demo = true;
    return digest;
  }

  /** 답에 쓰인 간단한 표시(- 목록, **굵게**)를 화면이 그릴 수 있는 조각으로 나눠요. */
  function parseRich(text) {
    const blocks = [];
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const item = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
      const parts = (item ? item[1] : line.replace(/^#+\s*/, '')).split(/\*\*(.+?)\*\*/).map((value, i) => ({ text: value, bold: i % 2 === 1 })).filter((part) => part.text);
      if (item && blocks[blocks.length - 1]?.type === 'list') blocks[blocks.length - 1].items.push(parts);
      else blocks.push(item ? { type: 'list', items: [parts] } : { type: 'text', parts });
    }
    return blocks;
  }

  /* ------------------------------------------------------------ 상태 */

  const native = () => root.NativeLedger;
  let hooks = {};
  /**
   * 답해 주는 AI. 키는 회사마다 따로 넣고, 요금도 그 회사에 내요.
   * models의 맨 앞이 기본이에요. id를 바꾸면 AdvisorClient.MODELS도 같이 바꿔요(테스트가 확인해요).
   * cost는 브리핑 한 번의 예상 요금(원)이에요. 공개된 토큰 단가로 계산한 값이에요.
   */
  const PROVIDERS = {
    claude: {
      name: 'Claude', company: 'Anthropic', console: 'Claude Console', url: 'https://platform.claude.com/settings/keys',
      models: [
        { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', tag: '추천 · 깊이와 요금의 균형', cost: 60 },
        { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', tag: '가장 깊게 생각해요', cost: 120 },
        { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', tag: '빠르고 똑똑해요', cost: 30, privacy: '보관 기간은 내 Claude Console 설정을 따라요. 답을 거절하면 같은 내용을 다른 Claude 모델에 한 번 더 물어봐요.' },
        { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', tag: '가장 빠르고 저렴해요', cost: 2, privacy: '보관 기간은 내 Claude Console 설정을 따라요.' },
      ],
      steps: ['Claude Console에 가입하고 Billing에서 크레딧을 충전해요. Claude 앱 구독과는 따로예요.', 'API Keys에서 키를 만들어 복사해요.'],
      privacy: 'Anthropic은 이 모델의 요청을 30일 동안 보관해요. 답을 거절하면 같은 내용을 다른 Claude 모델에 한 번 더 물어봐요.',
    },
    gemini: {
      name: 'Gemini', company: 'Google', console: 'Google AI Studio', url: 'https://aistudio.google.com/api-keys',
      models: [
        { id: 'gemini-4-neon', name: 'Gemini 4 Neon', tag: '추천 · 똑똑하고 빨라요', cost: 50 },
        { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', tag: '가장 깊게 생각해요', cost: 60 },
        { id: 'gemini-helium', name: 'Gemini Helium', tag: '가볍고 저렴해요', cost: 25, privacy: '이 모델은 무료 등급 키로도 돼요. 무료 등급은 보낸 내용이 Google의 제품 개선에 쓰이니, 꼭 결제를 연결한 키로 써 주세요. 대화는 Google 보관함에 저장하지 않도록 요청해요.' },
      ],
      steps: ['Google AI Studio에서 프로젝트에 결제를 연결해요. Gemini 앱 구독과는 따로예요.', 'API Keys에서 키를 만들어 복사해요.'],
      privacy: '무료 등급은 보낸 내용이 Google의 제품 개선에 쓰여서, 결제를 연결한 키에서만 되는 모델을 써요. 대화는 Google 보관함에 저장하지 않도록 요청해요.',
    },
    openai: {
      name: 'OpenAI', company: 'OpenAI', console: 'OpenAI Platform', url: 'https://platform.openai.com/api-keys',
      models: [
        { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', tag: '추천 · 깊이와 요금의 균형', cost: 30 },
        { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', tag: '가장 깊게 생각해요', cost: 120 },
        { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', tag: '빠르고 글이 자연스러워요', cost: 15 },
        { id: 'gpt-6-luna', name: 'GPT-6 Luna', tag: '가장 저렴해요', cost: 2 },
      ],
      steps: ['OpenAI Platform에 가입하고 Billing에서 크레딧을 충전해요. ChatGPT 구독과는 따로예요.', 'API keys에서 키를 만들어 복사해요. 제한 키라면 Models 읽기와 Responses 쓰기를 허용해요.'],
      privacy: '대화를 OpenAI 보관함에 저장하지 않도록 요청해요. 악용을 막기 위한 기록은 최대 30일 남을 수 있어요.',
    },
  };

  /** 그 회사에서 고른 모델. 고른 적이 없으면 기본 모델이에요. */
  function modelOf(provider, id = state.models[provider]) {
    const { models } = PROVIDERS[provider];
    return models.find((model) => model.id === id) || models[0];
  }

  let state = { connected: false, provider: null, providers: [], models: {}, chat: [], briefings: [], schedule: {}, lastError: null };
  const live = { busy: null, question: '', answer: '', error: null, stopping: false };
  let contextTimer = null;
  let contextDirty = false;

  const changed = () => hooks.onChange?.();
  const absorb = (next) => { if (next) state = { ...state, ...next }; };

  async function run(kind, task) {
    if (!native()?.available) throw new Error('화수분은 모바일 앱에서 사용할 수 있어요.');
    if (live.busy) throw new Error('앞의 답을 기다리고 있어요.');
    live.busy = kind;
    live.error = null;
    changed();
    try { absorb(await task()); }
    finally { live.busy = null; changed(); }
  }

  async function init(options) {
    hooks = options;
    const boot = await native()?.ready;
    absorb(boot?.advisor);
    changed();
    root.addEventListener?.('native-resume', refresh);
    root.addEventListener?.('native-changed', refresh);
    if (state.connected) touch();
  }

  async function refresh() {
    if (!native()?.available || live.busy) return;
    try { absorb(await native().call('advisorState')); changed(); } catch { /* 다음에 다시 읽어요 */ }
  }

  /** 기록이 바뀌면 저녁 브리핑이 쓸 요약도 새로 저장해요. */
  function touch() {
    if (!state.connected) return;
    contextDirty = true;
    clearTimeout(contextTimer);
    contextTimer = setTimeout(flush, 1500);
  }
  async function flush() {
    clearTimeout(contextTimer);
    if (!contextDirty || !state.connected) return;
    contextDirty = false;
    try { await native().call('advisorContext', { digest: JSON.stringify(hooks.digest()) }); } catch { contextDirty = true; }
  }

  async function connect(provider, model, key) {
    await run('connect', () => native().call('advisorConnect', { provider, model, key }));
    touch();
    await flush();
  }
  const disconnect = (provider) => run('disconnect', () => native().call('advisorDisconnect', { provider }));
  const use = (provider) => run('use', () => native().call('advisorUse', { provider }));
  const chooseModel = (provider, model) => run('model', () => native().call('advisorModel', { provider, model }));
  const clearChat = () => run('clear', () => native().call('advisorClear'));
  const setBriefing = (enabled) => run('schedule', () => native().call('advisorSchedule', { enabled }));

  async function briefNow() {
    contextDirty = true;
    await flush();
    await run('briefing', () => native().call('advisorBriefing'));
  }

  async function ask(text) {
    if (live.busy) return; // 받고 있는 답을 지우지 않아요.
    live.stopping = false;
    live.question = text;
    live.answer = '';
    try {
      await run('chat', () => native().call('advisorChat', { text, digest: JSON.stringify(hooks.digest()) },
        { onProgress: (delta) => { live.answer += delta; hooks.onProgress?.(live.answer); } }));
      live.question = '';
      live.answer = '';
      changed();
    } catch (error) {
      live.error = live.stopping ? '답을 멈췄어요. 이 질문은 대화에 남기지 않아요.' : error.message;
      live.answer = '';
      changed();
    }
  }
  /** 받고 있는 답을 멈춰요. 네이티브가 연결을 끊으면 ask가 끝나요. */
  function stop() {
    if (live.busy !== 'chat' || live.stopping) return;
    live.stopping = true;
    changed();
    native().call('advisorStop').catch(() => { live.stopping = false; changed(); });
  }
  function dismissError() { live.error = null; live.question = ''; changed(); }

  const api = { PROVIDERS, modelOf, chooseModel, use, buildDigest, parseRich, init, refresh, touch, flush, connect, disconnect, clearChat, setBriefing, briefNow, ask, stop, dismissError,
    state: () => ({ ...state, available: Boolean(native()?.available), live }) };
  root.Advisor = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
