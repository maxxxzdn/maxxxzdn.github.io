// Easter egg: Qix (Taito, 1981) on the profile picture.
// The play button puts the photo on top of a drawing; every area you fence off uncovers a part of it.
// This is only the page around the game: the game itself runs in qix-worker.js, out of reach of other scripts.
(() => {
  const box = document.querySelector('.photo'), photo = box.querySelector('.a'), prize = box.querySelector('.b'), button = document.querySelector('.play-button');
  const W = 137, PAD = 6;           // as in qix-worker.js: grid width in cells, cells the canvas sticks out of the picture
  const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  const TOUCH = matchMedia('(pointer:coarse)').matches, STILL = matchMedia('(prefers-reduced-motion:reduce)');
  let canvas, hud, worker, anchor = null, finger, opening = false, angle = 0;

  if (!HTMLCanvasElement.prototype.transferControlToOffscreen) return button.remove(); // browsers before 2023

  // A script that gets hold of the worker could steer the game with it, so the built-ins that see the worker
  // or the input handlers are taken now, before anything pasted into the console can replace them.
  const { Worker } = window, { apply } = Reflect, { postMessage } = Worker.prototype, { addEventListener } = EventTarget.prototype;
  const getter = (proto, name) => { const { get } = Object.getOwnPropertyDescriptor(proto, name); return e => apply(get, e, []); };
  const dataOf = getter(MessageEvent.prototype, 'data'), keyOf = getter(KeyboardEvent.prototype, 'key');
  const on = (target, type, f) => apply(addEventListener, target, [type, f]);
  const send = (message, transfer = []) => { if (worker) apply(postMessage, worker, [message, transfer]); };

  function open(picture) {
    canvas = document.createElement('canvas');
    // only real input counts (isTrusted): events made by a script are ignored
    on(canvas, 'pointerdown', e => {
      if (!e.isTrusted) return;
      finger = e.pointerId; // the finger that came down last steers, others may rest on the board
      anchor = [e.clientX, e.clientY]; canvas.setPointerCapture(finger);
    });
    on(canvas, 'pointermove', drag);
    for (const t of ['pointerup', 'pointercancel']) on(canvas, t, e => { if (e.isTrusted && e.pointerId === finger) { anchor = null; send({ type: 'lift' }); } });
    on(canvas, 'touchstart', e => e.preventDefault()); // no swiping back to the previous page, no magnifier on a long press
    hud = document.createElement('p');
    hud.className = 'hud';
    hud.setAttribute('aria-hidden', 'true');
    hud.onclick = e => { if (e.target.textContent === '×') close(); };
    box.append(canvas, hud);
    box.classList.add('play', 'wait'); // on phones this enlarges the picture, so measure after it
    button.setAttribute('aria-pressed', 'true');
    const r = box.getBoundingClientRect(), H = Math.round(r.height / r.width * W / 2) * 2 + 1;
    canvas.style.cssText = `left:${-100 * PAD / W}%;top:${-100 * PAD / H}%;width:${100 + 200 * PAD / W}%;height:${100 + 200 * PAD / H}%`;
    let best = 0;
    try { best = +localStorage.qix || 0; } catch (e) {}
    const mine = worker = new Worker('/qix-worker.js');
    on(worker, 'message', e => { if (worker === mine) receive(dataOf(e)); });
    const board = canvas.transferControlToOffscreen();
    send({ type: 'open', canvas: board, photo: picture, H, best, touch: TOUCH }, [board, picture]);
    box.focus({ preventScroll: true });
    if (TOUCH) box.scrollIntoView({ block: 'center' }); // together with its scroll-margin, see style.css
  }

  function close() {
    send({ type: 'close' });
    canvas.remove(); hud.remove(); canvas = worker = anchor = null;
    box.classList.remove('play', 'wait');
    button.setAttribute('aria-pressed', 'false');
    button.focus({ preventScroll: true });
  }

  // Turn the board and the drawing under it, shrinking them on the way so that they never get wider than they were.
  function rotate(by) {
    const from = angle, ratio = prize.offsetHeight / prize.offsetWidth;
    angle = by ? angle + by : 0;
    const steps = [...Array(37)].map((_, i) => {
      const a = i * Math.PI / 36;
      return { transform: `rotate(${from + by * i / 36}deg) scale(${1 / (Math.abs(Math.cos(a)) + ratio * Math.sin(a))})` };
    });
    for (const el of [canvas, prize]) {
      for (const old of el.getAnimations()) old.cancel();
      el.style.transform = angle ? `rotate(${angle}deg)` : '';
      if (by && !STILL.matches) el.animate(steps, { duration: 150, easing: 'ease-in-out' });
    }
  }

  function receive({ say, picture, next, turn, over, best }) {
    if (say) hud.replaceChildren(...say.map(p => Object.assign(document.createElement('span'), { textContent: p })));
    // the photo stays in place until the board has been drawn on top of it, or the drawing would flash up
    if (say && box.classList.contains('wait')) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('wait')));
    if (turn) rotate(180);
    if (picture) {
      rotate(0);
      const file = `/img/${picture}.webp`;
      if (!prize.src.endsWith(file)) prize.src = file;
      if (next) new Image().src = `/img/${next}.webp`; // have the next picture ready
    }
    if (over) {
      anchor = null;
      try { localStorage.qix = best; } catch (e) {}
    }
  }

  function pause() {
    anchor = null;
    send({ type: 'pause' });
  }

  function drag(e) { // moves while the finger is down, stops when it lifts
    if (!e.isTrusted || !anchor || e.pointerId !== finger) return;
    const dx = e.clientX - anchor[0], dy = e.clientY - anchor[1];
    if (Math.hypot(dx, dy) < 10) return;
    send({ type: 'swipe', d: Math.abs(dx) > Math.abs(dy) ? +(dx > 0) : 2 + (dy > 0) });
    anchor = [e.clientX, e.clientY];
  }

  // The photo covers the drawing, so it has to be there before the board opens.
  button.addEventListener('click', () => {
    if (canvas) return close();
    if (opening) return;
    opening = true;
    photo.decode().then(() => createImageBitmap(photo)).then(open).finally(() => { opening = false; });
  });
  box.addEventListener('keydown', e => {
    if (!e.isTrusted || !canvas || e.metaKey || e.ctrlKey || e.altKey) return;
    const key = keyOf(e), d = KEYS.indexOf(key);
    if (key === 'Escape') return close();
    if (d < 0) return;
    e.preventDefault();
    if (!e.repeat) send({ type: 'down', d });
  });
  box.addEventListener('keyup', e => {
    const d = KEYS.indexOf(keyOf(e));
    if (e.isTrusted && canvas && d >= 0) send({ type: 'up', d });
  });
  box.addEventListener('blur', pause);
  matchMedia('(orientation:portrait)').addEventListener('change', () => { // the phone was turned: the board has a new size
    if (!canvas || !TOUCH) return;
    pause();
    requestAnimationFrame(() => box.scrollIntoView({ block: 'center' }));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
})();
