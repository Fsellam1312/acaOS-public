

(() => {
  const scene = document.getElementById('infinity-scene');
  const button = document.getElementById('motion-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sceneOff = () => {
    if (!scene || document.body.dataset.design !== 'infini' || reduced.matches) return true;
    try { return getComputedStyle(scene).display === 'none'; } catch { return true; }
  };
  const sceneEnabled = !sceneOff();
  const canvas = sceneEnabled ? scene.querySelector('canvas') : null;
  const ctx = canvas?.getContext('2d');

  let preference = 'on';
  try { preference = localStorage.getItem('acaos.ui.motion') || 'on'; } catch {                               }
  let active = false, home = true, frameId = 0, last = 0, lastPaint = 0;
  let width = 0, height = 0, travel = 19, warp = null, generation = 0;
  let animations = [], finished = Promise.resolve();

  const TINTS = {
    resume: [[199, 136, 176], [84, 44, 70], [160, 100, 138]],
    cockpit: [[199, 136, 176], [84, 44, 70], [160, 100, 138]],
    objectives: [[191, 118, 182], [76, 34, 71], [160, 82, 151]],
    vault: [[191, 120, 175], [66, 36, 59], [150, 94, 137]],
    journal: [[198, 135, 171], [76, 42, 62], [160, 100, 134]],
    tools: [[192, 120, 172], [70, 34, 60], [158, 88, 139]],
    audits: [[195, 129, 185], [68, 30, 62], [166, 86, 153]],
  };
  const clone = (source) => source.map((channel) => channel.slice());
  let tint = clone(TINTS.resume), tintTarget = clone(TINTS.resume);

  let aimX = 0, aimY = 0, driftX = 0, driftY = 0;
  const enabled = () => preference === 'on' || (preference !== 'off' && !reduced.matches);
  const canRun = () => !sceneOff() && active && enabled() && !document.hidden && Boolean(ctx);
  const rgba = (channels, alpha) => `rgba(${channels[0] | 0},${channels[1] | 0},${channels[2] | 0},${alpha})`;

  function project(x, y, z) {
    const scale = width * .55 / z;
    return [Math.round(width * (.72 + driftX * .05) + x * scale), Math.round(height * (.48 + driftY * .05) + y * scale)];
  }
  function line(points, color, close = false) {
    ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p));
    if (close) ctx.closePath();
    ctx.strokeStyle = color; ctx.lineWidth = .7; ctx.stroke();
  }
  function draw() {
    if (sceneOff() || !ctx || !width || !height || !active) return;
    ctx.fillStyle = '#080507'; ctx.fillRect(0, 0, width, height);
    const phase = ((travel % 18) + 18) % 18;
    const roll = Math.sin(travel * .019) * .075;
    const cos = Math.cos(roll), sin = Math.sin(roll);
    const contours = [];
    for (let i = 18; i >= 0; i--) {
      const z = i * 18 + 18 - phase;
      if (z < 1.3) continue;
      const index = Math.floor(travel / 18) + i;
      const offset = Math.sin(index * .43) * 2.4;

      const points = [[-32,-20],[16,-20],[28,-8],[28,21],[-19,21],[-32,8]]
        .map(([x,y]) => project((x + offset) * cos - y * sin, (x + offset) * sin + y * cos, z));
      const alpha = (.07 + Math.max(0, 1 - z / 300) * .28) * Math.min(1, z / 20) * 1.2;
      contours.push({ points, alpha });
    }
    for (let i = 0; i < contours.length - 1; i++) {
      const a = contours[i], b = contours[i + 1];
      ctx.beginPath();
      [a.points[2], a.points[3], b.points[3], b.points[2]]
        .forEach((p, j) => j ? ctx.lineTo(...p) : ctx.moveTo(...p));
      ctx.closePath(); ctx.fillStyle = rgba(tint[1], a.alpha * .44); ctx.fill();
    }
    contours.forEach(({points, alpha}) => line(points, rgba(tint[0], alpha), true));
    if (contours.length > 3) {
      const strut = rgba(tint[2], .16);
      [0,3].forEach(k => line([contours[2].points[k], contours.at(-1).points[k]], strut));
    }
    ctx.fillStyle = rgba(tint[2], .04);
    for (let y = 0; y < height; y += 4) {
      for (let x = y % 8 ? 2 : 0; x < width; x += 4) {
        if (x > width * .42) ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  function resize() {
    if (sceneOff() || !canvas) return;
    const w = Math.max(160, Math.min(640, Math.round(innerWidth / 2)));
    const h = Math.max(1, Math.round(w * innerHeight / innerWidth));
    if (width === w && height === h) return;
    width = canvas.width = w; height = canvas.height = h;
    if (ctx) ctx.imageSmoothingEnabled = false;
    draw();
  }
  function schedule() {
    if (sceneOff()) {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      return;
    }
    if (!frameId && canRun()) frameId = requestAnimationFrame(frame);
  }
  function frame(now) {
    frameId = 0;
    if (!canRun()) { last = 0; return; }
    schedule();
    if (now - lastPaint < 32) return;
    const dt = last ? Math.min((now - last) / 1000, .1) : 0;
    last = lastPaint = now;
    const p = warp ? Math.min(1, (now - warp.start) / warp.duration) : 0;
    const boost = warp ? Math.sin(Math.PI * p) ** 2 * 185 * warp.direction : 0;
    travel += dt * ((home ? 2.25 : .7) + boost);

    const catchUp = 1 - Math.exp(-dt * 5.5);
    tint.forEach((channels, i) => channels.forEach((value, j) => {
      channels[j] = value + (tintTarget[i][j] - value) * catchUp;
    }));
    driftX += (aimX - driftX) * catchUp;
    driftY += (aimY - driftY) * catchUp;
    draw();
  }
  function cancel() {
    generation++;
    animations.forEach(a => a.cancel()); animations = [];
    warp = null; if (scene) delete scene.dataset.warp;
    delete document.body.dataset.transitioning;
    finished = Promise.resolve();
  }
  function update() {
    const on = enabled();

    const fr = document.documentElement.lang === 'fr';

    button.textContent = on ? (fr ? 'Animation active' : 'Animation on')
      : (fr ? 'Animation en pause' : 'Animation paused');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? (fr ? 'Mettre les animations en pause' : 'Pause the animations')
      : (fr ? 'Activer les animations' : 'Enable the animations');
    button.hidden = true;
    document.body.dataset.motion = on ? 'on' : 'off';
    if (!canRun()) {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0; last = 0; cancel(); draw();
    } else { last = 0; schedule(); }
  }
  function play(element, direction = 1) {
    cancel();
    if (!canRun() || !element?.animate) return finished;
    const token = generation, duration = 620;
    scene.dataset.warp = '';
    document.body.dataset.transitioning = 'true';
    warp = { start: performance.now(), duration, direction };
    const veil = scene.animate([
      { opacity: .97 }, { opacity: .90, offset: .24 }, { opacity: 0 }
    ], { duration, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' });
    const reveal = element.animate([
      { opacity: 0, transform: `scale(${direction > 0 ? .92 : 1.07})` },
      { opacity: 0, transform: `scale(${direction > 0 ? .95 : 1.04})`, offset: .22 },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration, easing: 'cubic-bezier(.2,.65,.2,1)' });
    animations = [veil, reveal];
    finished = Promise.allSettled(animations.map(a => a.finished)).then(() => {
      if (token !== generation) return;
      animations.forEach(a => a.cancel()); animations = [];
      warp = null; if (scene) delete scene.dataset.warp;
      delete document.body.dataset.transitioning;
    });
    schedule();
    return finished;
  }
  button.addEventListener('click', () => {
    preference = enabled() ? 'off' : 'on';
    try { localStorage.setItem('acaos.ui.motion', preference); } catch {                          }
    update();
  });
  reduced.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', (event) => {
    if (!home || !canRun()) return;
    aimX = Math.max(-1, Math.min(1, event.clientX / Math.max(1, innerWidth) * 2 - 1));
    aimY = Math.max(-1, Math.min(1, event.clientY / Math.max(1, innerHeight) * 2 - 1));
    schedule();
  });
  window.addEventListener('pointerleave', () => { aimX = 0; aimY = 0; schedule(); });
  window.addEventListener('pagehide', () => { cancel(); if (frameId) cancelAnimationFrame(frameId); frameId = 0; });
  window.acaMotion = Object.freeze({
    setDesign(on) { active = on; resize(); update(); },
    setSurface(surface) {
      home = surface === 'home';
      if (!home) { aimX = 0; aimY = 0; }
      draw();
    },

    setSection(key) {
      tintTarget = clone(TINTS[key] || TINTS.resume);
      if (canRun()) { schedule(); return; }
      tint = clone(tintTarget); draw();
    },
    play, cancel,
    get finished() { return finished; },
    get enabled() { return enabled(); },
  });
  resize(); update();
})();
