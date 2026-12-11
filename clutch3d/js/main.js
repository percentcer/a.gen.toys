// Clutch 3D — Main Entry & Simulation Loop
import { PHYS, RAIL, RUN, SCN, CARS, MPH, clamp, rng, pick } from './sim.js';
import { loadAllAssets } from './assets.js';
import { createWorld3D } from './world3d.js';
import { createAudio } from './audio.js';
import {
  SLOT, gearAt, PEDALS, drawTach, drawMinimap, drawPedals, drawShifter, drawMech, createChatFeed,
} from './hud.js';

const $ = id => document.getElementById(id);
const C = PHYS.C, RPM = PHYS.RPM;

const audio = createAudio();
let world3d = null;
const chat = createChatFeed($('chatFeed'));

let dpr = Math.min(2, window.devicePixelRatio || 1);
const CV = {};
for (const k of ['tach', 'map', 'ped', 'gear', 'mech']) {
  const el = $('cv-' + k);
  CV[k] = { el, ctx: el.getContext('2d'), w: 1, h: 1 };
}

let scnIdx = 0, scn = null, run = null, s = null, world = [], traffic = [];
let xrayOn = false;
let fadeTimer = null, fadeOutTimer = null, transitioning = false;
let prevGear = 'N', hadLaunched = false;
const vis = { eng: 0, disc: 0, out: 0, wheel: 0, st: 0, stx: 0, shake: 0 };
const flash = { t: 0 };

let best = {};
try { best = JSON.parse(localStorage.getItem('clutch3d.v1') || '{}') || {}; } catch { best = {}; }

/* ---------------- Pedals state ---------------- */
const PRATE = { clutch: [2.6, 0.45], brake: [1.6, 3], gas: [1.0, 1.6] };
const PED = { keys: { clutch: false, brake: false, gas: false }, ptr: new Map(), lay: null };

function updatePedals(dt) {
  for (const k of PEDALS) {
    let tgt = null;
    for (const v of PED.ptr.values()) if (v.k === k) tgt = Math.max(tgt ?? 0, v.d);
    let rate;
    if (tgt !== null) rate = 7;
    else { tgt = PED.keys[k] ? 1 : 0; rate = tgt > s[k] ? PRATE[k][0] : PRATE[k][1]; }
    const d = tgt - s[k], m = rate * dt;
    s[k] = Math.abs(d) <= m ? tgt : s[k] + Math.sign(d) * m;
  }
}
function pedalAt(x) {
  const L = PED.lay; if (!L) return null;
  for (const p of L.p) if (Math.abs(x - p.cx) < L.colW / 2) return p;
  return null;
}
function pedalDepth(y) { const L = PED.lay; return clamp((y - L.top) / L.travel, 0, 1); }

