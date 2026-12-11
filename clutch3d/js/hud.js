// Clutch 3D — Midnight Collective Arcade HUD + Sober Telemetry Instruments
// Renders: Minimalist Tachometer (with dual needles & ghost rev-match windows),
// Night Minimap, Interactive Pedals (with bite wedge), Gated H-Pattern Shifter,
// Toggleable Mechanical Cutaway X-Ray, and Live Sober Spectator Chat.

import { PHYS, RAIL, RUN, clamp } from './sim.js';

const C = PHYS.C, RPM = PHYS.RPM;
export const SLOT = { '1': [-1, -1], '2': [-1, 1], '3': [0, -1], '4': [0, 1], '5': [1, -1], R: [1, 1] };
export const gearAt = (c, r) => Object.keys(SLOT).find(k => SLOT[k][0] === c && SLOT[k][1] === r);
export const PEDALS = ['clutch', 'brake', 'gas'];
export const PKEY = { clutch: 'Q', brake: 'W', gas: 'E' };
export const PNAME = { clutch: 'CLUTCH', brake: 'BRAKE', gas: 'GAS' };

const shadeCache = {};
function shade(hex, f) {
  const k = hex + f; if (shadeCache[k]) return shadeCache[k];
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return (shadeCache[k] = `rgb(${r | 0},${g | 0},${b | 0})`);
}

/* ============================================================================
   1. BOTTOM-RIGHT TACHOMETER (Screenshot-styled orange arc + dual clutch needles)
   ============================================================================ */
export function drawTach(cv, dpr, s, SH) {
  const { ctx, w: W, h: H } = cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const cx = W * 0.5, cy = H * 0.48;
  const R = Math.min(W, H) * 0.43;
  const a0 = Math.PI * 0.72, span = Math.PI * 1.56;
  const ang = r => a0 + span * clamp(r / 8000, 0, 1);
  const rpm = Math.abs(s.we * RPM);
  const wdRpm = Math.abs(s.wd * RPM);

  // Subtle dark radial backing
  const bg = ctx.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 1.05);
  bg.addColorStop(0, 'rgba(18,12,10,0.48)');
  bg.addColorStop(1, 'rgba(10,8,8,0.12)');
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.fillStyle = bg; ctx.fill();

  // Outer sleek orange track arc (like the reference screenshot!)
  ctx.beginPath();
  ctx.arc(cx, cy, R, a0, a0 + span);
  ctx.strokeStyle = 'rgba(235,92,42,0.38)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Redline zone
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.94, ang(6800), ang(8000));
  ctx.strokeStyle = 'rgba(255,58,42,0.85)';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Live glowing RPM fill arc
  if (rpm > 50) {
    ctx.beginPath();
    ctx.arc(cx, cy, R, a0, ang(rpm));
    ctx.strokeStyle = rpm > 6500 ? '#ff3a28' : '#ff6b2b';
    ctx.lineWidth = 3.5;
    ctx.shadowColor = '#ff5a1f';
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Neutral rev-match target ghost windows (clutch's signature sober feature!)
  if (s.gear === 'N') {
    const tw = C.matchW * RPM;
    for (const r of [-1, 1]) {
      const g = gearAt(SH.col, r);
      if (!g || (g === 'R' && s.v > 0.5) || (g !== 'R' && s.v < -0.5)) continue;
      const tgt = Math.abs(s.v / C.r * PHYS.ratio(g) * RPM);
      const ref = PHYS.engage(s.clutch) > 0.03 ? rpm : wdRpm;
      const ok = Math.abs(ref - tgt) <= tw;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.87, ang(Math.max(0, tgt - tw)), ang(tgt + tw));
      ctx.strokeStyle = ok ? 'rgba(114,225,144,0.95)' : 'rgba(82,199,221,0.58)';
      ctx.lineWidth = 5;
      ctx.stroke();

      const a = ang(tgt);
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72);
      ctx.strokeStyle = ok ? 'rgba(114,225,144,0.85)' : 'rgba(82,199,221,0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = ok ? '#72e190' : '#52c7dd';
      ctx.font = '700 10px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(g, cx + Math.cos(a) * R * 0.62, cy + Math.sin(a) * R * 0.62);
    }
  }

  // Ticks & numerals 0..8
  ctx.font = `600 ${Math.max(9, R * 0.16)}px "Barlow Condensed", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 8; i++) {
    const a = ang(i * 1000);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98);
    ctx.lineTo(cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86);
    ctx.strokeStyle = i >= 7 ? '#ff4433' : 'rgba(255,150,95,0.68)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = i >= 7 ? '#ff5442' : 'rgba(245,162,112,0.82)';
    ctx.fillText(String(i), cx + Math.cos(a) * R * 0.74, cy + Math.sin(a) * R * 0.74);
  }

  // Cyan gearbox input shaft needle (shorter)
  const aw = ang(wdRpm);
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(aw) * R * 0.25, cy + Math.sin(aw) * R * 0.25);
  ctx.lineTo(cx + Math.cos(aw) * R * 0.78, cy + Math.sin(aw) * R * 0.78);
  ctx.strokeStyle = 'rgba(82,199,221,0.9)';
  ctx.lineWidth = 2.0; ctx.lineCap = 'round';
  ctx.stroke();

  // Bright amber-orange engine RPM needle
  const ae = ang(rpm);
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(ae) * R * 0.22, cy + Math.sin(ae) * R * 0.22);
  ctx.lineTo(cx + Math.cos(ae) * R * 0.93, cy + Math.sin(ae) * R * 0.93);
  ctx.strokeStyle = '#ff6a28';
  ctx.lineWidth = 2.8; ctx.lineCap = 'round';
  ctx.shadowColor = '#ff5218'; ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Big condensed Gear Number in center (just like the screenshot!)
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(R * 0.62)}px "Barlow Condensed", sans-serif`;
  ctx.fillStyle = s.gear === 'R' ? '#ff4e42' : s.gear === 'N' ? 'rgba(220,215,205,0.62)' : '#ff6b2b';
  ctx.fillText(s.sync ? s.sync : s.gear, cx, cy + R * 0.08);

  // Subtle shift chevron icon left of gear number (homage to screenshot's >> indicator)
  if (s.sync || (s.running && rpm > 5600 && s.gear !== '5' && s.gear !== 'R')) {
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.015);
    ctx.fillStyle = `rgba(255,107,43,${pulse})`;
    ctx.font = `800 ${Math.round(R * 0.28)}px sans-serif`;
    ctx.fillText('»', cx - R * 0.36, cy + R * 0.05);
  }

  // Three tiny pill indicator lamps at bottom (matching screenshot's 3 pills under tach!)
  const py = cy + R * 0.95;
  const pills = [
    { on: !s.running, col: '#ff3b30', dim: 'rgba(255,255,255,0.18)' }, // Stall
    { on: s.crank > 0 && ((performance.now() / 120) | 0) % 2 === 0, col: '#ffd24c', dim: 'rgba(255,255,255,0.18)' }, // Crank
    { on: C.synchro, col: '#ff963c', dim: 'rgba(255,255,255,0.18)' }, // Synchro active
  ];
  pills.forEach((p, idx) => {
    const px = cx + (idx - 1) * 14;
    ctx.fillStyle = p.on ? p.col : p.dim;
    ctx.beginPath();
    ctx.roundRect(px - 5, py - 2.5, 10, 5, 2.5);
    ctx.fill();
  });
}

