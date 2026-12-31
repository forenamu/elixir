/* ==========================================================================
   방울이 — 엘릭서의 캐릭터
   말랑한 젤리 한 방울. 몸은 그림을 바꿔 끼우는 게 아니라 용수철로 움직여서,
   누르면 눌리고 놓으면 출렁이고 꼭지는 한 박자 늦게 따라와요.

   Mascot.get(mood, size, { slot })  같은 slot은 화면을 다시 그려도 움직임이 이어져요
   mood   calm 평소 · happy 기쁨 · worry 걱정 · think 생각 중 · sleep 쉬는 중
   action hop 폴짝 · wave 인사 · eat 동전 꿀꺽 · wiggle 도리도리 · nod 끄덕 · poke 콕 · talk 말하기
   배터리를 위해 한동안 만지지 않으면 가끔만 움직이고, 화면에 없으면 멈춰요.
   ========================================================================== */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const BASE = 104, CX = 60, WIDTH = 40, HEIGHT = 78;
  const AWAKE = 15000;
  const reduced = () => Boolean(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const f = (n) => n.toFixed(2);
  /** 달라진 값만 화면에 써요. 표정은 대부분의 장면에서 그대로예요. */
  const drawn = new WeakMap();
  const memo = (node) => { let old = drawn.get(node); if (!old) drawn.set(node, old = {}); return old; };
  const put = (node, key, value) => { const old = memo(node); if (old[key] !== value) { old[key] = value; node.setAttribute(key, value); } };
  const show = (node, value) => { const old = memo(node); if (old.display !== value) { old.display = value; node.style.display = value; } };
  let serial = 0;
  let lastTouch = 0;

  const el = (tag, attrs = {}, parent) => {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent?.append(node);
    return node;
  };

  /* ------------------------------------------------------------ 용수철 */

  const spring = (x, k, c) => ({ x, v: 0, t: x, k, c });
  function pull(s, dt) {
    s.v += ((s.t - s.x) * s.k - s.v * s.c) * dt;
    s.x += s.v * dt;
  }
  const still = (s) => Math.abs(s.v) < 0.004 * Math.max(1, s.k / 60) && Math.abs(s.t - s.x) < 0.002;

  /* ------------------------------------------------------------ 몸 하나 */

  function create(mood, size, { quiet = false } = {}) {
    const id = `mascot-${++serial}`;
    const svg = el('svg', { viewBox: '10 14 100 100', width: size, height: size, 'aria-hidden': 'true', class: 'mascot' });
    const defs = el('defs', {}, svg);
    const skin = el('radialGradient', { id: `${id}-skin`, cx: '38%', cy: '30%', r: '80%' }, defs);
    for (const [offset, name] of [['0%', 'a'], ['52%', 'b'], ['100%', 'c']]) el('stop', { offset, class: `m-stop-${name}` }, skin);
    const rim = el('radialGradient', { id: `${id}-rim` }, defs);
    el('stop', { offset: '0%', class: 'm-rim' }, rim); el('stop', { offset: '100%', class: 'm-rim out' }, rim);
    const clip = el('clipPath', { id: `${id}-clip` }, defs);
    const clipPath = el('path', {}, clip);

    const shadow = el('ellipse', { cx: CX, cy: BASE + 5, class: 'm-shadow' }, svg);
    const all = el('g', {}, svg);
    const arms = [el('ellipse', { rx: 6.5, ry: 9.5, class: 'm-arm' }, all), el('ellipse', { rx: 6.5, ry: 9.5, class: 'm-arm' }, all)];
    const body = el('path', { fill: `url(#${id}-skin)` }, all);
    const inside = el('g', { 'clip-path': `url(#${id}-clip)` }, all);
    const glow = el('ellipse', { fill: `url(#${id}-rim)` }, inside);
    const shine = el('ellipse', { rx: 3.2, ry: 7.5, class: 'm-shine' }, all);
    const shineDot = el('circle', { r: 1.9, class: 'm-shine' }, all);
    const face = el('g', {}, all);
    const cheeks = [el('ellipse', { rx: 5, ry: 3.2, class: 'm-cheek' }, face), el('ellipse', { rx: 5, ry: 3.2, class: 'm-cheek' }, face)];
    const eyes = [0, 1].map(() => {
      const g = el('g', {}, face);
      const open = el('g', {}, g);
      el('ellipse', { rx: 4.3, ry: 5.6, class: 'm-ink' }, open);
      el('circle', { cx: 1.4, cy: -1.9, r: 1.5, class: 'm-spark' }, open);
      return { g, open, shut: el('path', { class: 'm-line' }, g), brow: el('path', { class: 'm-line thin' }, g) };
    });
    const mouth = el('path', { class: 'm-line' }, face);
    const gulp = el('ellipse', { class: 'm-ink' }, face);
    const extra = el('g', {}, svg);

    const s = {
      sq: spring(1, 230, 9.5),      // 위아래로 눌림(1이 평소)
      ln: spring(0, 170, 9),        // 옆으로 기울기
      tip: spring(0, 95, 5.2),      // 늦게 따라오는 꼭지
      lx: spring(0, 160, 22), ly: spring(0, 160, 22), // 눈길
      mo: spring(0, 420, 30),       // 입 벌림
      arm: spring(0, 260, 17),      // 손 내밀기
    };
    let y = 0, vy = 0, air = false;
    let blink = 0, squint = 0, waveAt = 0, breathing = 0, talkUntil = 0;
    let held = null, timers = [], bits = [], nextIdle = 0, clock = 0;

    /* ---------- 그리기 */

    function draw() {
      const h = HEIGHT * s.sq.x;
      const w = WIDTH / Math.sqrt(clamp(s.sq.x, 0.4, 1.8));
      const top = BASE - h;
      const bend = (px, py, extraBend = 0) => {
        const up = clamp((BASE - py) / h, 0, 1.1);
        return `${f(px + s.ln.x * up * up + extraBend)} ${f(py)}`;
      };
      const t = s.tip.x + 5;
      const d = [
        `M${bend(CX - 7, top + 9, t * 0.55)}`,
        `C${bend(CX - 5.5, top - 2, t)} ${bend(CX + 5, top - 3.5, t * 1.15)} ${bend(CX + 6.5, top + 3.5, t)}`,
        `C${bend(CX + 7.5, top + 8, t * 0.6)} ${bend(CX + 9, top + 9.5, t * 0.3)} ${bend(CX + 14, top + 12)}`,
        `C${bend(CX + w * 0.8, top + h * 0.25)} ${bend(CX + w, BASE - h * 0.56)} ${bend(CX + w, BASE - h * 0.36)}`,
        `C${bend(CX + w, BASE - h * 0.1)} ${bend(CX + w * 0.7, BASE)} ${bend(CX, BASE)}`,
        `C${bend(CX - w * 0.7, BASE)} ${bend(CX - w, BASE - h * 0.1)} ${bend(CX - w, BASE - h * 0.36)}`,
        `C${bend(CX - w, BASE - h * 0.62)} ${bend(CX - w * 0.68, top + h * 0.2)} ${bend(CX - 7, top + 9, t * 0.55)}Z`,
      ].join('');
      put(body, 'd', d);
      put(clipPath, 'd', d);
      put(all, 'transform', `translate(0 ${f(-y)})`);
      const far = clamp(1 - y / 60, 0.45, 1);
      put(shadow, 'rx', f(w * 0.72 * far)); put(shadow, 'ry', f(3.6 * far));
      put(glow, 'cx', f(CX + 6)); put(glow, 'cy', f(BASE - 3)); put(glow, 'rx', f(w * 0.95)); put(glow, 'ry', f(h * 0.26));

      const at = (dx, up) => { const py = BASE - h * up; const u = clamp((BASE - py) / h, 0, 1); return [CX + dx * (w / WIDTH) + s.ln.x * u * u, py]; };
      const [gx, gy] = at(-24, 0.63);
      put(shine, 'transform', `translate(${f(gx)} ${f(gy)}) rotate(${f(38 + s.ln.x * 0.5)})`);
      const [ox, oy] = at(-31, 0.475);
      put(shineDot, 'cx', f(ox)); put(shineDot, 'cy', f(oy));

      const lookX = s.lx.x * 5, lookY = s.ly.x * 3.5;
      const [fx, fy] = at(1, 0.4);
      put(face, 'transform', `translate(${f(fx + lookX)} ${f(fy + lookY)})`);
      const spread = 13.5 * (w / WIDTH);
      const closed = mood === 'sleep' || squint > 0;
      eyes.forEach((eye, i) => {
        const side = i ? 1 : -1;
        put(eye.g, 'transform', `translate(${f(side * spread * (1 - side * s.lx.x * 0.07))} 0)`);
        show(eye.open, closed ? 'none' : '');
        show(eye.shut, closed ? '' : 'none');
        put(eye.open, 'transform', `scale(1 ${f(clamp(1 - blink, 0.08, 1))})`);
        put(eye.shut, 'd', mood === 'sleep' && !squint ? 'M-4.6 0q4.600 3.800 9.200 0' : 'M-4.600 1.500q4.600-5.500 9.200 0');
        put(eye.brow, 'd', mood === 'worry' ? (i ? 'M-3-9.500l6.500 2.600' : 'M3-9.500l-6.500 2.600') : 'M0 0');
        show(eye.brow, mood === 'worry' ? '' : 'none');
        put(cheeks[i], 'cx', f(side * (spread + 8.500))); put(cheeks[i], 'cy', 8);
      });
      const open = clamp(s.mo.x, 0, 1);
      show(mouth, open > 0.12 ? 'none' : '');
      show(gulp, open > 0.12 ? '' : 'none');
      put(gulp, 'cy', f(5.500 + open * 2)); put(gulp, 'rx', f(2.600 + open * 3)); put(gulp, 'ry', f(1 + open * 5));
      put(mouth, 'd', { calm: 'M-3 4.500q3 3 6 0', happy: 'M-4 3.800q4 5.800 8 0', worry: 'M-2.800 7q2.800-2.600 5.600 0', think: 'M-.5 5.800h3.500', sleep: 'M-1.800 6q1.800 1.500 3.600 0' }[mood] || 'M-3 4.500q3 3 6 0');

      const wave = waveAt ? Math.sin((clock - waveAt) * 13) * 24 : 0;
      arms.forEach((arm, i) => {
        const side = i ? 1 : -1;
        const out = clamp(i ? s.arm.x : s.arm.x * 0.35, 0, 1.2);
        const [ax, ay] = at(side * (WIDTH - 5 + out * 9), i ? 0.3 + out * 0.13 : 0.26);
        put(arm, 'transform', `translate(${f(ax)} ${f(ay)}) rotate(${f(side * (i ? 38 + wave * out : 50))}) scale(${f(clamp(out, 0, 1))})`);
      });
      for (const bit of bits) {
        put(bit.node, 'transform', `translate(${f(bit.x)} ${f(bit.y)}) scale(${f(bit.grow ? clamp(bit.age * 6, 0, 1) : clamp(bit.life * 2.5, 0, 1))})`);
        put(bit.node, 'opacity', bit.solid ? 1 : f(clamp(bit.life * 3, 0, 1)));
      }
    }

    /* ---------- 시간 */

    function step(dt) {
      clock += dt;
      if (y > 0 || vy > 0) {
        air = true;
        vy -= 620 * dt; y += vy * dt;
        s.sq.t = held ? s.sq.t : 1 + clamp(Math.abs(vy) / 900, 0, 0.16);
        if (y <= 0) { y = 0; s.sq.v -= clamp(-vy / 26, 0, 8); s.sq.t = 1; vy = 0; air = false; }
      }
      const breath = breathing > 0 && !held && !air ? Math.sin(clock * (mood === 'sleep' ? 1.7 : 2.6)) * (mood === 'sleep' ? 0.035 : 0.02) : 0;
      const target = s.sq.t; s.sq.t += breath; pull(s.sq, dt); s.sq.t = target;
      s.sq.x = clamp(s.sq.x, 0.5, 1.5);
      pull(s.ln, dt);
      s.tip.t = -s.ln.v * 0.05 + s.ln.x * 0.35 - s.sq.v * 0.9;
      pull(s.tip, dt);
      s.tip.x = clamp(s.tip.x, -16, 16);
      for (const name of ['lx', 'ly', 'mo', 'arm']) pull(s[name], dt);
      if (talkUntil) {
        if (clock > talkUntil) { talkUntil = 0; s.mo.t = 0; } else s.mo.t = 0.28 + Math.abs(Math.sin(clock * 11)) * 0.4;
      }
      for (const bit of bits) { bit.age += dt; bit.life -= dt; bit.vy += bit.g * dt; bit.x += bit.vx * dt; bit.y += bit.vy * dt; }
      bits = bits.filter((bit) => { if (bit.life > 0) return true; bit.node.remove(); return false; });
    }
    const busy = () => held || air || y > 0 || waveAt || talkUntil || bits.length || breathing > 0 || Object.values(s).some((v) => !still(v));

    /* ---------- 행동 */

    // 화면에서 빠져도 끝까지 실행해야, 돌아왔을 때 하던 동작에 멈춰 있지 않아요.
    const later = (ms, run) => timers.push(setTimeout(() => { run(); if (svg.isConnected) wake(); }, ms));
    const stop = () => {
      timers.forEach(clearTimeout); timers = [];
      squint = 0; blink = 0; waveAt = 0; s.arm.t = 0; s.mo.t = 0; s.sq.t = 1; s.ln.t = 0;
    };
    const drops = (count) => {
      for (let i = 0; i < count; i += 1) {
        const side = i % 2 ? 1 : -1;
        bits.push({ node: el('circle', { r: 2 + (i % 3), class: 'm-bit' }, extra), x: CX + side * 22, y: BASE - 46 - y, vx: side * (38 + i * 13), vy: -95 - i * 16, g: 330, age: 0, life: 0.75 });
      }
    };
    const wink = () => { blink = 1; later(110, () => { blink = 0; }); };

    const actions = {
      poke() { s.sq.v -= 6; s.ln.v += (Math.random() < 0.5 ? -1 : 1) * 90; squint = 1; drops(3); later(520, () => { squint = 0; }); },
      hop(times = 1) {
        const jump = (n) => {
          s.sq.t = 0.74;
          later(130, () => { s.sq.t = 1.1; s.sq.v += 5; vy = 175; y = 0.01; });
          if (n > 1) later(760, () => jump(n - 1));
        };
        jump(times);
      },
      wave() { s.arm.t = 1; waveAt = clock || 0.001; s.ln.t = -9; squint = 1; later(1500, () => { s.arm.t = 0; waveAt = 0; s.ln.t = 0; squint = 0; }); },
      wiggle() { [-24, 24, -20, 14, 0].forEach((to, i) => later(i * 150, () => { s.ln.t = to; s.lx.t = to / 30; })); later(800, () => { s.lx.t = 0; }); },
      nod() { [0.86, 1.06, 0.88, 1].forEach((to, i) => later(i * 150, () => { s.sq.t = to; s.ly.t = to < 1 ? 0.8 : 0; })); },
      eat() {
        const coin = el('g', { class: 'm-coin' }, extra);
        el('circle', { r: 8, class: 'm-coin-edge' }, coin); el('circle', { r: 5.6, class: 'm-coin-face' }, coin); el('path', { d: 'M-2.800-1.800 -1.300 2.200 0-1 1.300 2.200 2.800-1.800', class: 'm-coin-mark' }, coin);
        const bit = { node: coin, x: CX, y: -14, vx: 0, vy: 26, g: 330, age: 0, life: 0.64, grow: true, solid: true };
        bits.push(bit);
        s.ly.t = -1.3; s.sq.t = 1.08;
        later(150, () => { s.mo.t = 1; });
        later(630, () => { s.mo.t = 0; s.ly.t = 0; s.sq.t = 1; s.sq.v -= 8; squint = 1; });
        later(860, () => { s.sq.v += 4; drops(2); });
        later(1150, () => { squint = 0; actions.hop(); });
      },
      look() { s.lx.t = Math.random() * 2 - 1; s.ly.t = Math.random() * 0.8 - 0.5; later(900, () => { s.lx.t = 0; s.ly.t = 0; }); },
      talk() { talkUntil = clock + 0.35; },
      shiver() { [13, -13, 13, -13, 8, 0].forEach((to, i) => later(i * 75, () => { s.ln.t = to; })); },
      hum() { s.lx.t = 0.7; s.ly.t = -0.9; s.ln.t = 11; later(850, () => { s.lx.t = -0.7; s.ln.t = -11; }); later(1700, () => { s.ln.t = 0; }); },
      snore() { s.sq.t = 1.07; bits.push({ node: el('circle', { r: 4.5, class: 'm-bubble' }, extra), x: CX + 22, y: BASE - 40, vx: 7, vy: -14, g: 0, age: 0, life: 1.5, grow: true }); later(900, () => { s.sq.t = 1; }); },
    };

    function idle() {
      const choices = { calm: ['blink', 'blink', 'look', 'squash', 'wiggle'], happy: ['blink', 'hop', 'look', 'squash', 'wiggle'], worry: ['blink', 'shiver', 'look'], think: ['hum', 'hum', 'blink'], sleep: ['snore'] }[mood] || ['blink'];
      const pick = choices[Math.floor(Math.random() * choices.length)];
      if (pick === 'blink') { wink(); if (Math.random() < 0.3) later(230, wink); } else if (pick === 'squash') s.sq.v -= 2.4; else actions[pick]();
    }

    /* ---------- 바깥에서 쓰는 것 */

    const me = {
      node: svg, quiet,
      get size() { return size; },
      get mood() { return mood; },
      setMood(next) { if (next !== mood) { mood = next; if (!reduced()) s.sq.v -= 3; draw(); wake(); } },
      setSize(next) { size = next; svg.setAttribute('width', next); svg.setAttribute('height', next); },
      act(name, value) {
        if (reduced() || !actions[name]) return;
        if (name === 'talk') { actions.talk(); wake(); return; }
        stop(); actions[name](value); wake();
      },
      glance(x, y2) {
        if (held || mood === 'sleep' || reduced()) return;
        const box = svg.getBoundingClientRect();
        if (!box.width) return;
        s.lx.t = clamp((x - box.left - box.width / 2) / 160, -1, 1); s.ly.t = clamp((y2 - box.top - box.height * 0.6) / 200, -1, 1);
        clearTimeout(me.back); me.back = setTimeout(() => { s.lx.t = 0; s.ly.t = 0; wake(); }, 1100);
        wake();
      },
      tick(dt, now) {
        breathing = now - lastTouch < AWAKE || mood === 'think' ? 1 : 0;
        if (nextIdle && now > nextIdle && !held && !timers.length) idle();
        if (!nextIdle || now > nextIdle) nextIdle = now + (mood === 'think' ? 1900 : 2400) + Math.random() * 2600;
        for (let left = Math.min(dt, 0.05); left > 0; left -= 0.008) step(Math.min(left, 0.008));
        if (timers.length && !busy()) timers = [];
        draw();
        return busy();
      },
      letGo() { if (held) { held = null; stop(); } },
      idleNow(now) { nextIdle = now - 1; },
    };

    if (!quiet) {
      svg.classList.add('playful');
      const move = (event) => {
        if (!held) return;
        const k = 100 / Math.max(size, 1);
        s.ln.t = clamp((event.clientX - held.x) * k * 0.55, -30, 30);
        s.sq.t = clamp(0.8 - (event.clientY - held.y) * k * 0.006, 0.6, 1.4);
      };
      const release = () => {
        if (!held) return;
        const pulled = Math.abs(s.ln.t) > 6 || Math.abs(s.sq.t - 0.8) > 0.08;
        const quick = performance.now() - held.at < 260;
        held = null; s.sq.t = 1; s.ln.t = 0;
        if (pulled) { s.sq.v += 2; squint = 0; } else if (quick) { me.act(['poke', 'poke', 'hop', 'wiggle', 'wave'][me.taps = ((me.taps ?? -1) + 1) % 5]); } else { squint = 0; s.sq.v += 5; drops(2); }
        wake();
      };
      svg.addEventListener('pointerdown', (event) => {
        if (reduced()) return;
        stop();
        held = { x: event.clientX, y: event.clientY, at: performance.now() };
        s.sq.t = 0.8; squint = mood === 'sleep' ? 0 : 1;
        svg.setPointerCapture?.(event.pointerId);
        wake();
      });
      svg.addEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) svg.addEventListener(name, release);
    }
    draw();
    return me;
  }

  /* ------------------------------------------------------------ 한 시계로 모두 움직이기 */

  const live = new Set();
  const slots = new Map();
  let frame = 0, last = 0, nap = 0;

  function wake() {
    if (frame || reduced() || root.document?.hidden) return;
    clearTimeout(nap); nap = 0;
    last = 0;
    frame = requestAnimationFrame(loop);
  }
  function loop(now) {
    frame = 0;
    const dt = last ? (now - last) / 1000 : 0.016;
    last = now;
    let moving = false, seen = 0;
    for (const one of live) {
      if (!one.node.isConnected) { one.letGo(); if (!one.slot) live.delete(one); continue; }
      seen += 1;
      if (one.tick(dt, now)) moving = true;
    }
    if (document.hidden || !seen) return;
    if (moving) frame = requestAnimationFrame(loop);
    // 다 멈췄으면 잠깐 쉬었다가 눈을 깜빡이거나 두리번거려요.
    else nap = setTimeout(() => { nap = 0; const at = performance.now(); for (const one of live) if (one.node.isConnected) one.idleNow(at); wake(); }, 3200 + Math.random() * 3000);
  }

  function get(mood = 'calm', size = 64, { slot, quiet = false } = {}) {
    let one = slot && slots.get(slot);
    if (one) { one.setMood(mood); if (one.size !== size) one.setSize(size); }
    else {
      one = create(mood, size, { quiet });
      if (slot) { one.slot = slot; slots.set(slot, one); }
      if (!quiet) live.add(one);
    }
    // 화면에 붙은 다음에 움직이기 시작해요.
    if (!quiet) requestAnimationFrame(wake);
    return one.node;
  }
  /** 화면에 그 방울이가 있을 때만 행동해요. */
  function act(slot, name, value) {
    const one = slots.get(slot);
    if (one?.node.isConnected) { lastTouch = performance.now(); one.act(name, value); }
  }

  if (root.document) {
    document.addEventListener('pointerdown', (event) => {
      lastTouch = performance.now();
      let here = false;
      for (const one of live) {
        if (!one.node.isConnected) continue;
        here = true;
        if (!one.node.contains(event.target)) one.glance(event.clientX, event.clientY);
      }
      if (here) wake();
    }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastTouch = performance.now(); wake(); } });
  }

  root.Mascot = { get, act };
})(globalThis);