CV.ped.el.addEventListener('pointerdown', e => {
  audio.init();
  const r = CV.ped.el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const p = pedalAt(x); if (!p) return;
  CV.ped.el.setPointerCapture(e.pointerId);
  PED.ptr.set(e.pointerId, { k: p.k, d: pedalDepth(y) });
  e.preventDefault();
});
CV.ped.el.addEventListener('pointermove', e => {
  const v = PED.ptr.get(e.pointerId); if (!v) return;
  const r = CV.ped.el.getBoundingClientRect();
  v.d = pedalDepth(e.clientY - r.top);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  CV.ped.el.addEventListener(ev, e => PED.ptr.delete(e.pointerId));
}

/* ---------------- Shifter state ---------------- */
const SH = { col: 0, row: 0, kx: 0, ky: 0, drag: null, shake: 0, blocked: false, lastGrind: -9, lay: null, pend: null, auto: null, held: new Set() };

function grind() {
  SH.shake = 0.4;
  vis.shake = Math.max(vis.shake, 0.32);
  audio.grindSound();
  if (run.t - SH.lastGrind > 0.5) RUN.fault(run, 'Grind');
  SH.lastGrind = run.t;
}
function engage(col, row) {
  const g = gearAt(col, row);
  const r = PHYS.tryShift(s, g);
  SH.col = col; SH.row = r === 'ok' ? row : 0; SH.pend = r === 'sync' ? { col, row } : null;
  if (r === 'grind') { grind(); return false; }
  if (r === 'ok') audio.shiftClick(true);
  return true;
}
function neutral() {
  PHYS.tryShift(s, 'N');
  SH.row = 0; SH.pend = null;
  audio.shiftClick(false);
}
function shiftKey(dir) {
  if (SH.pend) { if ((dir === 'up') === (SH.pend.row > 0)) neutral(); return; }
  if (dir === 'up') {
    if (SH.row === 1) { neutral(); SH.auto = { dir, t: 0.22, col: SH.col, row: -1 }; }
    else if (SH.row === 0) engage(SH.col, -1);
  } else if (dir === 'down') {
    if (SH.row === -1) { neutral(); SH.auto = { dir, t: 0.22, col: SH.col, row: 1 }; }
    else if (SH.row === 0) engage(SH.col, 1);
  } else if (SH.row === 0) SH.col = clamp(SH.col + (dir === 'left' ? -1 : 1), -1, 1);
}
function updateShifter(dt) {
  if (SH.pend && s.gear !== 'N') { SH.row = SH.pend.row; SH.pend = null; audio.shiftClick(true); }
  else if (SH.pend && !s.sync) SH.pend = null;
  if (SH.auto) {
    const a = SH.auto;
    if (!SH.held.has(a.dir === 'up' ? 'ArrowUp' : 'ArrowDown')) SH.auto = null;
    else if ((a.t -= dt) <= 0) {
      SH.auto = null;
      if (SH.row === 0 && !SH.pend && SH.col === a.col) engage(a.col, a.row);
    }
  }
}
function gatePt(e) {
  const L = SH.lay, r = CV.gear.el.getBoundingClientRect();
  return [(e.clientX - r.left - L.cx) / L.sx, (e.clientY - r.top - L.cy) / L.sy];
}
function dragTo(gx, gy) {
  gx = clamp(gx, -1.1, 1.1); gy = clamp(gy, -1, 1);
  if (SH.blocked) { SH.ky = clamp(gy, -0.42, 0.42); SH.kx = SH.col; if (Math.abs(gy) < 0.25) SH.blocked = false; return; }
  if (SH.pend) { SH.kx = SH.col; SH.ky = SH.pend.row < 0 ? clamp(gy, -0.55, 0) : clamp(gy, 0, 0.55); if (Math.abs(gy) < 0.3) neutral(); return; }
  if (Math.abs(SH.ky) > 0.08) { SH.kx = SH.col; SH.ky = gy; }
  else {
    const nc = clamp(Math.round(gx), -1, 1);
    if (Math.abs(gx - nc) < 0.24 && Math.abs(gy) > 0.08) { SH.col = nc; SH.kx = nc; SH.ky = gy; }
    else { SH.kx = clamp(gx, -1, 1); SH.ky = 0; SH.col = nc; }
  }
  const want = SH.ky < -0.6 ? -1 : SH.ky > 0.6 ? 1 : 0;
  if (SH.row === 0 && want !== 0) {
    if (!engage(SH.col, want)) { SH.ky = want * 0.42; SH.blocked = true; }
    else if (SH.pend) SH.ky = want * 0.55;
  } else if (SH.row !== 0 && Math.abs(SH.ky) < 0.4) neutral();
}
CV.gear.el.addEventListener('pointerdown', e => {
  audio.init(); if (!SH.lay) return;
  const [gx, gy] = gatePt(e), kx = SH.kx, ky = SH.ky;
  CV.gear.el.setPointerCapture(e.pointerId); e.preventDefault();
  if (Math.hypot((gx - kx) * SH.lay.sx, (gy - ky) * SH.lay.sy) < SH.lay.kr * 1.8) { SH.drag = { id: e.pointerId }; return; }
  for (const g in SLOT) {
    const [c, r] = SLOT[g];
    if (Math.hypot((gx - c) * SH.lay.sx, (gy - r * 1.32) * SH.lay.sy) < SH.lay.kr * 1.35) {
      if (SH.row !== 0) neutral(); SH.col = c; engage(c, r); return;
    }
  }
  if (Math.abs(gy) < 0.3 && SH.row === 0) SH.col = clamp(Math.round(gx), -1, 1);
});
CV.gear.el.addEventListener('pointermove', e => {
  if (SH.drag && SH.drag.id === e.pointerId) { const [gx, gy] = gatePt(e); dragTo(gx, gy); }
});
for (const ev of ['pointerup', 'pointercancel']) {
  CV.gear.el.addEventListener(ev, e => { if (SH.drag && SH.drag.id === e.pointerId) { SH.drag = null; SH.blocked = false; } });
}

/* ---------------- Scenario Loading & UI Updates ---------------- */
let faultSig = '';

function renderScenBar() {
  const el = $('scenTabs');
  if (!el.childElementCount) {
    SCN.forEach((sc, i) => {
      const b = document.createElement('button');
      b.className = 'sc-tab';
      b.innerHTML = `<span class="num">${i + 1}</span>${sc.name.toUpperCase()}<i></i>`;
      b.onclick = () => { b.blur(); audio.init(); transitionTo(i); };
      el.appendChild(b);
    });
  }
  [...el.children].forEach((b, i) => {
    b.classList.toggle('on', i === scnIdx);
    b.querySelector('i').className = best[SCN[i].id] || '';
  });
}

function renderFaultBoard() {
  const f = run.faults, sig = JSON.stringify(f);
  if (sig === faultSig) return;
  faultSig = sig;
  const total = Object.values(f).reduce((a, b) => a + b, 0);
  $('totalFaultBadge').textContent = total === 0 ? 'CLEAN RUN' : `${total} FAULT${total > 1 ? 'S' : ''}`;
  $('totalFaultBadge').className = 'badge-pill' + (total > 0 ? ' hot' : '');

  $('faultRows').innerHTML = Object.entries(f).map(([k, v]) => `
    <div class="lb-row${v > 0 ? ' hot' : ''}">
      <span class="lb-name">${k.toUpperCase()}</span>
      <span class="lb-dash"></span>
      <span class="lb-val">${v}</span>
    </div>
  `).join('');
}

function doFlash(word, kind = 'warn') {
  const el = $('callout');
  el.textContent = word.toUpperCase();
  el.className = `callout show ${kind}`;
  flash.t = 1.25;
}

function setXray(on) {
  xrayOn = on;
  $('xrayPanel').classList.toggle('open', on);
  $('btnXray').classList.toggle('on', on);
  if (on) resizeCanvases();
}

function setSync(on) {
  C.synchro = on;
  $('btnSync').classList.toggle('on', on);
  $('btnSync').textContent = on ? 'SYNCHRO' : 'CRASH BOX';
  if (!on && SH.pend) neutral();
  try { localStorage.setItem('clutch3d.sync', on ? '1' : '0'); } catch {}
}

function setMute(on) {
  audio.setMute(on);
  $('btnMute').classList.toggle('on', on);
  $('btnMute').textContent = on ? '♪ ON' : '♪ OFF';
}

/* Quick fade-to-black stage transition with instant camera jump at peak black */
function transitionTo(i) {
  const fade = $('fade');
  if (!fade || !world3d) { load(i); return; }
  clearTimeout(fadeTimer);
  clearTimeout(fadeOutTimer);
  transitioning = true;
  fade.classList.add('in');
  fadeTimer = setTimeout(() => {
    load(i);
    // Render one snapped frame while still black before lifting the curtain
    world3d.render(s, run, traffic, 0, 0, performance.now() * 0.001);
    transitioning = false;
    last = performance.now();
    fadeOutTimer = setTimeout(() => fade.classList.remove('in'), 30);
  }, 150);
}

function load(i) {
  scnIdx = (i + SCN.length) % SCN.length;
  scn = SCN[scnIdx];
  run = RUN.create(scn);
  const st = scn.start;
  s = PHYS.create({ v: st.v || 0, gear: st.gear || 'N' });
  world = scn.scene(scn);

  // Build traffic identical to clutch
  traffic = [];
  const r = rng(77 + scnIdx);
  const p0 = RUN.pose(run);
  for (const ln of scn.lanes || []) {
    for (let k = 0; k < ln.n; k++) {
      traffic.push({ lane: ln, x: ln.x, y: p0.y + (-1 + (2 * (k + r() * 0.6)) / ln.n) * 260, v: ln.v * (0.95 + r() * 0.1), c: pick(r, CARS) });
    }
  }
  for (const lt of scn.loopTraffic || []) {
    const L = run.legs[0].L;
    for (let k = 0; k < lt.n; k++) {
      traffic.push({ loop: lt, p: (L * (k + r() * 0.5)) / lt.n, v: lt.v * (0.9 + r() * 0.2), c: pick(r, CARS) });
    }
  }

  world3d.loadScenario(scn, world, traffic, run);

  SH.col = 0; SH.row = 0;
  if (s.gear !== 'N') { const sl = SLOT[s.gear]; SH.col = sl[0]; SH.row = sl[1]; }
  SH.kx = SH.col; SH.ky = SH.row; SH.drag = null; SH.shake = 0; SH.pend = null; SH.auto = null;
  prevGear = s.gear;
  hadLaunched = Math.abs(s.v) > 2;
  faultSig = '';
  flash.t = 0;
  $('callout').className = 'callout';
  $('over').classList.remove('show');

  $('scenTitle').textContent = scn.name.toUpperCase();
  $('scenGoal').textContent = scn.goal;
  $('mapLoc').textContent = scn.subtitle;
  renderScenBar();
  renderFaultBoard();
  chat.reset();
}

function finishOverlay() {
  const n = Object.values(run.faults).reduce((a, b) => a + b, 0), clean = n === 0;
  $('ov-word').textContent = clean ? 'CLEAN RUN' : 'STAGE COMPLETE';
  $('ov-word').className = 'ov-big' + (clean ? ' clean' : '');
  $('ov-sub').textContent = `${scn.subtitle}  ·  ${formatTime(run.t)}  ·  ${Math.round(run.smoothScore).toLocaleString()} PTS`;
  $('ov-chips').innerHTML = Object.entries(run.faults)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `<span class="ov-chip">${k.toUpperCase()} <b>${v}</b></span>`).join('') || '<span class="ov-chip clean">ZERO FAULTS · TEXTBOOK MANUAL</span>';
  $('over').classList.add('show');

  const prev = best[scn.id];
  if (clean || !prev) {
    best[scn.id] = clean ? 'clean' : (prev || 'done');
    try { localStorage.setItem('clutch3d.v1', JSON.stringify(best)); } catch {}
  }
  renderScenBar();
  audio.chime();
  chat.push(clean ? 'doneClean' : 'done', true);
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const rem = sec - m * 60;
  const ss = Math.floor(rem);
  const ms = Math.floor((rem - ss) * 1000);
  return `${m}:${String(ss).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/* ---------------- Controls & Buttons ---------------- */
const KMAP = { KeyQ: 'clutch', KeyW: 'brake', KeyE: 'gas' };

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  audio.init();
  if (KMAP[e.code]) { PED.keys[KMAP[e.code]] = true; e.preventDefault(); return; }
  if (e.code.startsWith('Arrow')) SH.held.add(e.code);
  if (e.repeat) return;
  const a = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
  if (a) { shiftKey(a); e.preventDefault(); return; }
  if (e.code === 'KeyR') { transitionTo(scnIdx); return; }
  if (e.code === 'KeyM') { setMute(!audio.AU.on); return; }
  if (e.code === 'KeyS') { setSync(!C.synchro); return; }
  if (e.code === 'KeyC') { setXray(!xrayOn); return; }
  if (e.code === 'KeyV' && world3d) {
    const mode = world3d.cycleCamera();
    $('btnCam').textContent = `CAM: ${mode}`;
    return;
  }
  const n = /^Digit([1-9])$/.exec(e.code);
  if (n && +n[1] <= SCN.length) transitionTo(+n[1] - 1);
});
addEventListener('keyup', e => { if (KMAP[e.code]) PED.keys[KMAP[e.code]] = false; SH.held.delete(e.code); });
addEventListener('blur', () => { for (const k of PEDALS) PED.keys[k] = false; PED.ptr.clear(); SH.held.clear(); });

$('btnSync').onclick = e => { e.currentTarget.blur(); setSync(!C.synchro); };
$('btnXray').onclick = e => { e.currentTarget.blur(); setXray(!xrayOn); };
$('btnCam').onclick = e => {
  e.currentTarget.blur();
  if (!world3d) return;
  const mode = world3d.cycleCamera();
  $('btnCam').textContent = `CAM: ${mode}`;
};
$('btnRestart').onclick = e => { e.currentTarget.blur(); transitionTo(scnIdx); };
$('btnMute').onclick = e => { e.currentTarget.blur(); audio.init(); setMute(!audio.AU.on); };
$('ov-retry').onclick = () => transitionTo(scnIdx);
$('ov-next').onclick = () => transitionTo(scnIdx + 1);

try { if (localStorage.getItem('clutch3d.sync') === '0') setSync(false); } catch {}

/* ---------------- Resize ---------------- */
function resizeCanvases() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  if (world3d) world3d.resize(window.innerWidth, window.innerHeight);
  for (const k in CV) {
    const c = CV[k], r = c.el.getBoundingClientRect();
    c.w = Math.max(1, r.width); c.h = Math.max(1, r.height);
    c.el.width = Math.round(c.w * dpr); c.el.height = Math.round(c.h * dpr);
  }
}
addEventListener('resize', resizeCanvases);

/* ---------------- Traffic Update ---------------- */
function updateTraffic(dt, py) {
  for (const c of traffic) {
    if (c.lane) {
      c.y += (c.lane.dir > 0 ? -c.v : c.v) * dt;
      if (c.y < py - 280) c.y += 560;
      else if (c.y > py + 280) c.y -= 560;
    } else {
      const L = run.legs[0].L;
      c.p = (c.p + c.v * dt + L) % L;
    }
  }
}

/* ---------------- Top-Center Clutch/Overdrive Telemetry ---------------- */
function updateOverdriveHUD() {
  const e = PHYS.engage(s.clutch);
  const label = $('odLabel');
  const ring = $('odRingFill');
  const score = $('odScore');

  score.textContent = Math.round(run.smoothScore).toLocaleString();

  let status = '+ COMPOSURE';
  let cls = '';
  let fill = clamp(e, 0, 1);
  if (!s.running) {
    status = s.crank > 0 ? 'CRANKING ENGINE...' : 'STALLED · HOLD CLUTCH [Q]';
    cls = 'bad';
    fill = s.crank > 0 ? (1 - s.crank / 0.9) : 0;
  } else if (s.sync) {
    status = `SYNCHRONIZING GEAR ${s.sync}`;
    cls = 'cool';
    fill = 0.65;
  } else if (s.gear !== 'N' && !s.locked && e > 0.02 && e < 0.98) {
    status = '+ BITE ZONE · SLIPPING';
    cls = 'warm';
  } else if (s.gear !== 'N' && s.locked && Math.abs(s.v) > 2) {
    status = C.synchro ? '+ OVERDRIVE · LOCKED' : '+ CRASH BOX · LOCKED';
    cls = 'good';
  }

  label.textContent = status;
  label.className = 'od-label ' + cls;
  // SVG circle dashoffset (circumference ~ 157)
  ring.style.strokeDashoffset = String(157 * (1 - fill));
}

/* ---------------- Main Frame Loop ---------------- */
let last = performance.now();
function frame(t) {
  const dt = clamp((t - last) / 1000, 0, 0.05);
  last = t;
  if (transitioning) {
    requestAnimationFrame(frame);
    return;
  }

  updatePedals(dt);
  updateShifter(dt);

  // Exact 500 Hz physics substeps (identical to original clutch!)
  const n = Math.max(1, Math.ceil(dt / 0.002)), h = dt / n;
  let fd = 0;
  for (let i = 0; i < n; i++) {
    PHYS.step(s, h);
    RUN.step(run, s, h);
    fd += s.Fd;
  }
  s.FdAvg = fd / n;
  RUN.frame(run, s, dt);

  // Physics events
  for (const ev of s.events) {
    if (ev === 'stall') { RUN.fault(run, 'Stall'); audio.thud(40, 0.35); vis.shake = 0.28; }
    else if (ev === 'start') { audio.thud(70, 0.16); }
    else if (ev === 'grind') { SH.pend = null; grind(); }
    else if (ev === 'revmatch') {
      doFlash('REV MATCHED', 'good');
      run.smoothScore += 450;
      chat.push('revmatch', true);
    }
  }
  s.events.length = 0;

  // Detect clean launch & clean upshifts for spectator chat!
  if (!hadLaunched && Math.abs(s.v) > 4.2 && s.locked && run.faults.Stall === 0 && run.faults.Jerk === 0) {
    hadLaunched = true;
    chat.push('launch');
  }
  if (s.gear !== prevGear && s.gear !== 'N' && Math.abs(s.v) > 3) {
    if (Math.abs(s.jF) < 9) chat.push('shift');
  }
  prevGear = s.gear;

  // Run events
  for (const ev of run.events) {
    if (ev === 'done') finishOverlay();
    else if (ev === 'turn') { doFlash('SWITCH DIRECTION', 'good'); }
    else if (ev === 'lap') { doFlash(`LAP ${run.laps} COMPLETE`, 'good'); }
    else {
      const kind = ev === 'Stall' || ev === 'Grind' || ev === 'Bump' ? 'bad' : 'warn';
      doFlash(ev, kind);
      chat.push(ev, true);
      if (ev === 'Bump') { audio.thud(50, 0.6); vis.shake = 0.45; }
      if (ev === 'Jerk') vis.shake = 0.30;
    }
  }
  run.events.length = 0;

  if (flash.t > 0) {
    flash.t -= dt;
    if (flash.t <= 0) $('callout').className = 'callout';
  }
  vis.shake = Math.max(0, vis.shake - dt);

  updateTraffic(dt, RUN.pose(run).y);
  audio.frame(s);

  // Render photorealistic 3D world
  world3d.render(s, run, traffic, dt, vis.shake, t * 0.001);

  // Update DOM HUD counters
  $('speedVal').textContent = String(Math.round(Math.abs(s.v) * MPH));
  const pct = Math.round(RUN.progress(run) * 100);
  $('progVal').textContent = `${pct}`;
  $('timerVal').textContent = formatTime(run.t);
  renderFaultBoard();
  updateOverdriveHUD();

  // Render Canvas HUD widgets
  drawTach(CV.tach, dpr, s, SH);
  drawMinimap(CV.map, dpr, run, world, traffic);
  drawPedals(CV.ped, dpr, s, PED);
  drawShifter(CV.gear, dpr, s, SH, dt);
  if (xrayOn) drawMech(CV.mech, dpr, s, vis, dt);

  requestAnimationFrame(frame);
}

async function boot() {
  const bar = $('loadBar');
  const txt = $('loadTxt');
  const assets = await loadAllAssets((p, key) => {
    if (bar) bar.style.width = `${Math.round(p * 100)}%`;
    if (txt) txt.textContent = `LOADING ${key.toUpperCase()} (${Math.round(p * 100)}%)`;
  });
  world3d = createWorld3D($('gl'), assets);
  resizeCanvases();
  load(0);
  const ov = $('loader');
  if (ov) ov.classList.add('hide');
  requestAnimationFrame(t => { last = t; frame(t); });
}

boot();
