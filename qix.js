// Easter egg: Qix (Taito, 1981) on the profile picture.
// The play button puts the photo on top of a drawing; every area you fence off uncovers a part of it.
(() => {
  const box = document.querySelector('.photo'), photo = box.querySelector('.a'), button = document.querySelector('.play-button');
  const FREE = 0, LINE = 1, TRAIL = 2, DONE = 3;
  const W = 137, S = 5, PAD = 3;    // grid width in cells, pixels per cell, cells the canvas sticks out of the picture
  const GOAL = 75, REACH = 34;      // % to clear, longest Qix line in cells
  const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const TOUCH = matchMedia('(pointer:coarse)').matches;

  // Lines live on even coordinates, so two of them never touch and there is always a cell of area in between.
  let H, grid, total, claimed;
  let canvas, ctx, hud, cover = document.createElement('canvas'), ghost = document.createElement('canvas'), fade = 0;
  let mode = '', paused, raf, last, lag, ticks, ended = 0;
  let me, trail, fuse, still, safe, qix, sparx;
  let level = 1, lives = 3, score = 0, best = 0;
  let held = [], tapped = null, anchor = null;
  try { best = +localStorage.qix || 0; } catch (e) {}

  const at = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? DONE : grid[y * W + x];

  /* ---- board ---- */
  function board() {
    const r = box.getBoundingClientRect();
    H = Math.round(r.height / r.width * W / 2) * 2 + 1;
    for (const c of [cover, ghost]) { c.width = W * S; c.height = H * S; }
    canvas.width = (W + 2 * PAD) * S; canvas.height = (H + 2 * PAD) * S;
    canvas.style.cssText = `left:${-100 * PAD / W}%;top:${-100 * PAD / H}%;width:${100 + 200 * PAD / W}%;height:${100 + 200 * PAD / H}%`;
    grid = new Uint8Array(W * H);
    for (let i = 0; i < grid.length; i++) {
      const x = i % W, y = (i - x) / W;
      if (!x || !y || x === W - 1 || y === H - 1) grid[i] = LINE;
    }
    total = (W - 2) * (H - 2);
    claimed = ticks = fade = 0;
    const x = W / 2, y = H * .4;
    qix = { p: [x - 8, y, x + 8, y], v: [], past: [] };
    kick();
  }

  function paint() {
    const c = cover.getContext('2d'), w = W * S, h = H * S;
    const k = Math.max(w / photo.naturalWidth, h / photo.naturalHeight), pw = photo.naturalWidth * k;
    c.clearRect(0, 0, w, h);
    c.drawImage(photo, (w - pw) / 2, 0, pw, photo.naturalHeight * k);
    c.fillStyle = '#000';
    grid.forEach((g, i) => {
      if (g !== DONE && g !== LINE) return;
      c[g === DONE ? 'clearRect' : 'fillRect'](i % W * S, Math.floor(i / W) * S, S, S);
    });
  }

  // The trail reached a line: everything the Qix cannot get to is claimed.
  function claim() {
    for (const i of trail) grid[i] = LINE;
    trail = []; fuse = 0; safe = 30;
    const seen = new Uint8Array(grid.length), todo = [Math.floor(qix.p[1]) * W + Math.floor(qix.p[0])];
    let left = 0;
    seen[todo[0]] = 1;
    while (todo.length) {
      const i = todo.pop();
      left++;
      for (const j of [i - 1, i + 1, i - W, i + W]) if (!seen[j] && grid[j] === FREE) { seen[j] = 1; todo.push(j); }
    }
    grid.forEach((g, i) => { if (g === FREE && !seen[i]) grid[i] = DONE; });
    // lines that no longer border free area disappear
    grid.forEach((g, i) => {
      if (g !== LINE) return;
      const x = i % W, y = (i - x) / W;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (at(x + a, y + b) === FREE) return;
      grid[i] = DONE;
    });
    for (const s of sparx) if (at(s.x, s.y) !== LINE) snap(s);
    const before = Math.floor(claimed);
    claimed = 100 * (1 - left / total);
    score += Math.floor(claimed) - before;
    const g = ghost.getContext('2d');
    g.clearRect(0, 0, ghost.width, ghost.height);
    g.drawImage(cover, 0, 0);
    fade = 1;
    if (claimed >= GOAL) { grid.fill(DONE); level++; end('next: level ' + level); }
    paint();
  }

  function snap(s) {
    let d = Infinity, to = 0;
    grid.forEach((g, i) => {
      const x = i % W, e = Math.abs(x - s.x) + Math.abs((i - x) / W - s.y);
      if (g === LINE && e < d) { d = e; to = i; }
    });
    s.x = s.px = to % W; s.y = s.py = Math.floor(to / W);
  }

  /* ---- actors ---- */
  function walk() {
    if (me.x % 2 === 0 && me.y % 2 === 0) {
      me.d = null;
      for (const d of tapped ? [tapped, ...held] : held) {
        const mid = at(me.x + d[0], me.y + d[1]), node = at(me.x + 2 * d[0], me.y + 2 * d[1]);
        if (mid === LINE || mid === FREE && node !== TRAIL) { me.d = d; break; }
      }
      tapped = null;
    }
    if (!me.d) { // standing still on an open line lights the fuse
      if (trail.length && ++still > 30 && ++fuse >= trail.length) die();
      return;
    }
    still = 0;
    if (!trail.length) me.from = [me.x, me.y];
    me.x += me.d[0]; me.y += me.d[1];
    const i = me.y * W + me.x;
    if (grid[i] === FREE) { grid[i] = TRAIL; trail.push(i); }
    else if (trail.length) claim();
  }

  function kick() {
    const speed = Math.min(.5 + .08 * level, .95);
    for (let i = 0; i < 4; i += 2) {
      const a = Math.random() * 2 * Math.PI;
      qix.v[i] = speed * Math.cos(a); qix.v[i + 1] = speed * Math.sin(a);
    }
  }

  // What is under a line: DONE if it leaves the free area, TRAIL if it cuts the player's trail, else FREE.
  // Samples are half a cell apart, so it can never slip through a wall.
  function probe([x, y, X, Y]) {
    const len = Math.hypot(X - x, Y - y), n = Math.ceil(len * 2) || 1;
    if (len > REACH) return DONE;
    let hit = FREE;
    for (let i = 0; i <= n; i++) {
      const g = at(Math.floor(x + (X - x) * i / n), Math.floor(y + (Y - y) * i / n));
      if (g === TRAIL) hit = TRAIL; else if (g !== FREE) return DONE;
    }
    return hit;
  }

  function roam() {
    let hit = DONE;
    for (let n = 0; n < 12 && hit === DONE; n++) {
      const to = qix.p.map((c, i) => c + qix.v[i]);
      hit = probe(to);
      if (hit === DONE) kick(); else qix.p = to;
    }
    if (hit === DONE) { // cornered: curl up
      const [x, y, X, Y] = qix.p;
      qix.p = [x, y, X + (x - X) * .2, Y + (y - Y) * .2];
    }
    if (Math.random() < .02) kick();
    if (ticks % 3 === 0) { qix.past.unshift(qix.p); qix.past.length = Math.min(qix.past.length, 9); }
    if (hit === TRAIL && mode === 'play') die();
  }

  function patrol(s) {
    s.t += Math.min(.4 + .06 * level, .9);
    if (s.t < 1) return;
    s.t--;
    const next = Object.values(DIRS).map(d => [s.x + d[0], s.y + d[1]])
      .filter(([x, y]) => at(x, y) === LINE && (x !== s.px || y !== s.py));
    const [x, y] = next.length ? next[Math.floor(Math.random() * next.length)] : [s.px, s.py];
    s.px = s.x; s.py = s.y; s.x = x; s.y = y;
  }

  /* ---- game ---- */
  function setup() {
    if (mode !== 'over' || !lives) { level = 1; lives = 3; score = 0; }
    board(); paint();
    const mid = (W - 1) / 2;
    me = { x: mid, y: H - 1, d: null };
    sparx = [-1, 1].map(d => ({ x: mid, y: 0, px: mid - d, py: 0, t: 0 }));
    trail = []; fuse = still = safe = 0;
  }

  function die() {
    for (const i of trail) grid[i] = FREE;
    if (trail.length) [me.x, me.y] = me.from;
    trail = []; fuse = still = 0; safe = 90; me.d = null;
    if (!--lives) end('game over');
  }

  function end(why) {
    mode = 'over'; ended = performance.now();
    held = []; tapped = anchor = null;
    if (score > best) { best = score; try { localStorage.qix = best; } catch (e) {} }
    say(why, 'score ' + score, 'hi ' + best, '×');
  }

  function tick() {
    ticks++;
    if (mode !== 'play') return roam();
    if (safe) safe--;
    walk();
    if (mode === 'play') roam();
    if (mode !== 'play') return;
    sparx.forEach(patrol);
    if (!safe && !trail.length && sparx.some(s => Math.abs(s.x - me.x) + Math.abs(s.y - me.y) < 2)) die();
  }

  function draw() {
    ctx.setTransform(S, 0, 0, S, PAD * S, PAD * S);
    ctx.clearRect(-PAD, -PAD, W + 2 * PAD, H + 2 * PAD);
    ctx.drawImage(cover, 0, 0, W, H);
    if ((fade -= .05) > 0) { ctx.globalAlpha = fade; ctx.drawImage(ghost, 0, 0, W, H); ctx.globalAlpha = 1; }
    if (mode === 'over') return;
    ctx.lineCap = 'round';
    qix.past.forEach(([x, y, X, Y], i) => {
      ctx.strokeStyle = `hsl(${(ticks * 2 + i * 25) % 360} 95% 55% / ${1 - i / 10})`;
      ctx.lineWidth = .8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(X, Y); ctx.stroke();
    });
    trail.forEach((i, n) => {
      ctx.fillStyle = n < fuse ? '#f40' : '#1b8ae4';
      ctx.fillRect(i % W, Math.floor(i / W), 1, 1);
    });
    for (const s of sparx) dot(s, ticks % 8 < 4 ? '#f40' : '#fc0', 1.8);
    if (!safe || ticks % 12 < 8) dot(me, '#1b8ae4', 2.4);
  }

  function dot(o, color, r) { // a diamond, like the original marker
    const x = o.x + .5, y = o.y + .5;
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = .6; ctx.stroke();
  }

  function say(...parts) {
    const text = parts.join('\n');
    if (hud.dataset.t === text) return;
    hud.dataset.t = text;
    hud.replaceChildren(...parts.map(p => Object.assign(document.createElement('span'), { textContent: p })));
  }

  function run() { cancelAnimationFrame(raf); last = performance.now(); lag = 0; raf = requestAnimationFrame(frame); }

  function frame(now) {
    lag = Math.min(lag + now - last, 100); last = now;
    for (; lag >= 1000 / 60; lag -= 1000 / 60) tick();
    if (mode === 'play') say(`${Math.floor(claimed)}/${GOAL}%`, '♥'.repeat(lives), 'hi ' + Math.max(best, score), '×');
    draw();
    if (mode === 'over' && fade <= 0) return;
    raf = requestAnimationFrame(frame);
  }

  function pause() {
    held = []; tapped = anchor = null;
    if (mode !== 'play' || paused) return;
    paused = true; cancelAnimationFrame(raf);
    say('paused', '×');
  }

  /* ---- opening, closing and input ---- */
  function open() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    ctx = canvas.getContext('2d');
    canvas.onpointerdown = e => { anchor = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = drag;
    canvas.onpointerup = canvas.onpointercancel = () => { anchor = null; held = []; };
    hud = document.createElement('p');
    hud.className = 'hud';
    hud.setAttribute('aria-hidden', 'true');
    hud.onclick = e => { if (e.target.textContent === '×') close(); };
    box.append(canvas, hud);
    box.classList.add('play'); // on phones this enlarges the picture, so measure after it
    button.setAttribute('aria-pressed', 'true');
    setup();
    mode = 'ready';
    say(TOUCH ? 'swipe to start' : 'arrow keys to start', '×');
    box.focus({ preventScroll: true });
    if (TOUCH) box.scrollIntoView({ block: 'center' });
    run();
  }

  function close() {
    cancelAnimationFrame(raf);
    canvas.remove(); hud.remove(); canvas = null;
    mode = ''; held = []; tapped = anchor = null;
    box.classList.remove('play');
    button.setAttribute('aria-pressed', 'false');
    button.focus({ preventScroll: true });
  }

  // A direction was given: begin, resume or just steer.
  function go() {
    if (mode === 'over') {
      if (performance.now() - ended < 600) return false;
      setup();
    } else if (mode === 'play' && !paused) return true;
    if (mode !== 'play') safe = 60;
    mode = 'play'; paused = false;
    run();
    return true;
  }

  function drag(e) { // moves while the finger is down, stops when it lifts
    if (!anchor) return;
    const dx = e.clientX - anchor[0], dy = e.clientY - anchor[1];
    if (Math.hypot(dx, dy) < 10 || !go()) return;
    held = [Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]];
    anchor = [e.clientX, e.clientY];
  }

  // The photo covers the drawing, so it has to be there before the board opens.
  button.addEventListener('click', () => canvas ? close() : photo.decode().then(open));
  box.addEventListener('keydown', e => {
    if (!canvas || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') return close();
    const d = DIRS[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.repeat || !go()) return;
    tapped = d;
    held = [d, ...held.filter(h => h !== d)];
  });
  box.addEventListener('keyup', e => { held = held.filter(h => h !== DIRS[e.key]); });
  box.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
})();
