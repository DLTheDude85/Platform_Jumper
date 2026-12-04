/* =====================================================================
   PLATFORM JUMPER — script.js
   ---------------------------------------------------------------------
   What this file does (top to bottom):
     1. Settings + small helpers (storage, sound, vibration)
     2. Game state (the jumper, platforms, stars, camera)
     3. Building the world: platforms are created endlessly as you climb
     4. Physics: one call to step(dt) moves everything forward in time
     5. Drawing the play area on the <canvas> (all the art is drawn with code)
     6. Input: mouse, touch (drag) and keyboard
     7. Overlay card, HUD, scoreboard, buttons, and start-up

   Coordinates: the play area is a fixed "logical" size of 360 x 560 units.
   The canvas is scaled to fit the screen, so the same numbers work on
   a phone and on a desktop. "World" coordinates go on forever upward
   (y gets more negative as you climb); the camera follows you and we
   subtract camY to get the on-screen position.

   How the game works: the jumper bounces automatically every time it
   lands on a platform. You only steer left and right (leaving the screen
   on one side brings you back on the other). Climb as high as you can,
   grab stars, and use springs for super jumps. If you fall off the
   bottom of the screen, the run is over.
   ===================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------
     1. SETTINGS
     --------------------------------------------------------------- */
  const W = 360, H = 560;            // logical play-area size
  const R = 14;                      // jumper body radius
  const GRAVITY = 1500;              // downward pull (units/second²)
  const JUMP_V = -640;               // upward speed of a normal bounce (rises ~136 units)
  const SPRING_V = -960;             // upward speed of a spring bounce (rises ~307 units)
  const MAX_FALL = 900;              // terminal falling speed
  const PLAT_W = 62, PLAT_H = 12;    // platform size
  const FOLLOW_SPEED = 640;          // how fast the jumper slides toward your finger/mouse (units/second)
  const KEY_SPEED = 360;             // sideways speed while a keyboard key is held
  const CAM_LINE = H * 0.42;         // when the jumper climbs above this screen height, the camera scrolls up
  const MOVE_SPEED = 70;             // speed of moving platforms
  const START_Y = H - 40;            // world y of the starting floor
  const MAX_GAP = 124;               // the biggest vertical gap we ever make (a normal bounce rises ~136, so every gap is reachable)
  const STAR_POINTS = 25;            // score for each star

  // Difficulty: gap = [smallest, largest] vertical gap between platforms,
  // tricky = multiplier for how many moving/crumbling platforms appear, extra = chance of a bonus platform in a row.
  const DIFFS = {
    easy:   { gap: [46, 90],  tricky: 0.6, extra: 0.35, label: 'Easy' },
    normal: { gap: [56, 106], tricky: 1.0, extra: 0.15, label: 'Normal' },
    hard:   { gap: [66, 118], tricky: 1.5, extra: 0.0,  label: 'Hard' }
  };

  // The sky changes colour as you climb: day → sunset → night with stars. [height in points, top colour, bottom colour]
  const SKY = [
    [0,    '#62c3ff', '#d9f2ff'],
    [900,  '#ff9a76', '#ffe0b5'],
    [2200, '#1b1f4b', '#4a4fa3']
  ];
  const COL = { body: '#ffb703', bodyDark: '#e08e00', eye: '#ffffff', pupil: '#23304d', grass: '#58c26b', grassDark: '#3a9a4e', move: '#4ba3ff', moveDark: '#2c78d0', crumble: '#c98a5b', crumbleDark: '#9a6338', spring: '#ff4d6d', star: '#ffd23f' };

  /* ---------------------------------------------------------------
     Tiny helpers
     --------------------------------------------------------------- */
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Mix two "#rrggbb" colours (t = 0 gives a, t = 1 gives b). Used for the sky colour changes.
  function mix(a, b, t) {
    const pa = [1, 3, 5].map(i => parseInt(a.substr(i, 2), 16)), pb = [1, 3, 5].map(i => parseInt(b.substr(i, 2), 16));
    return 'rgb(' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',') + ')';
  }

  // Safe localStorage wrapper: private browsing or blocked storage must never break the game.
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  // Build a DOM element in one line: el('div','cls','text').
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------------------------------------------------------------
     SOUND — made with the Web Audio API (no sound files needed).
     The AudioContext is created lazily on the first tap/click, because
     browsers only allow audio after a user gesture.
     --------------------------------------------------------------- */
  let actx = null;
  let soundOn = true;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  // Play one short beep: freq (Hz), dur (s), options for wave type, volume, delay and pitch slide.
  function tone(freq, dur, o = {}) {
    if (!soundOn) return;
    const a = audio(); if (!a) return;
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.08, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(a.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  const sfx = {
    bounce() { tone(300, 0.1, { type: 'triangle', vol: 0.08, slide: 520 }); },                       // soft "boing"
    spring() { tone(260, 0.22, { type: 'sine', vol: 0.1, slide: 1000 }); },                          // big "BOING"
    crumble() { tone(180, 0.18, { type: 'sawtooth', vol: 0.06, slide: 70 }); },
    star()   { tone(1000, 0.08, { type: 'sine', vol: 0.09 }); tone(1500, 0.12, { type: 'sine', vol: 0.09, delay: 0.07 }); },
    fall()   { tone(500, 0.5, { type: 'triangle', vol: 0.09, slide: 80 }); },
    best()   { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, { type: 'triangle', delay: i * 0.1, vol: 0.1 })); }
  };
  // Short vibration on phones that support it (ignored elsewhere).
  const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } };
  // Unlock audio on the very first touch/click.
  document.addEventListener('pointerdown', () => audio(), { once: true });

  /* ---------------------------------------------------------------
     Saved data: your choices (difficulty, sound) and the scoreboard.
     Best scores are kept separately for each difficulty.
     --------------------------------------------------------------- */
  const prefs = Object.assign({ diff: 'normal', sound: true }, store.get('jumper-prefs', {}));
  const data  = Object.assign({ best: {}, games: 0, stars: 0 }, store.get('jumper-data', {}));
  if (!DIFFS[prefs.diff]) prefs.diff = 'normal';
  if (!data.best || typeof data.best !== 'object') data.best = {};     // protects against odd saved data
  for (const k of Object.keys(DIFFS)) data.best[k] = Number(data.best[k]) || 0;
  data.games = Number(data.games) || 0; data.stars = Number(data.stars) || 0;
  soundOn = prefs.sound !== false;
  const savePrefs = () => store.set('jumper-prefs', prefs);
  const saveData  = () => store.set('jumper-data', data);
  const diff = () => DIFFS[prefs.diff];

  /* ---------------------------------------------------------------
     2. GAME STATE
     status: 'ready' (menu card) · 'playing' · 'paused' · 'over' (result card shown)
     --------------------------------------------------------------- */
  const S = {
    status: 'ready',
    x: W / 2, y: START_Y - R, vx: 0, vy: 0,       // the jumper (world coordinates)
    target: W / 2,                                 // x position the jumper is sliding toward (finger / mouse / keys)
    face: 1,                                       // which way the eyes look (1 right, -1 left)
    camY: 0,                                       // world y at the top of the screen
    maxH: 0,                                       // highest point reached, in world units above the start
    stars: 0,                                      // stars collected this run
    plats: [],                                     // each: {x, y, type, dir, broken, vy, springX}
    starsList: [],                                 // collectable stars: {x, y}
    topY: START_Y,                                 // y of the highest platform made so far
    clouds: [],                                    // background clouds: {x, y, s}
    parts: [], popups: [],                         // dust/sparkles and floating texts
    squash: 0,                                     // little stretch/squash animation after a bounce
    t: 0,
    pausedFrom: 'playing',
    newBest: false
  };
  const keys = { dir: 0 };                         // keyboard: -1 left / 0 / 1 right

  const points = () => Math.floor(S.maxH / 10) + S.stars * STAR_POINTS;   // score = height + stars

  /* ---------------------------------------------------------------
     3. BUILDING THE WORLD
     New rows of platforms are added above the screen as the camera climbs, and old ones below are thrown away.
     --------------------------------------------------------------- */
  // Create one platform whose top surface is at world height y. The type depends on how high you are.
  function makePlatform(y, x) {
    const prog = clamp(S.maxH / 10 / 3000, 0, 1);              // 0 at the start, 1 once you reach ~3000 points of height
    const d = diff();
    const pMove = (0.06 + 0.22 * prog) * d.tricky;
    const pBreak = (0.05 + 0.16 * prog) * d.tricky;
    let type = 'normal';
    const r = Math.random();
    if (r < pMove) type = 'move';
    else if (r < pMove + pBreak) type = 'crumble';
    else if (Math.random() < 0.08) type = 'spring';             // a normal platform with a spring on top
    const p = { x: x === undefined ? rnd(6, W - PLAT_W - 6) : x, y, type, dir: Math.random() < 0.5 ? -1 : 1, broken: false, vy: 0 };
    S.plats.push(p);
    // Sometimes float a star above the platform.
    if (type !== 'crumble' && Math.random() < 0.18) S.starsList.push({ x: p.x + PLAT_W / 2, y: y - 38 });
    return p;
  }

  // Add rows until the world is built a little above the top of the screen.
  function fillWorld() {
    const d = diff();
    while (S.topY > S.camY - 90) {
      const prog = clamp(S.maxH / 10 / 3000, 0, 1);
      const gMax = Math.min(MAX_GAP, d.gap[1] + prog * 8);        // gaps grow slightly as you climb (never above MAX_GAP)
      const gap = rnd(d.gap[0], gMax);
      S.topY -= gap;
      const p = makePlatform(S.topY);
      // Easy mode sometimes gets a second platform in the same row (keeps them at least 90 apart sideways).
      if (Math.random() < d.extra) {
        let x2 = rnd(6, W - PLAT_W - 6), tries = 0;
        while (Math.abs(x2 - p.x) < 90 && tries++ < 8) x2 = rnd(6, W - PLAT_W - 6);
        if (Math.abs(x2 - p.x) >= 90) S.plats.push({ x: x2, y: S.topY, type: 'normal', dir: 1, broken: false, vy: 0 });
      }
    }
  }

  // Throw away anything that has fallen well below the bottom of the screen.
  function cleanWorld() {
    const limit = S.camY + H + 80;
    S.plats = S.plats.filter(p => p.y < limit);
    S.starsList = S.starsList.filter(s => s.y < limit);
  }

  /* ---------------------------------------------------------------
     4. PHYSICS
     --------------------------------------------------------------- */
  // Burst of little dust/sparkle bits at world position (x, y).
  function burst(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), sp = rnd(30, 140);
      S.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: rnd(0.25, 0.55), max: 0.55, color });
    }
  }

  // The jumper landed on platform p.
  function landOn(p) {
    const onSpring = p.type === 'spring' && Math.abs(S.x - (p.x + PLAT_W / 2)) < 16;
    S.vy = onSpring ? SPRING_V : JUMP_V;
    S.squash = 0.18;
    burst(S.x, p.y, onSpring ? 10 : 5, '#ffffff');
    if (onSpring) { sfx.spring(); buzz(20); }
    else sfx.bounce();
    if (p.type === 'crumble') { p.broken = true; p.vy = 0; sfx.crumble(); }      // it holds for this one bounce, then falls apart
  }

  // Advance the game by dt seconds. Called ~60 times per second while playing.
  function step(dt) {
    if (S.status !== 'playing') return;
    S.t += dt;

    /* --- sideways steering --- */
    if (keys.dir) S.target = clamp(S.target + keys.dir * KEY_SPEED * dt, -R, W + R);
    const dx = S.target - S.x, mx = FOLLOW_SPEED * dt;
    const mv = Math.abs(dx) <= mx ? dx : Math.sign(dx) * mx;
    S.x += mv;
    if (Math.abs(mv) > 0.5) S.face = Math.sign(mv);
    // Leaving one side of the screen brings you back on the other side.
    if (S.x < -R) { S.x += W + 2 * R; S.target += W + 2 * R; }
    else if (S.x > W + R) { S.x -= W + 2 * R; S.target -= W + 2 * R; }

    /* --- falling / bouncing --- */
    const prevFeet = S.y + R;
    S.vy = Math.min(MAX_FALL, S.vy + GRAVITY * dt);
    S.y += S.vy * dt;
    const feet = S.y + R;

    // Moving platforms slide; crumbling ones that broke fall away.
    for (const p of S.plats) {
      if (p.type === 'move') {
        p.x += p.dir * MOVE_SPEED * dt;
        if (p.x < 6) { p.x = 6; p.dir = 1; } else if (p.x > W - PLAT_W - 6) { p.x = W - PLAT_W - 6; p.dir = -1; }
      }
      if (p.broken) { p.vy += 900 * dt; p.y += p.vy * dt; }
    }

    // Landing: only while moving down, and only if the feet crossed the top of a platform this step.
    if (S.vy > 0) {
      for (const p of S.plats) {
        if (p.broken) continue;
        if (prevFeet <= p.y + 1 && feet >= p.y && S.x + R * 0.6 > p.x && S.x - R * 0.6 < p.x + (p.w || PLAT_W)) {
          S.y = p.y - R;
          landOn(p);
          break;
        }
      }
    }

    // Stars.
    for (let i = S.starsList.length - 1; i >= 0; i--) {
      const s = S.starsList[i];
      if ((S.x - s.x) * (S.x - s.x) + (S.y - s.y) * (S.y - s.y) < (R + 10) * (R + 10)) {
        S.starsList.splice(i, 1);
        S.stars++; data.stars++;
        sfx.star(); buzz(10);
        burst(s.x, s.y, 8, COL.star);
        S.popups.push({ x: s.x, y: s.y - 10, text: '+' + STAR_POINTS, life: 0.8 });
        updateHud();
      }
    }

    /* --- camera and score --- */
    if (S.y < S.camY + CAM_LINE) S.camY = S.y - CAM_LINE;           // the camera only ever moves up
    const h = (START_Y - R) - S.y;
    if (h > S.maxH) { S.maxH = h; updateHud(); }
    fillWorld(); cleanWorld();

    // Clouds drift slowly and wrap around (cosmetic).
    for (const c of S.clouds) { c.x -= c.s * dt; if (c.x < -60) c.x = W + 50; }

    /* --- falling off the bottom ends the run --- */
    if (S.y - S.camY > H + 40) gameOver();
  }

  // Particles, popups and squash keep animating in every state (cheap).
  function stepFx(dt) {
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const p = S.parts[i];
      p.life -= dt; p.vy += 300 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life <= 0) S.parts.splice(i, 1);
    }
    for (let i = S.popups.length - 1; i >= 0; i--) {
      const p = S.popups[i];
      p.life -= dt; p.y -= 30 * dt;
      if (p.life <= 0) S.popups.splice(i, 1);
    }
    if (S.squash > 0) S.squash = Math.max(0, S.squash - dt);
  }

  /* ---------------------------------------------------------------
     Game flow: game over
     --------------------------------------------------------------- */
  function gameOver() {
    if (S.status !== 'playing') return;
    S.status = 'over';
    keys.dir = 0;
    sfx.fall();
    data.games++;
    const score = points();
    S.newBest = score > data.best[prefs.diff];
    if (S.newBest) { data.best[prefs.diff] = score; setTimeout(sfx.best, 350); }
    saveData();
    updateHud(); updateStats(); updateButtons();
    showOverlay(score >= 10 ? 'Great jumping!' : 'Oops, you fell!', [
      'Score: ' + score + (S.newBest && score > 0 ? ' — new best! 🎉' : ''),
      'Height ' + Math.floor(S.maxH / 10) + ' · Stars ' + S.stars + ' ⭐',
      'Best (' + diff().label + '): ' + data.best[prefs.diff]
    ], [{ label: 'Play again', fn: () => newGame(true) }]);
  }

  /* ---------------------------------------------------------------
     5. DRAWING
     The canvas is resized to fit its wrapper, and scaled by devicePixelRatio
     so lines stay crisp on retina/phone screens. In tests (no canvas support) ctx is null and we skip drawing.
     --------------------------------------------------------------- */
  const canvas = $('board');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  let scale = 1;       // canvas pixels per logical unit
  // A fixed set of little stars for the night sky (they only show once you are very high).
  const NIGHT = Array.from({ length: 40 }, (_, i) => ({ x: (i * 83) % W, y: (i * 47 + (i * i) % 23) % H, r: i % 4 === 0 ? 1.6 : 0.9 }));

  function resize() {
    const wrap = $('boardWrap');
    const cssW = wrap.clientWidth || 360;
    const cssH = Math.round(cssW * H / W);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    scale = canvas.width / W;
    draw();
  }

  // Filled rounded rectangle helper (uses the current fillStyle).
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
  }

  // Work out the two sky colours for the current height by blending between the SKY stops.
  function skyColors() {
    const hp = points();
    let i = 0;
    while (i < SKY.length - 2 && hp >= SKY[i + 1][0]) i++;
    const a = SKY[i], b = SKY[Math.min(i + 1, SKY.length - 1)];
    const t = b[0] === a[0] ? 0 : clamp((hp - a[0]) / (b[0] - a[0]), 0, 1);
    return { top: mix(a[1], b[1], t), bottom: mix(a[2], b[2], t), night: clamp((hp - 1500) / 800, 0, 1) };
  }

  function drawPlatform(p, sy) {
    const x = p.x, y = sy, PW = p.w || PLAT_W;       // the starting floor is wider than normal platforms
    const main = p.type === 'move' ? COL.move : p.type === 'crumble' ? COL.crumble : COL.grass;
    const dark = p.type === 'move' ? COL.moveDark : p.type === 'crumble' ? COL.crumbleDark : COL.grassDark;
    ctx.fillStyle = dark; roundRect(x, y + 3, PW, PLAT_H - 1, 5);
    ctx.fillStyle = main; roundRect(x, y, PW, PLAT_H - 3, 5);
    if (p.type === 'crumble') {                                    // crack lines
      ctx.strokeStyle = dark; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.moveTo(x + 18, y + 1); ctx.lineTo(x + 22, y + 6); ctx.lineTo(x + 19, y + 10);
      ctx.moveTo(x + 42, y + 1); ctx.lineTo(x + 38, y + 6); ctx.stroke();
    }
    if (p.type === 'spring') {                                     // a red coil on top of the platform
      const cx = x + PLAT_W / 2;
      ctx.strokeStyle = COL.spring; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.beginPath();
      ctx.moveTo(cx - 9, y); ctx.lineTo(cx + 9, y - 4); ctx.lineTo(cx - 9, y - 8); ctx.lineTo(cx + 9, y - 12); ctx.stroke();
      ctx.fillStyle = COL.spring; roundRect(cx - 11, y - 16, 22, 5, 2);
    }
  }

  function drawStar(cx, cy, r) {
    ctx.fillStyle = COL.star; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 ? r * 0.45 : r, a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fill();
  }

  // The jumper: a round orange blob with eyes and little feet. It stretches going up and squashes on landing.
  function drawJumper(sx, sy) {
    const stretch = clamp(-S.vy / 1500, -0.15, 0.25) + (S.squash > 0 ? -S.squash : 0);   // taller going up, flatter right after landing
    ctx.save();
    ctx.translate(sx, sy + R);                                    // pivot at the feet
    ctx.scale(1 - stretch * 0.5, 1 + stretch);
    ctx.translate(0, -R);
    ctx.fillStyle = COL.bodyDark; ctx.beginPath(); ctx.arc(0, 2, R, 0, Math.PI * 2); ctx.fill();   // shadow side
    ctx.fillStyle = COL.body; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    // eyes
    ctx.fillStyle = COL.eye;
    ctx.beginPath(); ctx.arc(-5, -3, 4.2, 0, Math.PI * 2); ctx.arc(5, -3, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COL.pupil;
    ctx.beginPath(); ctx.arc(-5 + S.face * 1.5, -3, 2, 0, Math.PI * 2); ctx.arc(5 + S.face * 1.5, -3, 2, 0, Math.PI * 2); ctx.fill();
    // smile
    ctx.strokeStyle = COL.pupil; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(0, 3, 5, 0.2, Math.PI - 0.2); ctx.stroke();
    // feet
    ctx.fillStyle = COL.bodyDark; ctx.fillRect(-8, R - 3, 5, 4); ctx.fillRect(3, R - 3, 5, 4);
    ctx.restore();
  }

  function draw() {
    if (!ctx) return;
    const sk = skyColors();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = sk.bottom; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Sky gradient.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, sk.top); g.addColorStop(1, sk.bottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // Night stars (fade in at great height).
    if (sk.night > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + (sk.night * 0.8).toFixed(2) + ')';
      for (const s of NIGHT) { ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
    }

    // Clouds: they scroll at a third of the camera speed for a feeling of depth.
    ctx.fillStyle = 'rgba(255,255,255,' + (0.85 - sk.night * 0.6).toFixed(2) + ')';
    for (const c of S.clouds) {
      const cy = ((c.y - S.camY * 0.3) % (H + 80) + (H + 80)) % (H + 80) - 40;
      ctx.beginPath(); ctx.ellipse(c.x, cy, 36, 12, 0, 0, Math.PI * 2); ctx.ellipse(c.x + 22, cy - 8, 24, 11, 0, 0, Math.PI * 2); ctx.ellipse(c.x - 20, cy - 4, 20, 9, 0, 0, Math.PI * 2); ctx.fill();
    }

    // Platforms and stars (world y → screen y by subtracting camY).
    for (const p of S.plats) { const sy = p.y - S.camY; if (sy > -30 && sy < H + 30) drawPlatform(p, sy); }
    for (const s of S.starsList) { const sy = s.y - S.camY; if (sy > -20 && sy < H + 20) drawStar(s.x, sy + Math.sin(S.t * 4 + s.x) * 2, 10); }

    // The jumper (drawn twice near the edges so its wrap-around looks seamless).
    const jy = S.y - S.camY;
    if (S.status !== 'over' || jy < H + 30) {
      drawJumper(S.x, jy);
      if (S.x < R) drawJumper(S.x + W, jy); else if (S.x > W - R) drawJumper(S.x - W, jy);
    }

    // Dust / sparkles and floating score texts.
    for (const p of S.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.color; ctx.fillRect(p.x - 2, p.y - S.camY - 2, 4, 4); }
    ctx.globalAlpha = 1;
    ctx.font = '800 14px "Trebuchet MS", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    for (const p of S.popups) { ctx.globalAlpha = clamp(p.life / 0.5, 0, 1); ctx.fillText(p.text, p.x, p.y - S.camY); }
    ctx.globalAlpha = 1;

    // Big score at the top while playing.
    if (S.status === 'playing') {
      ctx.font = '900 40px "Trebuchet MS", system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeStyle = 'rgba(15,58,87,0.35)'; ctx.lineWidth = 4;
      ctx.strokeText(String(points()), W / 2, 40); ctx.fillText(String(points()), W / 2, 40);
    }
  }

  /* ---------------------------------------------------------------
     Animation loop. It only runs while something is moving, so the page uses no battery on a menu or when paused.
     --------------------------------------------------------------- */
  let raf = 0, lastT = 0;
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.033, (t - lastT) / 1000 || 0);   // cap dt so a lag spike can't teleport the jumper
    lastT = t;
    step(dt);
    stepFx(dt);
    draw();
    if (S.status === 'playing' || S.parts.length || S.popups.length) raf = requestAnimationFrame(frame);
  }
  function startLoop() {
    if (raf || !window.requestAnimationFrame) return;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------
     6. INPUT
     --------------------------------------------------------------- */
  // Mouse hover or finger drag: the jumper slides toward the pointer's x position.
  function pointerMove(e) {
    const r = canvas.getBoundingClientRect();
    S.target = clamp((e.clientX - r.left) / r.width * W, 0, W);
  }
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointerMove(e);
  });
  canvas.addEventListener('pointermove', pointerMove);

  // Keyboard: ← → or A / D steer; P pauses; Space/Enter starts from the menu.
  const KEYMAP = { arrowleft: -1, a: -1, arrowright: 1, d: 1 };
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'enter') && e.target.tagName === 'BUTTON') return;   // let a focused button handle its own press
    if (k === ' ' || k === 'enter') { e.preventDefault(); if (S.status === 'ready') startGame(); return; }
    if (k === 'p') { e.preventDefault(); if (!e.repeat) togglePause(); return; }
    if (k in KEYMAP) { e.preventDefault(); keys.dir = KEYMAP[k]; S.target = S.x; }
  });
  document.addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    // Only stop if the released key is the one currently driving (prevents sticking when two keys overlap).
    if (k in KEYMAP && keys.dir === KEYMAP[k]) keys.dir = 0;
  });
  // Pause automatically if the tab is hidden, so a phone call never ends a good run.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
  window.addEventListener('blur', () => { keys.dir = 0; });

  /* ---------------------------------------------------------------
     7. OVERLAY, HUD, SCOREBOARD, BUTTONS
     --------------------------------------------------------------- */
  const overlay = $('overlay');
  function hideOverlay() { overlay.hidden = true; overlay.textContent = ''; }
  // Show a card over the play area. buttons: [{label, fn, alt}]
  function showOverlay(title, lines, buttons) {
    overlay.textContent = '';
    overlay.appendChild(el('h3', '', title));
    lines.forEach(l => overlay.appendChild(el('p', '', l)));
    const row = el('div', 'row');
    buttons.forEach(b => {
      const btn = el('button', 'btn' + (b.alt ? ' alt' : ''), b.label);
      btn.addEventListener('click', b.fn);
      row.appendChild(btn);
    });
    overlay.appendChild(row);
    overlay.hidden = false;
  }

  function showReady() {
    const chips = el('div', 'chips');
    [diff().label].forEach(t => chips.appendChild(el('span', '', t)));
    showOverlay('Ready to jump?', ['You bounce by yourself — just steer left and right. Grab ⭐ stars, use red springs to launch, and don’t fall!'], [{ label: 'Start', fn: startGame }]);
    overlay.insertBefore(chips, overlay.querySelector('p'));
  }
  function showPaused() {
    showOverlay('Paused', ['Take a breath — your jumper is hanging in the air.'], [
      { label: 'Resume', fn: resumeGame },
      { label: 'New game', fn: () => newGame(false), alt: true }
    ]);
  }

  // Top tiles: score, best for this difficulty, stars this run.
  function updateHud() {
    $('score').textContent = points();
    $('best').textContent = Math.max(data.best[prefs.diff], 0);
    $('stars').textContent = S.stars;
  }
  // Saved scoreboard tiles.
  function updateStats() {
    const box = $('stats'); box.textContent = '';
    [['Best (' + diff().label + ')', data.best[prefs.diff]], ['Games', data.games], ['Stars found', data.stars]].forEach(([label, val]) => {
      const t = el('div', 'stat'); t.appendChild(el('span', '', label)); t.appendChild(el('b', '', String(val))); box.appendChild(t);
    });
  }
  // Button labels and the pressed state of the pickers.
  function updateButtons() {
    const labels = { ready: 'Start', playing: 'Pause', paused: 'Resume', over: 'Start' };
    $('startBtn').textContent = labels[S.status] || 'Start';
    $('hintText').textContent = 'Move the mouse or drag your finger left and right to steer — you bounce on your own. Keyboard: ← → or A / D. P = pause.';
    $('soundBtn').setAttribute('aria-pressed', String(soundOn));
    $('soundBtn').textContent = soundOn ? '🔊 Sound' : '🔇 Muted';
    document.querySelectorAll('#diffSeg button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.diff === prefs.diff)));
  }

  /* ---------------------------------------------------------------
     Game flow
     --------------------------------------------------------------- */
  // Reset everything and build the starting world. If autoStart is true, begin right away; otherwise show the Ready card.
  function newGame(autoStart) {
    S.x = S.target = W / 2; S.y = START_Y - R; S.vx = 0; S.vy = 0; S.face = 1;
    S.camY = 0; S.maxH = 0; S.stars = 0; S.t = 0; S.squash = 0; S.newBest = false;
    S.plats = []; S.starsList = []; S.parts.length = 0; S.popups.length = 0;
    keys.dir = 0;
    // The starting floor is one wide platform across the whole bottom.
    S.plats.push({ x: -20, y: START_Y, w: W + 40, type: 'ground', dir: 1, broken: false, vy: 0 });
    S.topY = START_Y;
    fillWorld();
    S.clouds = [0, 1, 2, 3, 4, 5].map(i => ({ x: rnd(0, W), y: rnd(0, H), s: 6 + i * 3 }));
    S.status = 'ready';
    updateHud(); updateButtons(); draw();
    if (autoStart) startGame(); else showReady();
  }
  function startGame() {
    audio(); hideOverlay();
    S.status = 'playing';
    S.vy = JUMP_V;                                           // the first bounce happens straight away
    updateButtons(); startLoop();
  }
  function pauseGame() {
    if (S.status !== 'playing') return;
    S.status = 'paused';
    keys.dir = 0;
    updateButtons(); showPaused(); draw();
  }
  function resumeGame() {
    if (S.status !== 'paused') return;
    S.status = 'playing';
    hideOverlay(); updateButtons(); startLoop();
  }
  function togglePause() {
    if (S.status === 'paused') resumeGame();
    else pauseGame();
  }

  /* ---------------------------------------------------------------
     Button wiring
     --------------------------------------------------------------- */
  $('startBtn').addEventListener('click', () => {
    if (S.status === 'ready') startGame();
    else if (S.status === 'over') newGame(true);
    else togglePause();
  });
  $('newBtn').addEventListener('click', () => newGame(false));
  $('soundBtn').addEventListener('click', () => {
    soundOn = !soundOn; prefs.sound = soundOn; savePrefs(); updateButtons();
    if (soundOn) sfx.bounce();
  });
  // Difficulty picker: changing it restarts the game (platform gaps would no longer match).
  $('diffSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    prefs.diff = b.dataset.diff; savePrefs(); newGame(false); updateStats();
  });
  // Reset scoreboard (asks first so a stray tap can't wipe your record).
  $('resetScores').addEventListener('click', () => {
    if (!window.confirm('Reset your best scores, games played and stars found?')) return;
    for (const k of Object.keys(DIFFS)) data.best[k] = 0;
    data.games = data.stars = 0; saveData(); updateStats(); updateHud();
  });
  window.addEventListener('resize', resize);

  /* ---------------------------------------------------------------
     START-UP
     --------------------------------------------------------------- */
  updateStats();
  newGame(false);
  resize();
})();