/* ============================================================================
   2. BOTTOM-LEFT NIGHT MINIMAP (Screenshot-styled white road lines + golden arrow)
   ============================================================================ */
export function drawMinimap(cv, dpr, run, world, traffic) {
  const { ctx, w: W, h: H } = cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const q = RUN.pose(run);
  const cx = W * 0.5, cy = H * 0.54;
  const sc = 0.92; // px per meter

  ctx.save();
  // Circular vignette clip so map floats cleanly like the screenshot!
  ctx.beginPath();
  ctx.arc(cx, cy, Math.min(W, H) * 0.46, 0, Math.PI * 2);
  ctx.clip();

  // Subtle dark frosted glow behind streets
  const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.min(W, H) * 0.48);
  bg.addColorStop(0, 'rgba(12,10,9,0.58)');
  bg.addColorStop(1, 'rgba(12,10,9,0.0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Rotate map so car always points UP (north-up feels clean on straight/turn, heading-up feels arcade!)
  ctx.translate(cx, cy);
  ctx.rotate(-(q.h + Math.PI / 2));
  ctx.scale(sc, sc);
  ctx.translate(-q.x, -q.y);

  // Draw streets as crisp semi-transparent white ribbons
  for (const o of world) {
    if (o.t === 'rect' && o.kind === 'asph') {
      ctx.fillStyle = 'rgba(235,230,220,0.22)';
      ctx.fillRect(o.x, o.y, o.w, o.h);
    } else if (o.t === 'road' && o.c === '#3a3d43') {
      ctx.beginPath();
      o.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = 'rgba(235,230,220,0.26)';
      ctx.lineWidth = o.w; ctx.lineJoin = 'round';
      ctx.stroke();
    } else if (o.t === 'bldg') {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(o.x, o.y, o.w, o.h);
    }
  }

  // Remaining route polyline in bright crisp white
  const P = run.legs[run.k], spec = run.scn.legs[run.k];
  ctx.beginPath();
  const pEnd = spec.end === 'loop' ? P.L : P.L;
  const pStart = spec.end === 'loop' ? 0 : Math.max(P.pmin, run.p);
  for (let p = pStart; p <= pEnd; p += 2) {
    const pt = RAIL.at(P, Math.min(p, pEnd));
    p === pStart ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.stroke();

  // Destination / turn target dot
  if (spec.end !== 'loop') {
    const endPt = RAIL.at(P, P.L);
    ctx.fillStyle = '#52e88a';
    ctx.beginPath(); ctx.arc(endPt.x, endPt.y, 4.2, 0, Math.PI * 2); ctx.fill();
  }

  // Traffic dots
  ctx.fillStyle = 'rgba(255,105,80,0.75)';
  for (const c of traffic) {
    let tx, ty;
    if (c.lane) { tx = c.x; ty = c.y; }
    else {
      const L0 = run.legs[0], p = RAIL.at(L0, c.p), off = c.loop.off;
      tx = p.x + Math.sin(p.h) * off; ty = p.y - Math.cos(p.h) * off;
    }
    ctx.beginPath(); ctx.arc(tx, ty, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();

  // Golden player directional chevron (always pointing up at center, matching screenshot!)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#ffb638';
  ctx.shadowColor = '#ff8800'; ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-6.5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Tiny "N" compass indicator at top
  ctx.fillStyle = 'rgba(240,232,220,0.6)';
  ctx.font = '700 9px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  const northA = -(q.h + Math.PI / 2) - Math.PI / 2;
  const nr = Math.min(W, H) * 0.44;
  ctx.fillText('N', cx + Math.cos(northA) * nr, cy + Math.sin(northA) * nr + 3);
}

/* ============================================================================
   3. INTERACTIVE PEDALS CANVAS (Retains exact bite-zone engagement wedge!)
   ============================================================================ */
export function drawPedals(cv, dpr, s, PED) {
  const { ctx, w: W, h: H } = cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const fsz = clamp(H * 0.085, 9, 13);
  const top = H * 0.10, travel = H * 0.48;
  const padW = Math.min(W * 0.17, H * 0.34), padH = padW * 0.58;
  const xs = [W * 0.25, W * 0.53, W * 0.79];
  PED.lay = { top, travel, colW: W * 0.26, p: PEDALS.map((k, i) => ({ k, cx: xs[i] })) };

  const t = performance.now() / 1000;
  const stallHint = !s.running && s.gear !== 'N' && s.clutch < 0.8;

  PEDALS.forEach((k, i) => {
    const cx = xs[i], d = s[k], gas = k === 'gas';
    const pw = gas ? padW * 0.65 : padW, ph0 = gas ? padH * 1.48 : padH, ph = ph0 * (1 - 0.3 * d);
    const y = top + d * travel;

    // Track
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = pw * 0.48; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, top + ph0 * 0.5); ctx.lineTo(cx, top + travel + ph0 * 0.4); ctx.stroke();

    // Metal arm
    const ag = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
    ag.addColorStop(0, '#3a3d45'); ag.addColorStop(0.5, '#767c88'); ag.addColorStop(1, '#3a3d45');
    ctx.fillStyle = ag;
    ctx.fillRect(cx - pw * 0.08, 0, pw * 0.16, y + ph * 0.5);

    // Pad
    const active = PED.keys[k] || [...PED.ptr.values()].some(v => v.k === k);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.roundRect(cx - pw / 2 + 2, y + 4, pw, ph, pw * 0.14); ctx.fill();

    const pg = ctx.createLinearGradient(0, y, 0, y + ph);
    pg.addColorStop(0, '#3c404a'); pg.addColorStop(1, '#20232a');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.roundRect(cx - pw / 2, y, pw, ph, pw * 0.14); ctx.fill();

    ctx.strokeStyle = active ? '#ff8b38' : stallHint && k === 'clutch' ? `rgba(255,80,68,${0.5 + 0.5 * Math.sin(t * 8)})` : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = active || (stallHint && k === 'clutch') ? 2 : 1;
    ctx.stroke();

    // Grip grooves
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    for (let g = 1; g < 5; g++) {
      const gy = y + (ph * g) / 5;
      ctx.fillRect(cx - pw * 0.34, gy - 0.8, pw * 0.68, 1.6);
    }

    ctx.fillStyle = active ? '#ffa24c' : '#c6cbd4';
    ctx.font = `700 ${fsz * 1.15}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(PKEY[k], cx, y + ph / 2);

    ctx.fillStyle = 'rgba(230,222,210,0.58)';
    ctx.font = `600 ${fsz * 0.92}px "Barlow Condensed", sans-serif`;
    ctx.fillText(PNAME[k], cx, H - fsz * 0.75);

    // Depth bar
    const bx = cx + pw * 0.5 + 6, bw = 3.5;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(bx, top, bw, travel + ph0 * 0.5);
    ctx.fillStyle = k === 'brake' ? '#ff5247' : k === 'gas' ? '#62e088' : '#ff9838';
    ctx.fillRect(bx, top, bw, d * (travel + ph0 * 0.5));
  });

  // Clutch engagement wedge (exact bite point feedback from clutch!)
  const cx = xs[0], wx = cx - padW / 2 - 10, wedge = Math.min(20, W * 0.08);
  const yAt = dd => top + dd * travel + (padH * (1 - 0.3 * dd)) / 2;
  for (let i = 0; i < 48; i++) {
    const d0 = i / 48, d1 = (i + 1) / 48, e = PHYS.engage((d0 + d1) / 2);
    ctx.fillStyle = e >= 0.999 ? 'rgba(98,224,136,0.72)' : e > 0 ? `rgba(255,${100 + (e * 105) | 0},45,${0.4 + 0.55 * e})` : 'rgba(255,255,255,0.08)';
    const w = Math.max(2, e * wedge);
    ctx.fillRect(wx - w, yAt(d0), w, yAt(d1) - yAt(d0) + 0.6);
  }
  const my = yAt(s.clutch);
  ctx.fillStyle = '#fff3e0';
  ctx.beginPath(); ctx.moveTo(wx + 2, my); ctx.lineTo(wx + 7, my - 4); ctx.lineTo(wx + 7, my + 4); ctx.closePath(); ctx.fill();
  ctx.fillRect(wx - wedge - 2, my - 1, wedge + 4, 2);
}

/* ============================================================================
   4. INTERACTIVE GATED H-PATTERN SHIFTER
   ============================================================================ */
export function drawShifter(cv, dpr, s, SH, dt) {
  const { ctx, w: W, h: H } = cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const cx = W * 0.5, cy = H * 0.5, m = Math.min(W, H);
  const sx = Math.min(W * 0.23, m * 0.38), sy = Math.min(H * 0.25, m * 0.26);
  const kr = Math.max(12, Math.min(sx, sy) * 0.36);
  SH.lay = { cx, cy, sx, sy, kr };

  if (!SH.drag) {
    const k = Math.min(1, dt * 18);
    const ty = SH.pend ? SH.pend.row * 0.55 : SH.row;
    SH.kx += (SH.col - SH.kx) * k;
    SH.ky += (ty - SH.ky) * k;
  }
  SH.shake = Math.max(0, SH.shake - dt);

  // Brushed dark alloy gate plate
  ctx.fillStyle = 'rgba(28,31,38,0.75)';
  ctx.beginPath(); ctx.roundRect(cx - sx * 1.56, cy - sy * 1.66, sx * 3.12, sy * 3.32, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,165,95,0.22)'; ctx.lineWidth = 1; ctx.stroke();

  // Machined H-gate slots
  ctx.strokeStyle = '#07080a'; ctx.lineWidth = kr * 0.6; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - sx, cy); ctx.lineTo(cx + sx, cy);
  for (const c of [-1, 0, 1]) { ctx.moveTo(cx + c * sx, cy - sy); ctx.lineTo(cx + c * sx, cy + sy); }
  ctx.stroke();

  // Gear numerals
  ctx.font = `700 ${clamp(kr * 0.96, 12, 19)}px "Barlow Condensed", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const g in SLOT) {
    const [c, r] = SLOT[g];
    ctx.fillStyle = s.gear === g ? (g === 'R' ? '#ff5247' : '#ff9436') : 'rgba(215,212,205,0.48)';
    ctx.fillText(g, cx + c * sx, cy + r * sy * 1.32);
  }

  // Leather boot + metallic shift knob
  const sh = SH.shake > 0 ? (Math.random() - 0.5) * kr * 0.55 : 0;
  const kx = cx + SH.kx * sx + sh, ky = cy + SH.ky * sy + sh * 0.6;
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const x = cx + (kx - cx) * t * 0.85, y = cy + (ky - cy) * t * 0.85;
    const r = kr * (1.85 - t * 0.95);
    ctx.fillStyle = i % 2 ? 'rgba(20,22,26,0.9)' : 'rgba(28,31,36,0.9)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath(); ctx.arc(kx + kr * 0.16, ky + kr * 0.25, kr, 0, Math.PI * 2); ctx.fill();

  const kg = ctx.createRadialGradient(kx - kr * 0.35, ky - kr * 0.4, kr * 0.1, kx, ky, kr);
  kg.addColorStop(0, SH.shake > 0 ? '#ff9d92' : '#7a808d');
  kg.addColorStop(1, SH.shake > 0 ? '#8c1d18' : '#1b1d22');
  ctx.fillStyle = kg;
  ctx.beginPath(); ctx.arc(kx, ky, kr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = SH.drag ? '#ff9436' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.4; ctx.stroke();

  // Tiny H on knob
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.1; const hk = kr * 0.32;
  ctx.beginPath(); ctx.moveTo(kx - hk, ky); ctx.lineTo(kx + hk, ky);
  for (const c of [-1, 0, 1]) { ctx.moveTo(kx + c * hk, ky - hk * 0.8); ctx.lineTo(kx + c * hk, ky + hk * 0.8); }
  ctx.stroke();
}

/* ============================================================================
   5. TOGGLEABLE DRIVETRAIN CUTAWAY X-RAY (Faithful from clutch!)
   ============================================================================ */
const visRate = w => Math.sign(w) * Math.log2(1 + Math.abs(w * RPM) / 400) * Math.PI * 2;
const MW = '#a8927c', MW2 = '#82705e', MC = '#62a4be', MC2 = '#477b91', MS = '#4a5059', MO = '#7aa86a';

export function drawMech(cv, dpr, s, vis, dt) {
  const { ctx, w: W, h: H } = cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const u = Math.min(W / 124, H / 86), ox = (W - 124 * u) / 2, oy = (H - 86 * u) / 2 + 45 * u;
  const X = x => ox + x * u, Y = r => oy - r * u;
  const c = s.clutch, e = PHYS.engage(c), G = PHYS.ratio(s.gear);

  vis.eng += visRate(s.we) * dt;
  vis.disc += visRate(s.wd) * dt;
  vis.out += visRate((s.v / C.r) * C.fd) * dt;
  vis.wheel += visRate(s.v / C.r) * dt;

  const rpm = s.we * RPM;
  const lug = s.running && s.locked && G !== 0 && rpm < 1000 ? (1000 - rpm) / 600 : 0;
  const jit = (s.crank > 0 ? 0.5 : 0) + lug * 0.6;
  const ex = jit ? (Math.random() - 0.5) * jit : 0;

  const rect = (x0, x1, r0, r1, fill, stroke) => {
    ctx.beginPath(); ctx.rect(X(x0), Y(r1), (x1 - x0) * u, (r1 - r0) * u);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(0.8, u * 0.18); ctx.stroke(); }
  };
  const both = (x0, x1, r0, r1, fill, stroke) => { rect(x0, x1, r0, r1, fill, stroke); rect(x0, x1, -r1, -r0, fill, stroke); };
  const marks = (x0, x1, R, ph, n, col, rmin = 0) => {
    for (let k = 0; k < n; k++) {
      const th = ph + (k * Math.PI * 2) / n, sn = Math.sin(th); if (sn <= 0) continue;
      const y = R * Math.cos(th); if (Math.abs(y) < rmin) continue;
      ctx.globalAlpha = 0.25 + 0.75 * sn; ctx.fillStyle = k === 0 ? '#fff' : col;
      ctx.fillRect(X(x0), Y(y) - u * 0.35, (x1 - x0) * u, u * 0.7);
    }
    ctx.globalAlpha = 1;
  };
  const marksAt = (x0, x1, cy, R, ph, n, col) => {
    for (let k = 0; k < n; k++) {
      const th = ph + (k * Math.PI * 2) / n, sn = Math.sin(th); if (sn <= 0) continue;
      ctx.globalAlpha = 0.25 + 0.75 * sn; ctx.fillStyle = k === 0 ? '#fff' : col;
      ctx.fillRect(X(x0), Y(cy + R * Math.cos(th)) - u * 0.3, (x1 - x0) * u, u * 0.6);
    }
    ctx.globalAlpha = 1;
  };
  const line = (pts, col, w) => {
    ctx.beginPath(); pts.forEach(([x, r], i) => (i ? ctx.lineTo(X(x), Y(r)) : ctx.moveTo(X(x), Y(r))));
    ctx.strokeStyle = col; ctx.lineWidth = w * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  };

  const heat = clamp(s.heat, 0, 1);
  const lift = Math.max(0, (c - PHYS.BITE1) / (1 - PHYS.BITE1)) * 1.8;
  const bt = c * 6;

  // Bell housing
  ctx.beginPath();
  [[12, 37], [46, 37], [56, 22], [61, 14], [61, -14], [56, -22], [46, -37], [12, -37]].forEach(([x, r], i) => (i ? ctx.lineTo(X(x), Y(r)) : ctx.moveTo(X(x), Y(r))));
  ctx.closePath();
  ctx.fillStyle = 'rgba(150,145,140,0.06)'; ctx.fill(); ctx.strokeStyle = 'rgba(200,175,145,0.28)'; ctx.lineWidth = u * 0.3; ctx.stroke();

  // Engine + Flywheel
  ctx.save(); ctx.translate(ex * u, 0);
  rect(1, 12, -30, 30, '#262b32', '#424954');
  for (let i = 0; i < 6; i++) { const y = -24 + i * 9.6; rect(2.5, 10.5, y - 1.2, y + 1.2, '#313740'); }
  both(12, 17.2, 0, 4, MW2); rect(12, 17.2, -4, 4, MW2);
  marks(12, 17.2, 4, vis.eng, 4, '#d9c5af');
  rect(17, 24, -31, 31, MW, shade(MW, -0.35));
  rect(17, 24, -31, -28.6, MW2); rect(17, 24, 28.6, 31, MW2);
  marks(17, 24, 30, vis.eng, 14, '#e6d3bd');
  if (heat > 0.02) { ctx.fillStyle = `rgba(255,${(120 - heat * 60) | 0},35,${heat * 0.9})`; ctx.fillRect(X(23.2), Y(27), u * 0.85, u * 54); }
  ctx.restore();

  // Starter
  vis.stx += ((s.crank > 0 ? 1 : 0) - vis.stx) * Math.min(1, dt * 14);
  if (s.crank > 0) vis.st += dt * 30;
  rect(2, 13, -38, -33.2, '#363c45', '#59616c');
  const spx = 14.3 + vis.stx * 3.4;
  rect(13, spx, -35.2, -34, '#7a828d');
  rect(spx, spx + 2.2, -34.3, -30.9, s.crank > 0 ? '#ffbd4a' : '#8b8f96');
  marksAt(spx, spx + 2.2, -32.6, 1.7, vis.st, 4, '#fff');

  // Input shaft + Friction disc
  const dl = 24 + lift * 0.45;
  rect(dl + 0.3, 97, -2.4, 2.4, MC2, shade(MC2, -0.3));
  marks(dl + 0.3, 97, 2.4, vis.disc, 3, '#c8ecf7');
  both(37, 52, 2.9, 4.1, MS);
  const lin = heat > 0.02 ? `rgb(${(107 + heat * 148) | 0},${(90 + heat * 40) | 0},${(72 - heat * 30) | 0})` : '#73604c';
  both(dl, dl + 1.3, 15, 27, lin); both(dl + 2.1, dl + 3.4, 15, 27, lin);
  both(dl + 1.3, dl + 2.1, 5.5, 27, MC);
  both(dl + 0.3, dl + 4.6, 2.4, 6, MC2, shade(MC2, -0.3));
  marks(dl, dl + 3.4, 26, vis.disc, 10, '#c8ecf7', 15);

  // Pressure plate + Diaphragm spring
  ctx.save(); ctx.translate(ex * u, 0);
  const pl = 27.4 + lift;
  both(pl, pl + 3.6, 13, 27, MW, shade(MW, -0.35));
  both(pl + 3.6, pl + 4.3, 23.8, 25.2, MW2);
  marks(pl, pl + 3.6, 26, vis.eng, 10, '#e6d3bd', 13);
  if (heat > 0.02) {
    ctx.fillStyle = `rgba(255,${(120 - heat * 60) | 0},35,${heat * 0.75})`;
    for (const sg of [1, -1]) ctx.fillRect(X(pl), Y(sg > 0 ? 27 : -15), u * 0.75, u * 12);
  }
  for (const sg of [1, -1]) {
    line([[24.4, sg * 30.2], [37, sg * 30.2], [37, sg * 20.5]], MW2, 1.1);
    rect(24, 25.2, sg > 0 ? 28.4 : -31, sg > 0 ? 31 : -28.4, MW2);
    ctx.beginPath(); ctx.arc(X(36), Y(sg * 21.6), u * 0.8, 0, 7); ctx.fillStyle = '#d4bc8e'; ctx.fill();
    const tip = 41.5 - bt;
    line([[pl + 4.3, sg * 24.5], [36, sg * 21.6], [tip, sg * 6.6]], '#d6c196', 0.9);
    if (e > 0.02) {
      const L = 1.2 + e * 3.2;
      ctx.strokeStyle = `rgba(255,154,56,${0.4 + 0.6 * e})`; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = u * 0.48;
      const ay = sg * 19.5, x0 = pl + 5.2 + L, x1 = pl + 5.2;
      ctx.beginPath(); ctx.moveTo(X(x0), Y(ay)); ctx.lineTo(X(x1 + 0.8), Y(ay)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(x1), Y(ay)); ctx.lineTo(X(x1 + 1.3), Y(ay) + u * 0.9); ctx.lineTo(X(x1 + 1.3), Y(ay) - u * 0.9); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();

  // Release bearing & fork
  const tip = 41.5 - bt;
  both(tip, tip + 3.6, 4.3, 9.5, '#5b626c', '#7a828d');
  for (const sg of [1, -1]) { ctx.beginPath(); ctx.arc(X(tip + 1.8), Y(sg * 6.9), u * 1.1, 0, 7); ctx.fillStyle = '#9aa2ad'; ctx.fill(); }
  const C0 = [tip + 4.1, -8.6], PV = [52, -21], d = [PV[0] - C0[0], PV[1] - C0[1]], E = [PV[0] + d[0] * 1.15, PV[1] + d[1] * 1.15];
  line([C0, E], '#6a717c', 1.6);
  ctx.beginPath(); ctx.arc(X(PV[0]), Y(PV[1]), u * 1.3, 0, 7); ctx.fillStyle = '#8a929c'; ctx.fill();
  const body0 = 61.5;
  line([E, [body0, E[1]]], '#a5adb7', 0.7);
  rect(body0, body0 + 8, E[1] - 2.1, E[1] + 2.1, '#3e454e', '#5d6570');
  const pres = clamp(c, 0, 1);
  line([[body0 + 8, E[1]], [body0 + 10, E[1]], [body0 + 10, -50]], `rgba(${(80 + pres * 165) | 0},${(160 - pres * 50) | 0},${(210 - pres * 130) | 0},.9)`, 0.65);

  // Two-shaft transaxle gearbox
  ctx.beginPath();
  [[62, 15], [99.5, 15], [99.5, 16.5], [108.5, 16.5], [108.5, -21], [104, -23], [104, -32.5], [62, -32.5]].forEach(([x, r], i) => (i ? ctx.lineTo(X(x), Y(r)) : ctx.moveTo(X(x), Y(r))));
  ctx.closePath();
  ctx.fillStyle = 'rgba(90,98,110,0.14)'; ctx.fill(); ctx.strokeStyle = 'rgba(200,175,145,0.32)'; ctx.lineWidth = u * 0.3; ctx.stroke();
  const D = 18, GW = 1.4, crash = !C.synchro;
  const GX = { '1': 67.5, '2': 72.7, '3': 77.9, '4': 83.1, '5': 88.3, R: 94.5 };
  const gear = (x, cy, rad, ph, col, teeth, hl) => {
    rect(x - GW, x + GW, cy - rad, cy + rad, col, hl ? '#fff0d6' : shade(col, -0.35));
    for (let k = 0; k < teeth; k++) {
      const th = ph + (k * Math.PI * 2) / teeth, sn = Math.sin(th); if (sn <= 0) continue;
      ctx.globalAlpha = 0.25 + 0.6 * sn; ctx.fillStyle = '#e6eef3';
      ctx.fillRect(X(x - GW), Y(cy + rad * Math.cos(th)) - u * 0.2, 2 * GW * u, u * 0.4);
    }
    ctx.globalAlpha = 1;
  };
  rect(64, 103.2, -D - 1.8, -D + 1.8, MO, shade(MO, -0.3));
  marksAt(64, 103.2, -D, 1.8, vis.out, 3, '#d6ecc6');
  for (const g in GX) {
    const x = GX[g], k = Math.abs(C.ratios[g]), on = s.gear === g;
    let m = D / (1 + k), cc = D - m;
    if (g === 'R') { m = 4; cc = 10.5; }
    gear(x, 0, m, vis.disc, MC, 8);
    gear(x, -D, cc, on ? vis.out : (vis.disc / k) * (g === 'R' ? -1 : 1), on ? '#68df9b' : '#66727d', 10, on);
    if (g === 'R') { ctx.beginPath(); ctx.arc(X(x + 2.3), Y(-m - 1.8), u * 2, 0, 7); ctx.fillStyle = '#4f5d69'; ctx.fill(); }
  }
  for (const [a, b] of [['1', '2'], ['3', '4'], ['5', 'R']]) {
    const xs = (GX[a] + GX[b]) / 2, half = (GX[b] - GX[a]) / 2 - GW;
    const side = s.gear === a || s.sync === a ? -1 : s.gear === b || s.sync === b ? 1 : 0;
    const engaged = s.gear === a || s.gear === b;
    const off = side * (engaged ? half - 0.45 : (half - 0.45) * 0.45);
    if (!crash) {
      for (const sd of [-1, 1]) {
        const hot = s.sync && side === sd;
        rect(xs + sd * (half - 0.35) - 0.22, xs + sd * (half - 0.35) + 0.22, -D - 3.9, -D + 3.9, hot ? '#ff9838' : '#8a7a55');
      }
    }
    rect(xs + off - 0.45, xs + off + 0.45, -D - 4.6, -D + 4.6, side ? '#ffbd4a' : '#8b8f96', shade('#8b8f96', -0.35));
  }

  // Final drive & wheel
  const pr = 3.3, rr2 = pr * C.fd, dcy = -D + pr + rr2;
  gear(101.5, -D, pr, vis.out, MO, 5);
  gear(101.5, dcy, rr2, vis.wheel, '#76866a', 18);
  rect(103.4, 107.2, dcy - 4, dcy + 4, '#56624e', '#738069');
  const wx = 114, wr = 7;
  rect(107.2, wx, dcy - 1.1, dcy + 1.1, MO);
  ctx.beginPath(); ctx.arc(X(wx), Y(dcy), wr * u, 0, 7); ctx.fillStyle = '#1b1d21'; ctx.fill();
  ctx.beginPath(); ctx.arc(X(wx), Y(dcy), wr * 0.62 * u, 0, 7); ctx.fillStyle = '#565d66'; ctx.fill();
  ctx.strokeStyle = '#c4ccd6'; ctx.lineWidth = u * 0.75;
  for (let k = 0; k < 5; k++) {
    const a = -vis.wheel + (k * Math.PI * 2) / 5;
    ctx.beginPath(); ctx.moveTo(X(wx), Y(dcy));
    ctx.lineTo(X(wx) + Math.cos(a) * wr * 0.58 * u, Y(dcy) + Math.sin(a) * wr * 0.58 * u);
    ctx.stroke();
  }

  // Crisp labels
  ctx.font = `600 ${Math.max(7, u * 2.4)}px "Barlow Condensed", sans-serif`;
  ctx.fillStyle = 'rgba(235,222,205,0.62)'; ctx.textAlign = 'center';
  ctx.fillText('FLYWHEEL', X(19), Y(35));
  ctx.fillText('CLUTCH DISC', X(dl + 3), Y(40));
  ctx.fillText(crash ? 'CRASH BOX' : 'SYNCHRO 88E5', X(80), Y(-36));
  ctx.fillText('DIFF', X(106), Y(22));
}

/* ============================================================================
   6. LIVE SOBER SPECTATOR CHAT (Homage to screenshot's right-side chat!)
   ============================================================================ */
const CHAT_BANK = {
  intro: [
    ['ClutchDad99', 'keep it under 2k rpm on launch!!'],
    ['AccordEnjoyer', '2008 k24z2 looking MEAN tonight'],
    ['DMV_Official', 'remember: mirror, signal, feather the bite'],
    ['MonteCarloValet', 'wet tarmac out here stay smooth'],
  ],
  launch: [
    ['ButterBite', 'CLEAN PULL AWAY!!'],
    ['ManualPurist', 'zero wheelspin textbook'],
    ['SoberDrift', 'SO SMOOTH OMG'],
    ['HondaTech08', 'k24 torque curve carrying'],
  ],
  shift: [
    ['SynchroKing', 'CRISP SHIFT!!'],
    ['HeelToeHero', 'silky gate work'],
    ['88E5_Fan', 'clean engage zero jerk'],
    ['TGK_227', 'BEAUTIFUL.'],
  ],
  revmatch: [
    ['HeelToeHero', 'NO CLUTCH REV MATCH?! GODLIKE'],
    ['ManualPurist', 'PURE MECHANICAL SYMPATHY'],
    ['CrashBoxKid', 'WHO NEEDS SYNCHROS ANYWAY'],
  ],
  Stall: [
    ['RedlineRico', 'RIP ENGINE LOL'],
    ['ManualPurist', 'CLUTCH IN BRO!!'],
    ['HondaTech08', 'k24 taking a quick nap'],
    ['DMV_Official', 'that is one fault sir'],
  ],
  Jerk: [
    ['CoffeeSpilled', 'MY LATTE!!'],
    ['Passenger99', 'WHOA easy on the release'],
    ['SmoothOperator', 'feather that bite zone!'],
  ],
  Grind: [
    ['SynchroGhost', 'MY EARS OH NO'],
    ['Gearbox99', 'if you cant find em grind em'],
    ['CrashBoxKid', 'match the input shaft rpm!!'],
  ],
  Bump: [
    ['MonteCarloValet', 'MY BUMPER!!'],
    ['ParallelPro', 'watch the curb clearance!'],
    ['InsuranceBot', 'premium just went up'],
  ],
  Slow: [
    ['AutorouteAce', 'GAS IT!! MERGE SPEED!!'],
    ['TrafficCam', 'under 50 mph on the on-ramp!'],
  ],
  Fast: [
    ['ExitPolice', 'WAY TOO HOT FOR THE RAMP!!'],
    ['BrakeCheck', 'downshift to 3rd!!'],
  ],
  Line: [
    ['DMV_Official', 'over the stop line!!'],
    ['StopSignStan', 'respect the white line bro'],
  ],
  doneClean: [
    ['DMV_Official', '10/10 FLAWLESS LICENSE GRANTED'],
    ['MeMoryLoSs8012', 'CLUTCH KING'],
    ['AccordEnjoyer', 'ZERO FAULTS IN MONTE CARLO'],
  ],
  done: [
    ['MonteCarloValet', 'parked safe, mostly intact'],
    ['WanderingBubble', 'clean it up next run!'],
  ],
};

export function createChatFeed(el) {
  const lines = [];
  let lastTime = 0;

  function push(category, force = false) {
    const now = performance.now();
    if (!force && now - lastTime < 950) return;
    const pool = CHAT_BANK[category];
    if (!pool) return;
    lastTime = now;
    const [user, msg] = pool[Math.floor(Math.random() * pool.length)];
    lines.push({ user, msg, hot: category === 'Stall' || category === 'Grind' || category === 'Bump' });
    while (lines.length > 5) lines.shift();
    render();
  }

  function reset() {
    lines.length = 0;
    const intro = CHAT_BANK.intro;
    for (let i = 0; i < 3; i++) {
      lines.push({ user: intro[i][0], msg: intro[i][1], hot: false });
    }
    render();
  }

  function render() {
    el.innerHTML = lines
      .map(l => `<div class="chat-line${l.hot ? ' hot' : ''}"><span class="u">${l.user}</span> : <span class="m">${l.msg}</span></div>`)
      .join('');
  }

  return { push, reset };
}
