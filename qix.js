// Easter egg: Qix (Taito, 1981) on the profile picture.
// The play button puts the photo on top of a drawing; every area you fence off uncovers a part of it.
(() => {
  const box = document.querySelector('.photo'), photo = box.querySelector('.a'), prize = box.querySelector('.b'), button = document.querySelector('.play-button');
  const FREE = 0, LINE = 1, TRAIL = 2, DONE = 3;
  const W = 137, S = 5, PAD = 6;    // grid width in cells, pixels per cell, cells the canvas sticks out of the picture
  const GOAL = 80, R = 8;           // % to clear, radius of the boss in cells
  const LEVELS = [                  // the picture the boss guards, its speed in cells per tick
    ['prof-alt', .5], ['game/2', .8], ['game/3', 1.1], ['game/4', 1.4], ['game/5', 2.2]
  ];
  const LAST = LEVELS.length;       // the last level is meant to be cruel: a hunting boss and twice the minions
  const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const TOUCH = matchMedia('(pointer:coarse)').matches;

  // Lines live on even coordinates, so two of them never touch and there is always a cell of area in between.
  let H, grid, total, claimed;
  let canvas, ctx, hud, cover = document.createElement('canvas'), ghost = document.createElement('canvas'), fade = 0;
  let mode = '', paused, raf, last, lag, ticks, ended = 0;
  let me, trail, fuse, still, safe, bosses, boss, sparx, born; // born counts the minions of this level, dead ones too; boss is the one of the bosses that is being moved or drawn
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
    bosses = [{ x: W / 2, y: H * .4, a: Math.random() * 2 * Math.PI }];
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

  // The trail reached a line: everything no boss can get to is claimed.
  function claim() {
    for (const i of trail) grid[i] = LINE;
    trail = []; fuse = 0; safe = Math.max(safe, 60);
    const seen = new Uint8Array(grid.length), todo = [...new Set(bosses.map(b => Math.floor(b.y) * W + Math.floor(b.x)))];
    let left = 0;
    for (const i of todo) seen[i] = 1;
    while (todo.length) {
      const i = todo.pop();
      left++;
      for (const j of [i - 1, i + 1, i - W, i + W]) if (!seen[j] && grid[j] === FREE) { seen[j] = 1; todo.push(j); }
    }
    grid.forEach((g, i) => { if (g === FREE && !seen[i]) grid[i] = DONE; });
    tidy();
    // with several bosses an area can end up out of the player's reach: it is claimed too, and its boss joins another one
    if (bosses.length > 1) {
      const near = new Uint8Array(grid.length), walk = [me.y * W + me.x], cell = b => Math.floor(b.y) * W + Math.floor(b.x);
      near[walk[0]] = 1; left = 0;
      while (walk.length) {
        const i = walk.pop(), x = i % W, y = (i - x) / W;
        if (grid[i] === FREE) left++;
        for (const [a, b] of Object.values(DIRS)) {
          const j = i + a + b * W;
          if (at(x + a, y + b) !== DONE && !near[j]) { near[j] = 1; walk.push(j); }
        }
      }
      const host = bosses.find(b => near[cell(b)]);
      for (const b of bosses) if (!near[cell(b)]) Object.assign(b, { x: host.x, y: host.y, a: host.a + Math.PI });
      grid.forEach((g, i) => { if (!near[i]) grid[i] = DONE; });
      tidy();
    }
    sparx = sparx.filter(s => at(s.x, s.y) === LINE); // minions on a line that is gone are dead until the next level
    const before = Math.floor(claimed);
    claimed = 100 * (1 - left / total);
    score += Math.floor(claimed) - before;
    const g = ghost.getContext('2d');
    g.clearRect(0, 0, ghost.width, ghost.height);
    g.drawImage(cover, 0, 0);
    fade = 1;
    if (claimed >= GOAL) {
      grid.fill(DONE);
      if (level === LAST) { lives = 0; end('you won!'); } else { level++; end(); }
    }
    // on the last level the boss splits in two at 30% and again at 60%
    if (level === LAST && mode === 'play') while (bosses.length < 1 + (claimed >= 30) + (claimed >= 60)) bosses.push({ ...bosses[0], a: bosses[0].a + Math.PI });
    // level 4 sends in one more minion at 20, 40, 60 and 70%
    if (level === 4 && mode === 'play') while (born < 2 + [20, 40, 60, 70].filter(p => claimed >= p).length) spawn();
    paint();
  }

  // Lines that no longer border free area disappear.
  function tidy() {
    grid.forEach((g, i) => {
      if (g !== LINE) return;
      const x = i % W, y = (i - x) / W;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (at(x + a, y + b) === FREE) return;
      grid[i] = DONE;
    });
  }

  // A new minion on a random line, at least 25 cells from the player or else as far away as possible.
  function spawn() {
    const spots = [];
    grid.forEach((g, i) => { if (g === LINE) spots.push([Math.abs(i % W - me.x) + Math.abs(Math.floor(i / W) - me.y), i]); });
    const far = spots.filter(([gap]) => gap >= 25);
    const i = far.length ? far[Math.floor(Math.random() * far.length)][1] : spots.sort((a, b) => b[0] - a[0])[0][1];
    const x = i % W, y = Math.floor(i / W);
    sparx.push({ x, y, px: x, py: y, t: 0, n: born++ });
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
    if (!me.d) { // standing still on an open line for 1.5 s lights the fuse, which burns at a third of your speed
      if (trail.length && ++still > 90 && (fuse += 1 / 3) >= trail.length) die();
      return;
    }
    still = 0;
    if (!trail.length) me.from = [me.x, me.y];
    me.x += me.d[0]; me.y += me.d[1];
    const i = me.y * W + me.x;
    if (grid[i] === FREE) {
      grid[i] = TRAIL; trail.push(i);
      if (bosses.some(b => under(b.x, b.y) === TRAIL)) die();
    } else if (trail.length) claim();
  }

  // What the boss would stand on: DONE if it does not fit there, TRAIL if it cuts the player's trail, else FREE.
  function under(x, y) {
    let hit = FREE;
    for (let j = Math.floor(y - R); j <= y + R; j++) for (let i = Math.floor(x - R); i <= x + R; i++) {
      if (Math.hypot(i + .5 - x, j + .5 - y) > R) continue;
      const g = at(i, j);
      if (g === TRAIL) hit = TRAIL; else if (g !== FREE) return DONE;
    }
    return hit;
  }

  function roam() {
    const speed = LEVELS[level - 1][1];
    let a = boss.a + (Math.random() - .5) * .3;
    if (level === LAST && mode === 'play' && trail.length) a += .02 * Math.sin(Math.atan2(me.y - boss.y, me.x - boss.x) - a);
    const any = () => Math.random() * 2 * Math.PI;
    for (const b of [a, Math.PI - a, -a, a + Math.PI, any(), any(), any(), any()]) { // go on, bounce or turn
      const x = boss.x + speed * Math.cos(b), y = boss.y + speed * Math.sin(b), hit = under(x, y);
      if (hit === DONE) continue;
      Object.assign(boss, { x, y, a: b });
      if (hit === TRAIL && mode === 'play') die();
      return;
    }
  }

  function prowl() { for (boss of bosses) if (mode !== 'over') roam(); }

  function patrol(s) {
    s.t += level === LAST ? .7 : .4 + .06 * level;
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
    const file = n => `/img/${LEVELS[n - 1][0]}.webp`;
    if (!prize.src.endsWith(file(level))) prize.src = file(level);
    if (level < LAST) new Image().src = file(level + 1); // have the next picture ready
    board(); paint();
    const mid = (W - 1) / 2;
    me = { x: mid, y: H - 1, d: null };
    sparx = [-1, 1].map(d => ({ x: mid, y: 0, px: mid - d, py: 0, t: 0 }));
    if (level === LAST) for (const x of [0, W - 1]) sparx.push({ x, y: 80, px: x, py: 81, t: 0 });
    sparx.forEach((s, n) => { s.n = n; }); // which one it is, for its looks
    born = sparx.length;
    trail = []; fuse = still = safe = 0;
  }

  function die() {
    for (const i of trail) grid[i] = FREE;
    if (trail.length) { [me.x, me.y] = me.from; me.d = null; } // on a line, keep walking to the next node: only there can you turn
    trail = []; fuse = still = 0; safe = 90;
    held = []; tapped = null; // a key still held down must not walk straight back into the boss
    if (!--lives) end('game over');
  }

  function end(why) {
    mode = 'over'; ended = performance.now();
    held = []; tapped = anchor = null;
    if (score > best) { best = score; try { localStorage.qix = best; } catch (e) {} }
    say(...why ? [why] : [], 'score ' + score, 'hi ' + best, '×');
  }

  function tick() {
    ticks++;
    if (mode !== 'play') return prowl();
    if (safe) safe--;
    walk();
    if (mode === 'play') prowl();
    if (mode !== 'play') return;
    sparx.forEach(patrol);
    if (!safe && !trail.length && sparx.some(s => Math.abs(s.x - me.x) + Math.abs(s.y - me.y) < 3)) die();
  }

  function draw() {
    ctx.setTransform(S, 0, 0, S, PAD * S, PAD * S);
    ctx.clearRect(-PAD, -PAD, W + 2 * PAD, H + 2 * PAD);
    ctx.drawImage(cover, 0, 0, W, H);
    if ((fade -= .05) > 0) { ctx.globalAlpha = fade; ctx.drawImage(ghost, 0, 0, W, H); ctx.globalAlpha = 1; }
    if (mode === 'over') return;
    trail.forEach((i, n) => {
      ctx.fillStyle = n < fuse ? '#f40' : '#1b8ae4';
      ctx.fillRect(i % W, Math.floor(i / W), 1, 1);
    });
    for (boss of bosses) portrait();
    for (const s of sparx) minion(s, s.n);
    if (!safe || ticks % 12 < 8) dot(me, '#1b8ae4', 2.4);
  }

  /* ---- characters: SVG paths in cells around the origin, bosses about 17 cells wide, minions about 7 ---- */
  function ink(color, d, line) {
    const p = new Path2D(d);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (line) { ctx.lineWidth = line; ctx.stroke(p); } else ctx.fill(p);
  }
  function disc(color, x, y, r) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  function both(f) { f(); ctx.scale(-1, 1); f(); ctx.scale(-1, 1); } // mirrored halves
  function glow(x, y, r, ...stops) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach(([at, c]) => g.addColorStop(at, c));
    disc(g, x, y, r);
  }

  function minion(s, n) {
    ctx.save();
    ctx.translate(s.x + .5, s.y + .5);
    ctx.lineJoin = ctx.lineCap = 'round';
    if (level === 2 || level === 3) ctx.rotate(Math.atan2(s.y - s.py, s.x - s.px)); // these face where they go
    [() => { // level 1
      ctx.rotate(Math.sin(ticks / 12 + n * 2) * .2);
      const cube = 'M-2.8 -2.8H2.8V2.8H-2.8Z';
      ink('#2b2118', cube, 1); ink('#a3815a', cube);
      ink('#7f99a8', 'M-2.8 -2.8H.6L-.6 -1.2L-2.8 -1.6Z'); ink('#6b5138', 'M.6 -2.8H2.8V-.6L.2 -1.4Z');
      ink('#c9b28c', 'M-2.8 -.6L-.4 -.2L-1.4 1.2L-2.8 .8Z'); ink('#b8472f', 'M.8 -.4L2.8 .4V1.4L.4 1Z');
      ink('#6f8f5a', 'M-2.8 1.8L-.8 1.6L.2 2.8H-2.8Z'); ink('#d9dde0', 'M1.2 1.9L2.4 2L2 2.8H1Z');
      ink('#3a2c1f', 'M-2.8 -1.2L-.4 -.8L.8 -1.2L2.8 -.2M-1.4 1.4L.2 .4L.4 1.6L2.8 1.8', .3);
    }, () => { // level 2
      const snip = Math.abs(Math.sin(ticks / 10 + n)) * .55;
      for (const side of [1, -1]) {
        ctx.save();
        ctx.scale(1, side); ctx.translate(.4, 2); ctx.rotate(snip);
        const claw = 'M0 0C1.6 1.6 4 1.2 5 -1.8C3.6 -.6 2 -.4 1 -1Z';
        ink('#222', claw, 1); ink('#c3cace', claw);
        ctx.restore();
      }
      disc('#222', -1, 0, 3.3); disc('#eef1f2', -1, 0, 2.8); disc('#111', -.6, 0, 1.8);
      glow(-.6, 0, 1.7, [0, '#fff2a0'], [.3, '#ff3a1a'], [1, 'rgba(120,0,0,0)']);
    }, () => { // level 3
      const scan = Math.sin(ticks / 9 + n * 2) * .3, thrust = Math.sin(ticks / 2 + n * 3) * .35;
      ctx.save(); ctx.translate(2.5, 0); ctx.rotate(scan);
      const beam = ctx.createLinearGradient(0, 0, 3.6, 0);
      beam.addColorStop(0, 'rgba(255,42,24,.72)'); beam.addColorStop(1, 'rgba(255,42,24,0)');
      ink(beam, 'M0 -.35L3.6 -1.8V1.8L0 .35Z');
      ctx.restore();
      for (const side of [1, -1]) {
        ctx.save(); ctx.scale(1, side);
        glow(-2.7, 2.75, 1.45 + thrust * .2, [0, '#fff'], [.35, '#5ce1ff'], [.72, 'rgba(30,130,255,.5)'], [1, 'rgba(20,80,255,0)']);
        ink('#a8f4ff', `M-2.4 2.4L${-4.2 - thrust} 2.75L-2.4 3.1Z`);
        const wing = 'M1.1 .7L-.6 2.5H-2L-.7 .7Z', pod = 'M-2.6 2.2H.4L.9 2.75L.4 3.3H-2.6Z';
        ink('#15191f', wing, .95); ink('#7c8896', wing);
        ink('#dce5ee', 'M.8 .9L-.6 2.3', .35);
        ink('#15191f', pod, .95); ink('#9aa6b4', pod);
        ink('#e6eef6', 'M-2.3 2.45H.2', .35);
        ctx.restore();
      }
      const hull = 'M-3.3 -.5L-1.4 -1.15L1.8 -1L3.3 0L1.8 1L-1.4 1.15L-3.3 .5Z';
      ink('#15191f', hull, 1); ink('#a6b2c0', hull);
      ink('#56616f', 'M-3.2 .05H3.2L1.8 1L-1.4 1.15L-3.3 .5Z');
      ink('#eef5fc', 'M-2.7 -.38L1.6 -.52', .42);
      disc('#111', 2.2, 0, .82);
      glow(2.2, 0, 1.4, [0, '#fff4ea'], [.28, '#ff2a18'], [1, 'rgba(200,0,0,0)']);
    }, () => { // level 4
      n %= 2;
      ctx.rotate((s.x + s.y) / 5 * (n ? -1 : 1));
      disc('#3a2a00', 0, 0, 3.7); disc(n ? '#ffb52e' : '#ffd83a', 0, 0, 3.2);
      if (n) {
        disc('#fff', -1.2, -.8, 1.1); disc('#fff', 1.3, -.8, .8); disc('#3a2a00', -1, -.7, .4); disc('#3a2a00', 1.2, -.9, .3);
        ink('#3a2a00', 'M-2 .8L-1.2 1.5L-.4 .9L.4 1.6L1.2 .9L2 1.3', .5);
      } else {
        disc('#3a2a00', -1.1, -.9, .55); disc('#3a2a00', 1.1, -.9, .55);
        ink('#3a2a00', 'M-1.9 .6C-1 2.3 1 2.3 1.9 .6', .6);
      }
    }, () => { // level 5
      const step = Math.sin(ticks / 4 + n * 2);
      if (s.x < s.px) ctx.scale(-1, 1);
      const limbs = `M-.7 1.3L${-.9 + step * 1.4} 3.9M.5 1.3L${.8 - step * 1.4} 3.9M.6 -.5L${3.2 + step * .4} ${-.9 - step * .5}M.4 .1L${3 - step * .4} ${.6 + step * .3}`;
      ink('#0b1018', limbs, 1.45); ink('#4f6478', limbs, .72);
      ink('#4ce2ff', `M.8 -.5L${2.4 + step * .2} ${-.75 - step * .3}M-.7 1.7L${-.8 + step * .7} 3`, .26);
      const body = 'M-1.6 -1.1L1.2 -.9L.7 1.6L-1 1.5Z';
      ink('#0b1018', body, 1); ink('#566c82', body);
      ink('#24303e', 'M-1.3 -.8H-.3V1.3H-.9Z');
      ink('#52e8ff', 'M-.8 -.5L.8 -.3M-.6 .2L.6 .4M-.5 .9L.4 1', .32); // glowing ribcage circuitry
      const head = 'M-.7 -3.4C.3 -4.1 1.7 -3.7 1.9 -2.5L1.6 -1.5L1.9 -1.1L.8 -.8L-.4 -1.4L-1 -2.3Z';
      ink('#0b1018', head, 1); ink('#627a92', head);
      ink('#0b1018', 'M.8 -1.5L1.7 -1.6L1.5 -1.1Z'); // screaming jaw
      ink('#4ce4ff', 'M-.5 -2.9C0 -3.4 .7 -3.4 1.1 -3.1', .26); // scalp implant line
      glow(1.15, -2.4, 1.15, [0, '#fff'], [.28, '#4ce4ff'], [.65, 'rgba(20,160,255,.5)'], [1, 'rgba(0,120,255,0)']);
      disc('#fff', 1.15, -2.4, .28);
    }][level - 1]();
    ctx.restore();
  }

  function portrait() {
    const beat = Math.sin(ticks / 9);
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.lineJoin = ctx.lineCap = 'round';
    [() => { // level 1
      ctx.rotate(beat * .05);
      const eye = 'M-.3 -6.6C-1 -9 -6.4 -9.6 -7.6 -6.6C-8.2 -4.4 -6.6 -3.2 -4.4 -3.4C-2 -3.6 -.3 -4.4 -.3 -6.6Z';
      const track = 'M-4.4 1.6L-6.4 1.6L-8.4 5.6L-8.4 8.4L-4.4 8.4Z', body = 'M-5 -1.2H5V6.4H-5Z';
      both(() => { ink('#222', eye, 1.2); ink('#222', track, 1.4); });
      ink('#222', body, 1.4);
      ink('#222', 'M0 -4V-1', 2.6); ink('#9aa0a3', 'M0 -4.4V-1', 1.4);
      both(() => {
        ink('#5b4a3a', track);
        ink('#2e251d', 'M-8 6.6H-4.6M-7.4 4.4H-4.6', .6);
      });
      ink('#f0a51e', body);
      ink('#c97f12', 'M-5 4.6H5V6.4H-5Z');
      ink('#ffd06b', 'M-4.2 -.4H4.2V.6H-4.2Z');
      ink('#7a4a08', 'M-3.8 1.6H3.8V4H-3.8Z', .4);
      disc('#d22', 2.6, 2.8, .7);
      both(() => {
        ink('#b4babd', eye);
        disc('#1a1d20', -4.2, -6.2, 2.2);
        disc('#47596a', -4.2, -6.2, 1.3);
      });
      disc('#fff', -4.9, -7, .6); disc('#fff', 3.5, -7, .6);
    }, () => { // level 2
      disc('#111', 0, 0, 8.6); disc('#c9ced1', 0, 0, 8.1); disc('#6d7376', 0, 0, 7.2); disc('#0a0000', 0, 0, 6.7);
      glow(0, 0, 6.5, [0, '#ff2a12'], [.35, '#c00a04'], [.75, '#4a0202'], [1, '#0a0000']);
      glow(0, 0, 3 + beat * .5, [0, '#fff7b0'], [.25, '#ffd23c'], [.5, '#ff4a1a'], [1, 'rgba(255,40,10,0)']);
      ink('rgba(255,255,255,.55)', 'M-4.4 -3.4A5.6 5.6 0 0 1 -1.4 -5.4', .7);
      ink('rgba(255,255,255,.3)', 'M4.4 3.4A5.6 5.6 0 0 1 1.4 5.4', .5);
    }, () => { // level 3
      const clench = Math.max(0, Math.sin(ticks / 13)) * .35, look = Math.atan2(me.y - boss.y, me.x - boss.x);
      const dome = 'M0 -8C4.6 -8 6.8 -5.4 6.4 -2.2L7 -1L6.3 1.2L4.3 2.8L3.7 4.2H-3.7L-4.3 2.8L-6.3 1.2L-7 -1L-6.4 -2.2C-6.8 -5.4 -4.6 -8 0 -8Z';
      const jaw = 'M-4.3 2.9L-3.6 6.4L-1.8 7.8H1.8L3.6 6.4L4.3 2.9L3.2 4.2H-3.2Z';
      const socket = 'M-5.5 -1.6L-1.1 -.8L-1.3 .9L-4.9 1L-5.7 -.4Z';
      const piston = 'M-5.7 1.1L-4.3 5.8';
      both(() => {
        ink('#15191f', piston, 1.85);
        ink('#687482', piston, .95);
        ink('#c8d3de', 'M-5.7 1.1L-5 3.6', 1.2);
        ink('#f4f8fc', 'M-5.5 1.4L-5.05 3.1', .32);
      });
      ink('#0c0f14', 'M-3.5 2.7H3.5V5.6H-3.5Z');
      ctx.translate(0, clench);
      ink('#15191f', jaw, 1.2); ink('#8e9aa8', jaw);
      ink('#56616f', 'M1.2 4.2H3.2L4.3 2.9L3.6 6.4L1.8 7.8H.4L1.4 6Z');
      ink('#d6e0ea', 'M-3.6 5.2L-3 6.2L-1.7 7.2H-.4L-1.4 5.8Z');
      ink('#15191f', 'M-1.8 5.9H1.8L1.5 7.5H-1.5Z', .35);
      ink('#dfe7f0', 'M-3.1 4.1H3.1V5.3H-3.1Z');
      ink('#15191f', 'M-2.4 4.1V5.3M-1.6 4.1V5.3M-.8 4.1V5.3M0 4.1V5.3M.8 4.1V5.3M1.6 4.1V5.3M2.4 4.1V5.3', .32);
      ctx.translate(0, -clench);
      ink('#15191f', dome, 1.3); ink('#9aa6b4', dome);
      ink('#535e6c', 'M1.8 -7.7C5.2 -6.9 6.7 -4.6 6.4 -2.2L7 -1L6.3 1.2L4.3 2.8L3.7 4.2H1.8C4.2 .8 4.4 -3.6 1.8 -7.7Z');
      ink('#37404c', 'M4.4 -6.4C6.1 -5.2 6.6 -3.5 6.4 -2.2L7 -1L6.3 1.2L4.6 2.5C5.7 .4 5.8 -3.4 4.4 -6.4Z');
      ink('#d8e2ec', 'M-4.6 -4.6C-3.7 -6.4 -1.9 -7.1 -.4 -7.2', 1.1);
      ink('#ffffff', 'M-4.2 -5C-3.4 -6.2 -2.1 -6.7 -1 -6.8', .45);
      ink('#c8d3de', 'M-.2 -7.7V-2.5', .4);
      ink('#2b333e', 'M-.6 -7.8L-.4 -2.4M.6 -7.8L.4 -2.4M-6.1 -2.4L-1.2 -1.3M6.1 -2.4L1.2 -1.3', .32);
      both(() => { disc('#2b333e', -5.4, -3.5, .55); disc('#d8e2ec', -5.5, -3.6, .22); });
      ink('#eef4fa', 'M-5.8 -2.1L-1.5 -1.3M-5.7 .5L-4.2 1.8', .45);
      ink('#b8c4d0', 'M5.8 -2.1L2.2 -1.4', .3);
      ink('#e8eff6', 'M-3.2 2.8H3.2V4.1H-3.2Z');
      ink('#15191f', 'M-3.2 2.8H3.2V4.1H-3.2ZM-2.4 2.8V4.1M-1.6 2.8V4.1M-.8 2.8V4.1M0 2.8V4.1M.8 2.8V4.1M1.6 2.8V4.1M2.4 2.8V4.1', .32);
      ink('#0b0d12', 'M0 -.3L1.1 2L0 1.6L-1.1 2Z');
      ink('#5c6775', 'M0 0V1.5', .28);
      both(() => ink('#0b0d12', socket));
      [-3.3, 3.3].forEach(ex => {
        const x = ex + .45 * Math.cos(look), y = -.1 + .25 * Math.sin(look);
        glow(x, y, 2.15 + beat * .2, [0, '#fff2e6'], [.16, '#ff3018'], [.52, 'rgba(220,10,0,.72)'], [1, 'rgba(180,0,0,0)']);
        disc('#fff5ec', x, y, .35);
      });
    }, () => { // level 4
      const arms = [...Array(9)].map((_, k) => {
        const a = k * .7 + Math.sin(ticks / 17 + k) * .2, b = a + Math.sin(ticks / 11 + k * 2) * .6;
        return `M${4 * Math.cos(a)} ${4 * Math.sin(a)}Q${7 * Math.cos(a)} ${7 * Math.sin(a)} ${8.6 * Math.cos(b)} ${8.6 * Math.sin(b)}`;
      }).join('');
      ink('#0d1a14', arms, 2.4); ink('#3f6b52', arms, 1.3);
      const blob = [...Array(24)].map((_, k) => {
        const a = k * Math.PI / 12, d = 5.6 + .5 * Math.sin(3 * a + ticks / 13) + .4 * Math.sin(5 * a - ticks / 9);
        return `${k ? 'L' : 'M'}${d * Math.cos(a)} ${d * Math.sin(a)}`;
      }).join('') + 'Z';
      ink('#0d1a14', blob, 1.2); ink('#2c4d3b', blob);
      [[-2.6, -2, 1.5], [1.4, -3, 1.1], [2.8, .2, 1.6], [-.2, .2, 1], [-3.2, 1.4, .9], [0, 3.2, 1.3], [3, 3, .7]].forEach(([x, y, d], k) => {
        if ((ticks + k * 37) % 150 < 9) return ink('#0d1a14', `M${x - d} ${y}h${2 * d}`, .5); // blink
        disc('#0d1a14', x, y, d + .35); disc('#e9f2c0', x, y, d);
        disc('#b3261e', x + .3 * d * Math.cos(boss.a), y + .3 * d * Math.sin(boss.a), d * .55); disc('#000', x + .35 * d * Math.cos(boss.a), y + .35 * d * Math.sin(boss.a), d * .25);
      });
    }, () => { // level 5
      const sway = Math.sin(ticks / 32) * .06, flex = Math.sin(ticks / 16) * .35;
      ctx.rotate(sway);
      glow(0, 1.4, 5.2 + beat * .6, [0, 'rgba(255,42,18,.5)'], [.55, 'rgba(180,10,10,.16)'], [1, 'rgba(120,0,0,0)']);
      // central rear fifth leg behind the firing throat
      const keel = 'M-.75 1.8H.75L0 7.6Z';
      ink('#0a0d14', keel, 1); ink('#1b212c', keel);
      // four long curved, tapering scythe-like legs
      const outer = `M-2.8 -1.8Q-6.8 .6 ${-7.2 - flex} 6.6Q-5.4 3.4 -4.5 1.6L-2.5 .4Z`;
      const inner = `M-1.9 .4Q-4.1 3.6 ${-2.7 + flex * .5} 8.4Q-1.8 5.2 -2 3.2L-1 1.4Z`;
      both(() => {
        ink('#0a0d14', outer, 1.1); ink('#293240', outer);
        ink('#7c90a8', `M-3.1 -1.3Q-6.4 .9 ${-6.8 - flex} 5.9`, .35);
        ink('#0a0d14', inner, 1.05); ink('#222a36', inner);
        ink('#687c94', `M-2 .8Q-3.7 3.7 ${-2.6 + flex * .5} 7.7`, .3);
      });
      // sweeping cuttlefish dorsal carapace with flared side fins
      const hull = 'M0 -8.5C1.9 -7.2 3.8 -4.4 4.8 -1.2L3.5 1.4L1.5 2.4H-1.5L-3.5 1.4L-4.8 -1.2C-3.8 -4.4 -1.9 -7.2 0 -8.5Z';
      ink('#0a0d14', hull, 1.2); ink('#323c4c', hull);
      // directional metallic facets (lit left, deep shadow right)
      ink('#19202b', 'M0 -8.5C1.9 -7.2 3.8 -4.4 4.8 -1.2L3.5 1.4L1.5 2.4H0Z');
      ink('#505f76', 'M-.1 -8.1C-1.7 -6.8 -3.4 -4.2 -4.3 -1.2L-3.2 1L-1.2 1.6L-.9 -5.4Z');
      // segmented horizontal carapace armor ribs
      ink('#0a0d14', 'M-2.6 -5.2Q0 -4.2 2.6 -5.2M-3.7 -3.2Q0 -2 3.7 -3.2M-4.4 -1.1Q0 .2 4.4 -1.1', .42);
      ink('#8aa0ba', 'M-2.3 -5.4Q-1.1 -4.9 -.2 -4.8M-3.4 -3.4Q-1.6 -2.6 -.2 -2.4M-4.1 -1.3Q-1.9 -.3 -.2 -.1', .3);
      // raised central dorsal ridge / crest
      const spine = 'M0 -8.4L1.1 -5.6L.8 -.6H-.8L-1.1 -5.6Z';
      ink('#0a0d14', spine, .75); ink('#3b475a', spine);
      ink('#9cb2cc', 'M-.15 -8L-.8 -5.6L-.55 -.9', .36);
      // recessed dark firing aperture & blazing crimson magnetohydrodynamic cannon
      ink('#080a0f', 'M-1.35 -.2H1.35L.95 2.7H-.95Z');
      glow(0, 1.25, 2.8 + beat * .55, [0, '#fff8de'], [.2, '#ff3518'], [.52, 'rgba(215,12,10,.78)'], [1, 'rgba(160,0,0,0)']);
      ink('#fff6dc', 'M0 .15V2.35', .55);
      // subtle glowing blue-white flank running lights along upper hull
      both(() => { disc('#9ce6ff', -2.8, -1.9, .32); disc('#9ce6ff', -1.9, -4.1, .25); });
    }][level - 1]();
    ctx.restore();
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
