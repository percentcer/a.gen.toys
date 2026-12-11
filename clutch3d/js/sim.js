// Clutch 3D — Sober simulation core (ported faithfully from clutch/index.html)
// Drivetrain (2008–12 US Honda Accord 2.4 K24Z2 / 88E5 5-speed), rails, scenarios, world data.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const D2R = Math.PI / 180;
export const MPH = 2.23694;

/* ---------------- drivetrain ---------------- */
export const PHYS = (() => {
  const g = 9.81, RPM = 30 / Math.PI;
  // 2008–12 US Honda Accord 2.4 (K24Z2 engine, 88E5 five-speed).
  const C = {
    m: 1465, r: 0.332, fd: 4.389, Je: 0.19, idle: 750, stall: 380, limiter: 6900,
    clutchMax: 420, matchW: 25, crr: 0.012, cdA: 0.70, rho: 1.2, brakeMax: 13000,
    syncRate: 900, synchro: true,
    ratios: { N: 0, '1': 3.267, '2': 1.778, '3': 1.154, '4': 0.870, '5': 0.647, R: -3.4 },
  };
  const TQ = [
    [0, 95], [600, 140], [1000, 170], [1500, 185], [2000, 196], [3000, 212],
    [4300, 239], [5000, 237], [6000, 229], [6500, 222], [7000, 200], [7600, 0],
  ];
  function wot(rpm) {
    rpm = Math.abs(rpm);
    for (let i = 1; i < TQ.length; i++) {
      if (rpm <= TQ[i][0]) {
        const a = TQ[i - 1], b = TQ[i];
        return a[1] + (b[1] - a[1]) * (rpm - a[0]) / (b[0] - a[0]);
      }
    }
    return 0;
  }
  const fric = rpm => 7 + 0.0032 * Math.abs(rpm);
  const BITE0 = 0.12, BITE1 = 0.66;
  function engage(c) {
    if (c <= BITE0) return 1;
    if (c >= BITE1) return 0;
    const x = (BITE1 - c) / (BITE1 - BITE0);
    return Math.pow(x, 2.4);
  }
  const ratio = gear => C.ratios[gear] * C.fd;

  function create(o) {
    const s = {
      we: C.idle / RPM, v: 0, running: true, crank: 0, wait: 0, gear: 'N',
      clutch: 0, gas: 0, brake: 0, locked: false, wd: C.idle / RPM, sync: null,
      iI: 0.09, heat: 0, Fd: 0, FdAvg: 0, Tcl: 0, Te: 0, thr: 0, aF: 0, aFp: 0, jF: 0,
      events: [],
    };
    Object.assign(s, o || {});
    if (s.gear !== 'N' && s.v) {
      const G = ratio(s.gear);
      s.we = s.v / C.r * G;
      s.wd = s.we;
      s.locked = true;
    }
    return s;
  }

  function veh(v, Fd, Fr, Fa, dt) {
    if (Math.abs(v) < 1e-3) {
      if (Math.abs(Fd) <= Fr) return 0;
      return (Fd - Math.sign(Fd) * Fr) / C.m * dt;
    }
    const vn = v + (Fd - Math.sign(v) * Fr - Fa) / C.m * dt;
    if (Math.sign(vn) !== Math.sign(v) && Math.abs(Fd) <= Fr) return 0;
    return vn;
  }

  function torque(s, dt) {
    const rpm = s.we * RPM;
    if (s.running) {
      const err = (C.idle - rpm) / C.idle;
      s.iI = clamp(s.iI + err * dt * 3, 0, 0.5);
      const idleThr = clamp(err * 4 + s.iI, 0, 0.65);
      const gThr = Math.pow(s.gas, 1.15);
      let thr = gThr + idleThr * (1 - gThr);
      if (rpm > C.limiter) thr = 0;
      s.thr = thr;
      return thr * wot(rpm) - fric(rpm);
    }
    s.thr = 0;
    let T = -(fric(rpm) + 10) * Math.sign(s.we);
    if (s.crank > 0) T += 45 * (1 - rpm / 280);
    return T;
  }

  function freeEng(s, Te, dt) {
    const w = s.we + Te / C.Je * dt;
    if (!s.running && s.crank <= 0 && (w * s.we <= 0 || Math.abs(w) < 0.5)) return 0;
    return w;
  }

  function step(s, dt) {
    const e = engage(s.clutch), cap = C.clutchMax * e;
    const Te = torque(s, dt); s.Te = Te;
    const G = ratio(s.gear);
    const Fr = s.brake * C.brakeMax + C.crr * C.m * g;
    const Fa = 0.5 * C.rho * C.cdA * s.v * Math.abs(s.v);
    let Tcl = 0;
    if (G === 0 || cap <= 0) {
      s.locked = false;
      s.we = freeEng(s, Te, dt);
      s.v = veh(s.v, 0, Fr, Fa, dt);
      if (G !== 0) s.wd = s.v / C.r * G;
      else if (s.sync) {
        const wt = s.v / C.r * ratio(s.sync);
        if (cap > 0) {
          if (Math.abs(s.we - wt) <= C.matchW) {
            engageNow(s, s.sync);
            s.events.push('engaged');
          } else {
            s.sync = null;
            s.events.push('grind');
          }
        } else {
          const d = wt - s.wd, m = C.syncRate * dt;
          s.wd = Math.abs(d) <= m ? wt : s.wd + Math.sign(d) * m;
          if (Math.abs(wt - s.wd) < 1) {
            engageNow(s, s.sync);
            s.events.push('engaged');
          }
        }
      } else if (cap > 0) s.wd = s.we;
      else s.wd *= Math.max(0, 1 - dt * 0.6);
    } else {
      const Jv = C.m * C.r * C.r / (G * G);
      let slip = !s.locked;
      if (s.locked) {
        const Fdrv = Te * G / C.r;
        let alpha = 0, stuck = false;
        if (Math.abs(s.v) < 1e-3 && Math.abs(Fdrv) <= Fr) stuck = true;
        else {
          const dv = Math.abs(s.v) >= 1e-3 ? Math.sign(s.v) : Math.sign(Fdrv);
          alpha = (Te - (dv * Fr + Fa) * C.r / G) / (C.Je + Jv);
        }
        const Treq = stuck ? Te : Te - C.Je * alpha;
        if (Math.abs(Treq) > cap) { slip = true; s.locked = false; }
        else {
          Tcl = Treq;
          if (stuck) { s.v = 0; s.we = 0; }
          else {
            let v = (s.we + alpha * dt) * C.r / G;
            if (Math.abs(s.v) >= 1e-3 && Math.sign(v) !== Math.sign(s.v) && Math.abs(Fdrv) <= Fr) v = 0;
            s.v = v; s.we = v / C.r * G;
          }
        }
      }
      if (slip) {
        const wc = s.v / C.r * G, dw = s.we - wc;
        const sg = dw !== 0 ? Math.sign(dw) : Math.sign(Te) || 1;
        Tcl = cap * 0.92 * sg;
        s.we += (Te - Tcl) / C.Je * dt;
        s.v = veh(s.v, Tcl * G / C.r, Fr, Fa, dt);
        const wc2 = s.v / C.r * G;
        if (Math.sign(s.we - wc2) !== sg || Math.abs(s.we - wc2) < 0.05) {
          const w = (C.Je * s.we + Jv * wc2) / (C.Je + Jv);
          s.we = w; s.v = w * C.r / G; s.locked = true;
        }
        s.heat += Math.abs(Tcl * dw) * dt / 40000;
      }
      s.wd = s.v / C.r * G;
    }
    s.Tcl = Tcl; s.Fd = Tcl * G / C.r;
    s.heat *= Math.max(0, 1 - dt * 0.06);
    const rpm = s.we * RPM;
    if (s.running && rpm < C.stall) { s.running = false; s.events.push('stall'); }
    if (!s.running) {
      const canCrank = s.gear === 'N' || s.clutch >= 0.8;
      if (s.crank > 0) {
        if (!canCrank) s.crank = 0;
        else {
          s.crank -= dt;
          if (s.crank <= 0) {
            s.running = true; s.iI = 0.3; s.we = Math.max(s.we, 750 / RPM);
            s.events.push('start');
          }
        }
      } else if (canCrank) {
        s.wait += dt;
        if (s.wait > 0.6) { s.wait = 0; s.crank = 0.9; s.events.push('crank'); }
      } else s.wait = 0;
      if (!s.running && s.crank <= 0 && rpm > 650) {
        s.running = true; s.iI = 0.1; s.events.push('start');
      }
    }
  }

  function engageNow(s, gear) {
    const G = ratio(gear), wc = s.v / C.r * G;
    s.gear = gear; s.sync = null; s.locked = engage(s.clutch) > 0.03; s.wd = wc;
    if (s.locked) {
      const Jv = C.m * C.r * C.r / (G * G);
      const w = (C.Je * s.we + Jv * wc) / (C.Je + Jv);
      s.we = w; s.v = w * C.r / G;
    }
  }

  function tryShift(s, gear) {
    if (gear === 'N') { s.gear = 'N'; s.sync = null; s.locked = false; return 'ok'; }
    if (s.gear !== 'N') { s.gear = 'N'; s.locked = false; }
    if ((gear === 'R' && s.v > 0.5) || (gear !== 'R' && s.v < -0.5)) return 'grind';
    const wc = s.v / C.r * ratio(gear);
    const win = engage(s.clutch) > 0.03 ? s.we : s.wd;
    if (Math.abs(win - wc) <= C.matchW) {
      const revMatch = engage(s.clutch) > 0.03 && Math.abs(s.v) > 2;
      engageNow(s, gear);
      if (revMatch) s.events.push('revmatch');
      return 'ok';
    }
    if (engage(s.clutch) > 0.03 || !C.synchro) return 'grind';
    s.sync = gear; return 'sync';
  }

  function comfort(s, dt) {
    const a = s.FdAvg / C.m;
    s.aF += (a - s.aF) * Math.min(1, dt / 0.07);
    const j = (s.aF - s.aFp) / Math.max(dt, 1e-4); s.aFp = s.aF;
    s.jF += (j - s.jF) * Math.min(1, dt / 0.07);
    return s.jF;
  }

  return { C, RPM, BITE0, BITE1, engage, ratio, create, step, tryShift, comfort, wot };
})();

/* ---------------- rails (steering on rails) ---------------- */
export const RAIL = (() => {
  const DS = 0.1, HL = 2.15, HW = 0.9;
  function build(pose, prims, dir, back, fwd) {
    let x = pose.x, y = pose.y, h = pose.h, p = 0;
    const S = [], X = [], Y = [], H = [];
    const push = () => { S.push(p); X.push(x); Y.push(y); H.push(h); };
    if (back > 0) {
      const n = Math.round(back / DS);
      for (let i = n; i >= 1; i--) {
        const d = -i * DS;
        S.push(d); X.push(x + Math.cos(h) * d * dir); Y.push(y + Math.sin(h) * d * dir); H.push(h);
      }
    }
    push();
    for (const pr of prims) {
      const arc = pr.arc ? pr.arc * D2R : 0;
      const len = pr.s !== undefined ? pr.s : pr.R * Math.abs(arc);
      if (len <= 1e-6) continue;
      const n = Math.max(1, Math.ceil(len / DS)), ds = len / n, dh = arc / n;
      for (let i = 0; i < n; i++) {
        const hm = h + dh / 2;
        x += Math.cos(hm) * ds * dir; y += Math.sin(hm) * ds * dir;
        h += dh; p += ds; push();
      }
    }
    const L = p;
    const n = Math.ceil(Math.max(0, fwd) / DS);
    for (let i = 0; i < n; i++) {
      x += Math.cos(h) * DS * dir; y += Math.sin(h) * DS * dir; p += DS; push();
    }
    return { S, X, Y, H, pmin: S[0], pmax: S[S.length - 1], L, dir };
  }
  function at(P, p) {
    const S = P.S; let lo = 0, hi = S.length - 1;
    if (p <= S[0]) return { x: P.X[0], y: P.Y[0], h: P.H[0] };
    if (p >= S[hi]) return { x: P.X[hi], y: P.Y[hi], h: P.H[hi] };
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= p) lo = m; else hi = m; }
    const t = (p - S[lo]) / (S[hi] - S[lo]);
    return {
      x: P.X[lo] + (P.X[hi] - P.X[lo]) * t,
      y: P.Y[lo] + (P.Y[hi] - P.Y[lo]) * t,
      h: P.H[lo] + (P.H[hi] - P.H[lo]) * t,
    };
  }
  function curvatureAt(P, p) {
    const q0 = at(P, Math.max(P.pmin, p - 0.5));
    const q1 = at(P, Math.min(P.pmax, p + 0.5));
    const dp = Math.min(P.pmax, p + 0.5) - Math.max(P.pmin, p - 0.5);
    if (dp < 0.05) return 0;
    return (q1.h - q0.h) / dp;
  }
  function corners(x, y, h, hl = HL, hw = HW) {
    const c = Math.cos(h), s = Math.sin(h);
    return [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([a, b]) => [x + c * a - s * b, y + s * a + c * b]);
  }
  function offset(P, d, p0, p1, step = 1) {
    const out = []; p0 = Math.max(p0, P.pmin); p1 = Math.min(p1, P.pmax);
    for (let p = p0; ; p += step) {
      const q = at(P, Math.min(p, p1));
      out.push([q.x + Math.sin(q.h) * d, q.y - Math.cos(q.h) * d]);
      if (p >= p1) break;
    }
    return out;
  }
  return { DS, HL, HW, build, at, curvatureAt, corners, offset };
})();

/* ---------------- scenario progress ---------------- */
export const RUN = (() => {
  const JT = 18, JCD = 1.1;
  function prepare(scn) {
    if (scn.nom) return;
    scn.nom = []; let pose = Object.assign({}, scn.start.pose);
    scn.legs.forEach((spec, k) => {
      const loop = spec.end === 'loop', back = k === 0 && !loop ? 8 : 0;
      if (spec.ext === undefined) spec.ext = loop ? 0 : 10;
      let P = RAIL.build(pose, spec.prims, spec.dir, back, spec.wall ? 8 : spec.ext);
      if (spec.wall) {
        const ax = spec.wall.axis === 'x' ? 0 : 1; let found = P.pmax;
        for (let p = P.L - (spec.zb || 0); p <= P.pmax; p += 0.02) {
          const q = RAIL.at(P, p);
          if (RAIL.corners(q.x, q.y, q.h).some(c => spec.wall.sgn * (c[ax] - spec.wall.v) > 0)) {
            found = p; break;
          }
        }
        spec.ext = found - P.L;
        P = RAIL.build(pose, spec.prims, spec.dir, back, spec.ext);
      }
      scn.nom.push({ start: pose, P });
      pose = RAIL.at(P, P.L);
    });
  }
  function makeLeg(scn, k, pose) {
    const spec = scn.legs[k];
    const prims = spec.prims.map(o => Object.assign({}, o));
    if (k > 0 && prims[0].s !== undefined) {
      const n = scn.nom[k].start;
      const d = (pose.x - n.x) * Math.cos(n.h) + (pose.y - n.y) * Math.sin(n.h);
      prims[0].s = Math.max(0.05, prims[0].s - spec.dir * d);
      pose = { x: pose.x, y: pose.y, h: n.h };
    }
    const loop = spec.end === 'loop';
    return RAIL.build(pose, prims, spec.dir, k === 0 && !loop ? 8 : 0, spec.ext);
  }
  function create(scn) {
    prepare(scn);
    const run = {
      scn, k: 0, p: 0, legs: [], saved: [],
      faults: { Stall: 0, Jerk: 0, Grind: 0, Bump: 0 },
      done: false, stopT: 0, jcd: 0.6, flags: {}, events: [], pPrev: 0, t: 0,
      smoothScore: 0, laps: 0,
    };
    run.legs[0] = makeLeg(scn, 0, scn.start.pose);
    return run;
  }
  const pose = run => RAIL.at(run.legs[run.k], run.p);
  function progress(run) {
    const scn = run.scn;
    const spec = scn.legs[run.k];
    const P = run.legs[run.k];
    if (spec.end === 'loop') return clamp(run.p / Math.max(1, P.L), 0, 1);
    let total = 0, done = 0;
    for (let i = 0; i < scn.nom.length; i++) {
      const len = Math.max(0.1, scn.nom[i].P.L);
      total += len;
      if (i < run.k) done += len;
      else if (i === run.k) done += clamp(run.p / Math.max(0.1, P.L), 0, 1) * len;
    }
    return clamp(done / Math.max(0.1, total), 0, 1);
  }
  function fault(run, key) {
    if (run.done) return;
    run.faults[key] = (run.faults[key] || 0) + 1;
    run.events.push(key);
  }
  function hit(run, s) {
    if (Math.abs(s.v) > 1.0 && run.t - (run.lastBump ?? -9) > 0.5) {
      fault(run, 'Bump'); run.lastBump = run.t;
    }
    s.v = 0; s.locked = false;
  }
  function step(run, s, dt) {
    const scn = run.scn, spec = scn.legs[run.k], P = run.legs[run.k];
    run.p += s.v * spec.dir * dt;
    if (spec.end === 'loop') {
      if (run.p >= P.L) { run.p -= P.L; run.laps++; run.events.push('lap'); }
      else if (run.p < 0) run.p += P.L;
      return;
    }
    if (run.p > P.pmax) { run.p = P.pmax; hit(run, s); }
    else if (run.p < P.pmin) {
      if (run.k > 0) { const over = P.pmin - run.p; run.k--; run.p = run.saved[run.k] + over; return; }
      run.p = P.pmin; hit(run, s);
    }
    if (spec.end === 'turn' && run.p >= P.L - spec.zb && s.v * spec.dir < -1e-3) {
      run.saved[run.k] = run.p;
      const q = RAIL.at(P, run.p);
      run.k++; run.legs[run.k] = makeLeg(scn, run.k, q); run.p = 0;
      run.events.push('turn');
    }
  }
  function frame(run, s, dt) {
    run.t += dt;
    const jF = PHYS.comfort(s, dt);
    run.jcd -= dt;
    if (run.done) { run.pPrev = run.p; return; }
    // Smooth composure points (pure arcade presentation flourish — does not alter sober rules!)
    if (s.running && Math.abs(s.v) > 0.4 && Math.abs(jF) < 7) {
      const mult = s.locked ? 1.4 : 1.0;
      run.smoothScore += Math.abs(s.v) * 14 * mult * dt;
    }
    if (Math.abs(jF) > JT && run.jcd <= 0) { fault(run, 'Jerk'); run.jcd = JCD; }
    const mph = Math.abs(s.v) * MPH;
    for (const ch of run.scn.checks || []) {
      if (run.k !== ch.k || run.flags[ch.fault]) continue;
      if (ch.type === 'min' && run.pPrev < ch.p && run.p >= ch.p && mph < ch.mph) {
        fault(run, ch.fault); run.flags[ch.fault] = 1;
      }
      if (ch.type === 'max' && run.p >= ch.p0 && run.p <= ch.p1 && mph > ch.mph) {
        fault(run, ch.fault); run.flags[ch.fault] = 1;
      }
    }
    const spec = run.scn.legs[run.k], P = run.legs[run.k];
    if (spec.end === 'line' && run.p >= P.L) finish(run);
    if (spec.end === 'stop') {
      if (run.p > P.L + spec.za && !run.flags.Line) { fault(run, 'Line'); run.flags.Line = 1; }
      if (run.p >= P.L - spec.zb && Math.abs(s.v) < 0.05) {
        run.stopT += dt;
        if (run.stopT > 0.6) finish(run);
      } else run.stopT = 0;
    }
    run.pPrev = run.p;
  }
  function finish(run) {
    if (run.done) return;
    run.done = true;
    run.events.push('done');
  }
  return { create, step, frame, pose, progress, fault, prepare };
})();

/* ---------------- deterministic world builders (same geometry as clutch) ---------------- */
export const COL = {
  asph: '#3a3d43', asph2: '#33363b', side: '#77746d', curb: '#a29e94',
  grass: '#3a5233', grass2: '#43603b', white: '#e2ded0', yellow: '#e0b33c',
  ground: '#2a2c30', drive: '#6d6a63',
};
const ROOFS = ['#6f7684', '#80705f', '#5f6f66', '#8a756d', '#73737e', '#8d8473', '#626a7a', '#7b6a7f', '#93806a', '#6a7d86'];
export const CARS = ['#b8392f', '#2e6fb7', '#d9d4c7', '#2f3b45', '#6b8e4e', '#b88a2e', '#7a4c8c', '#9aa3ab', '#1e5e5a', '#c46a2a'];

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
export const pick = (r, a) => a[Math.floor(r() * a.length)];

function blockFill(o, r, x0, y0, x1, y1, opt = {}) {
  const zmin = opt.zmin ?? 10, zmax = opt.zmax ?? 26, park = opt.park ?? 0.1, maxs = opt.maxs ?? 24, roofs = opt.roofs || ROOFS;
  const go = (a, b, c, d, dep) => {
    const w = c - a, h = d - b; if (w < 5 || h < 5) return;
    if ((w > maxs || h > maxs) && dep < 8) {
      if (w >= h) { const m = a + w * (0.35 + r() * 0.3); go(a, b, m, d, dep + 1); go(m, b, c, d, dep + 1); }
      else { const m = b + h * (0.35 + r() * 0.3); go(a, b, c, m, dep + 1); go(a, m, c, d, dep + 1); }
      return;
    }
    if (r() < park) {
      o.push({ t: 'rect', x: a + 0.5, y: b + 0.5, w: w - 1, h: h - 1, c: COL.grass, kind: 'park' });
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) o.push({ t: 'tree', x: a + 2 + r() * (w - 4), y: b + 2 + r() * (h - 4), r: 1.8 + r() * 1.4 });
      return;
    }
    o.push({
      t: 'bldg', x: a + 0.7, y: b + 0.7, w: w - 1.4, h: h - 1.4,
      z: zmin + r() * (zmax - zmin), c: pick(r, roofs), seed: Math.floor(r() * 1e6),
    });
  };
  go(x0, y0, x1, y1, 0);
}

function cityStreet(o, r, cfg) {
  const { half, side = 3, ycs, y0, y1, blockW } = cfg, sw = half + side;
  o.push({ t: 'rect', x: -sw, y: y0, w: 2 * sw, h: y1 - y0, c: COL.side, kind: 'side' });
  for (const yc of ycs) o.push({ t: 'rect', x: -500, y: yc - 10, w: 1000, h: 20, c: COL.side, kind: 'side' });
  o.push({ t: 'rect', x: -half, y: y0, w: 2 * half, h: y1 - y0, c: COL.asph, kind: 'asph' });
  for (const yc of ycs) {
    o.push({ t: 'rect', x: -500, y: yc - 7, w: 1000, h: 14, c: COL.asph, kind: 'asph' });
    for (const sx of [-1, 1]) {
      o.push({ t: 'line', pts: [[sx * sw, yc], [sx * 500, yc]], w: 0.12, c: COL.yellow, dash: [3, 6] });
      o.push({ t: 'zebra', x: sx > 0 ? half + 0.4 : -sw + 0.4, y: yc - 6.6, w: side - 0.8, h: 13.2, v: false });
    }
    o.push({ t: 'zebra', x: -half + 0.3, y: yc - 10, w: 2 * half - 0.6, h: 2.6, v: true });
    o.push({ t: 'zebra', x: -half + 0.3, y: yc + 7.4, w: 2 * half - 0.6, h: 2.6, v: true });
    o.push({ t: 'rect', x: 0, y: yc + 10.3, w: half - 0.2, h: 0.45, c: COL.white, kind: 'mark' });
    o.push({ t: 'rect', x: -half + 0.2, y: yc - 10.75, w: half - 0.2, h: 0.45, c: COL.white, kind: 'mark' });
  }
  // Streetlamps & lush curbside boulevard trees along both sidewalks
  for (let y = Math.max(y0 + 10, -340); y <= Math.min(y1 - 10, 120); y += 22) {
    if (ycs.some(yc => Math.abs(y - yc) < 12)) continue;
    o.push({ t: 'lamp', x: half + 1.1, y, h: 0, side: 1 });
    o.push({ t: 'lamp', x: -half - 1.1, y, h: Math.PI, side: -1 });
    // Overhanging Monte Carlo boulevard trees tucked between lamps!
    if (ycs.every(yc => Math.abs((y + 11) - yc) > 13)) {
      o.push({ t: 'tree', x: half + 2.35, y: y + 11, r: 2.1 + r() * 0.9, blvd: true });
      o.push({ t: 'tree', x: -half - 2.35, y: y + 11, r: 2.1 + r() * 0.9, blvd: true });
    }
  }
  const edges = [y0, ...ycs.slice().sort((a, b) => a - b).flatMap(yc => [yc - 10, yc + 10]), y1];
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const ya = edges[i], yb = edges[i + 1]; if (yb - ya < 2) continue;
    cfg.marks(o, ya + (i ? 3 : 0), yb - (i + 2 < edges.length ? 3 : 0));
    blockFill(o, r, sw + 0.6, ya + 0.6, sw + 0.6 + blockW, yb - 0.6, cfg.block);
    blockFill(o, r, -sw - 0.6 - blockW, ya + 0.6, -sw - 0.6, yb - 0.6, cfg.block);
  }
}

function highway(o, xr, y0, y1) {
  const ymin = Math.min(y0, y1), ymax = Math.max(y0, y1), yh = ymax - ymin;
  const nL = xr - 7.4 - 1.85, nR = xr + 1.85, sR = nL - 1.5 - 10, sL = sR - 11.1;
  o.push({ t: 'rect', x: nL - 1.5, y: ymin, w: nR + 2.5 - (nL - 1.5), h: yh, c: COL.asph, kind: 'asph' });
  o.push({ t: 'rect', x: sL - 2.5, y: ymin, w: sR + 1.5 - (sL - 2.5), h: yh, c: COL.asph, kind: 'asph' });
  for (const x of [nL, nR, sL, sR]) o.push({ t: 'line', pts: [[x, ymin], [x, ymax]], w: 0.15, c: x === nL || x === sR ? COL.yellow : COL.white });
  for (const x of [nL + 3.7, nL + 7.4, sL + 3.7, sL + 7.4]) o.push({ t: 'line', pts: [[x, ymin], [x, ymax]], w: 0.13, c: COL.white, dash: [3, 9] });
  o.push({ t: 'line', pts: [[nL - 6.5, ymin], [nL - 6.5, ymax]], w: 0.45, c: '#8f8c84', kind: 'barrier' });
  // Highway median lamps
  for (let y = ymin + 20; y < ymax - 20; y += 34) {
    o.push({ t: 'lamp', x: nL - 6.5, y, h: 0, highway: true });
  }
  return { nL, nR, sL, sR };
}

function treeScatter(o, r, n, x0, y0, x1, y1, avoid) {
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
    if (!avoid(x, y)) o.push({ t: 'tree', x, y, r: 2 + r() * 2.2 });
  }
}
function nearPath(P, x, y, d) {
  for (let i = 0; i < P.S.length; i += 15) {
    const dx = P.X[i] - x, dy = P.Y[i] - y;
    if (dx * dx + dy * dy < d * d) return true;
  }
  return false;
}

function addCurveChevrons(o, P, p0, p1, side, step = 11) {
  for (let p = p0; p <= p1; p += step) {
    const q = RAIL.at(P, p);
    const x = q.x + Math.sin(q.h) * side;
    const y = q.y - Math.cos(q.h) * side;
    o.push({ t: 'chevronBoard', x, y, h: q.h, side: Math.sign(side) });
  }
}

function sceneLaunch(scn) {
  const o = [], r = rng(3);
  const stopY = scn.start.pose.y - (scn.legs[0].prims[0].s + RAIL.HL);
  const ycs = [-330, stopY - 10.5, -76, 24];
  o.push({ t: 'rect', x: -600, y: -700, w: 1200, h: 1000, c: COL.ground, kind: 'ground' });
  cityStreet(o, r, {
    half: 7, ycs, y0: -700, y1: 300, blockW: 80, marks: (o, ya, yb) => {
      o.push({ t: 'line', pts: [[-0.18, ya], [-0.18, yb]], w: 0.12, c: COL.yellow });
      o.push({ t: 'line', pts: [[0.18, ya], [0.18, yb]], w: 0.12, c: COL.yellow });
      for (const x of [-3.5, 3.5]) o.push({ t: 'line', pts: [[x, ya], [x, yb]], w: 0.12, c: COL.white, dash: [3, 6] });
    },
  });
  for (let y = -680; y < 290; y += 6.4 + r() * 7) {
    if (r() < 0.6 && ycs.every(yc => Math.abs(y - yc) > 14)) o.push({ t: 'car', x: -5.3, y, h: Math.PI / 2, c: pick(r, CARS) });
  }
  o.push({ t: 'sign', x: 8.3, y: stopY + 0.6, kind: 'stop' });
  // Grand Monte Carlo Casino Landmark framing the horizon safely past the max overshoot bound!
  o.push({ t: 'casino', x: 0, y: stopY - 82, h: 0 });
  return o;
}

function sceneParallel(scn) {
  const o = [], r = rng(5);
  o.push({ t: 'rect', x: -600, y: -500, w: 1200, h: 900, c: COL.ground, kind: 'ground' });
  cityStreet(o, r, {
    half: 6, ycs: [-64, 54], y0: -500, y1: 400, blockW: 70, marks: (o, ya, yb) => {
      o.push({ t: 'line', pts: [[-0.18, ya], [-0.18, yb]], w: 0.12, c: COL.yellow });
      o.push({ t: 'line', pts: [[0.18, ya], [0.18, yb]], w: 0.12, c: COL.yellow });
      for (const x of [-3.5, 3.5]) o.push({ t: 'line', pts: [[x, ya], [x, yb]], w: 0.1, c: COL.white });
    },
  });
  const front = 0, rear = 11.27 + RAIL.HL + 0.05, ys = [front, rear];
  for (let i = 1; i <= 6; i++) ys.push(front - 6.9 * i);
  for (let i = 1; i <= 3; i++) ys.push(rear + 6.9 * i);
  ys.forEach((y, i) => o.push({ t: 'car', x: 4.75, y, h: -Math.PI / 2, c: i === 0 ? '#2e6fb7' : i === 1 ? '#6b8e4e' : pick(r, CARS) }));
  for (let y = -52; y < 44; y += 6.6 + r() * 5) if (r() < 0.75) o.push({ t: 'car', x: -4.75, y, h: Math.PI / 2, c: pick(r, CARS) });
  o.push({ t: 'casino', x: 0, y: -102, h: 0 });
  return o;
}

function scene3pt(scn) {
  const o = [], r = rng(9);
  o.push({ t: 'rect', x: -500, y: -500, w: 1000, h: 900, c: COL.grass, kind: 'grass' });
  o.push({ t: 'rect', x: -7.2, y: -500, w: 14.4, h: 900, c: COL.side, kind: 'side' });
  o.push({ t: 'rect', x: -5, y: -500, w: 10, h: 900, c: COL.asph, kind: 'asph' });
  for (const x of [-5, 5]) o.push({ t: 'line', pts: [[x, -500], [x, 400]], w: 0.22, c: COL.curb });
  o.push({ t: 'line', pts: [[0, -500], [0, 400]], w: 0.12, c: COL.yellow, dash: [3, 6] });
  const houses = ['#8a5a4a', '#6f6a62', '#5c6a7a', '#7d6d55', '#6a5a6e', '#8c7b62'];
  for (const sx of [-1, 1]) {
    for (let y = -160; y < 160; y += 26) {
      o.push({ t: 'lamp', x: sx * 5.8, y, h: sx > 0 ? 0 : Math.PI, side: sx });
    }
    for (let y = -480; y < 380; y += 24) {
      const hw = 10 + r() * 4, hh = 11 + r() * 5, yc = y + 12 + (r() - 0.5) * 3, dy = yc + (r() < 0.5 ? -1 : 1) * (hh / 2 - 2.2);
      o.push({ t: 'rect', x: sx > 0 ? 7.2 : -14, y: dy - 1.6, w: 6.8, h: 3.2, c: COL.drive, kind: 'side' });
      o.push({ t: 'bldg', x: sx > 0 ? 14 : -14 - hw, y: yc - hh / 2, w: hw, h: hh, z: 6 + r() * 3.5, c: pick(r, houses), seed: Math.floor(r() * 1e6), house: 1 });
      if (r() < 0.45) o.push({ t: 'car', x: sx > 0 ? 10.5 : -10.5, y: dy, h: sx > 0 ? 0 : Math.PI, c: pick(r, CARS) });
      for (let k = 0; k < 3; k++) if (r() < 0.85) o.push({ t: 'tree', x: sx * (8.5 + r() * 4.5), y: y + r() * 24, r: 1.9 + r() * 1.7 });
      if (r() < 0.8) o.push({ t: 'tree', x: sx * (26 + r() * 10), y: y + r() * 24, r: 2.5 + r() * 2.1 });
    }
  }
  for (let y = -470; y < -30; y += 9 + r() * 14) o.push({ t: 'car', x: (r() < 0.5 ? -1 : 1) * 3.95, y, h: -Math.PI / 2 * (r() < 0.5 ? 1 : -1), c: pick(r, CARS) });
  for (let y = 40; y < 380; y += 9 + r() * 14) o.push({ t: 'car', x: 3.95, y, h: -Math.PI / 2, c: pick(r, CARS) });
  return o;
}

function sceneMerge(scn) {
  const o = [], r = rng(21), P = scn.nom[0].P;
  const pA = scn.marks.pA, pS = scn.marks.pS;
  const A = RAIL.at(P, pA), xa = A.x, xr = xa - 3.69;
  const y0 = P.Y[0] + 300, y1 = P.Y[P.Y.length - 1] - 400;
  o.push({ t: 'rect', x: xr - 400, y: y1 - 100, w: 900, h: y0 - y1 + 200, c: COL.grass, kind: 'grass' });
  for (let i = 0; i < 14; i++) o.push({ t: 'rect', x: xr - 380 + r() * 760, y: y1 + r() * (y0 - y1), w: 30 + r() * 60, h: 40 + r() * 90, c: COL.grass2, kind: 'grass' });
  const hw = highway(o, xr, y0, y1);
  const st = scn.start.pose, back = d => [st.x - Math.cos(st.h) * d, st.y - Math.sin(st.h) * d];
  const ramp = [back(160), ...RAIL.offset(P, 0, P.pmin, pS + 30, 1)];
  o.push({ t: 'road', pts: [back(160), ...RAIL.offset(P, 0, P.pmin, pA, 1)], w: 7, c: COL.asph });
  o.push({ t: 'road', pts: ramp, w: 4.4, c: COL.asph });
  o.push({ t: 'line', pts: [[...back(160)].map((v, i) => v + (i ? -Math.cos(st.h) : Math.sin(st.h)) * 2.25), ...RAIL.offset(P, 2.25, P.pmin, pA + 20, 1)], w: 0.15, c: COL.yellow });
  o.push({ t: 'line', pts: [[...back(160)].map((v, i) => v - (i ? -Math.cos(st.h) : Math.sin(st.h)) * 2.25), ...RAIL.offset(P, -2.25, P.pmin, pS + 30, 1)], w: 0.15, c: COL.white });
  o.push({ t: 'line', pts: [[xa - 1.85, RAIL.at(P, pA - 40).y], [xa - 1.85, RAIL.at(P, pS - 70).y]], w: 0.22, c: COL.white, dash: [1, 3] });
  // Glowing arcade chevron markers along the sweeping merge ramp!
  addCurveChevrons(o, P, 28, pA - 4, 3.8, 12);
  // Ramp lamps
  for (let p = 10; p < pS; p += 28) {
    const q = RAIL.at(P, p);
    o.push({ t: 'lamp', x: q.x - Math.sin(q.h) * 4.4, y: q.y + Math.cos(q.h) * 4.4, h: q.h, highway: true });
  }
  const sg = RAIL.at(P, scn.checks[0].p - 35);
  o.push({ t: 'sign', x: sg.x + 4, y: sg.y, kind: 'min', n: scn.checks[0].mph });
  treeScatter(o, r, 540, xr - 360, y1, xr + 420, y0, (x, y) => (x > hw.sL - 6 && x < hw.nR + 6) || nearPath(P, x, y, 8.5));
  // Dense highway tree line flanking the merge ramp
  for (let p = 0; p < pS + 200; p += 16) {
    const q = RAIL.at(P, p);
    const rx = q.x - Math.sin(q.h) * 8.5, ry = q.y + Math.cos(q.h) * 8.5;
    if (rx > hw.nR + 5) o.push({ t: 'tree', x: rx, y: ry, r: 2.4 + r() * 1.4 });
  }
  scn.lanes = [
    { x: xr - 3.7, dir: 1, v: 31, n: 4 }, { x: xr - 7.4, dir: 1, v: 34, n: 3 },
    { x: hw.sL + 1.85, dir: -1, v: 33, n: 3 }, { x: hw.sL + 5.55, dir: -1, v: 30, n: 4 },
    { x: hw.sL + 9.25, dir: -1, v: 28, n: 3 },
  ];
  return o;
}

function sceneExit(scn) {
  const o = [], r = rng(33), P = scn.nom[0].P, xr = 0;
  const y0 = 300, y1 = P.Y[P.Y.length - 1] - 500;
  o.push({ t: 'rect', x: -500, y: y1 - 100, w: 1100, h: y0 - y1 + 200, c: COL.grass, kind: 'grass' });
  for (let i = 0; i < 14; i++) o.push({ t: 'rect', x: -380 + r() * 800, y: y1 + r() * (y0 - y1), w: 30 + r() * 60, h: 40 + r() * 90, c: COL.grass2, kind: 'grass' });
  const end = RAIL.at(P, P.L), stopY = end.y - RAIL.HL;
  const hw = highway(o, xr, y0, y1);
  const yc = stopY - 8.2;
  o.push({ t: 'rect', x: hw.nR + 30, y: yc - 8.5, w: 600, h: 17, c: COL.side, kind: 'side' });
  o.push({ t: 'rect', x: hw.nR + 30, y: yc - 6, w: 600, h: 12, c: COL.asph, kind: 'asph' });
  o.push({ t: 'line', pts: [[hw.nR + 30, yc], [hw.nR + 630, yc]], w: 0.12, c: COL.yellow });
  o.push({ t: 'road', pts: RAIL.offset(P, 0, scn.marks.pG, P.pmax, 1), w: 7, c: COL.asph });
  o.push({ t: 'road', pts: RAIL.offset(P, 0, scn.marks.pS0, P.pmax, 1), w: 4.4, c: COL.asph });
  o.push({ t: 'line', pts: [[1.85, RAIL.at(P, scn.marks.pS1 - 25).y], [1.85, RAIL.at(P, scn.marks.pG).y]], w: 0.22, c: COL.white, dash: [1, 3] });
  o.push({ t: 'line', pts: RAIL.offset(P, -2.25, scn.marks.pS1, P.L, 1), w: 0.15, c: COL.white });
  o.push({ t: 'line', pts: RAIL.offset(P, 2.25, scn.marks.pG, P.L, 1), w: 0.15, c: COL.yellow });
  o.push({ t: 'rect', x: end.x - 2.2, y: stopY - 0.5, w: 4.4, h: 0.5, c: COL.white, kind: 'mark' });
  o.push({ t: 'sign', x: end.x + 3.4, y: stopY + 0.4, kind: 'stop' });
  const ch = scn.checks[0], sg = RAIL.at(P, ch.p0 - 25);
  o.push({ t: 'sign', x: sg.x + 4, y: sg.y, kind: 'adv', n: ch.mph });
  // Glowing curve chevrons on the 45 mph exit ramp!
  addCurveChevrons(o, P, ch.p0, ch.p1, 3.8, 10);
  addCurveChevrons(o, P, ch.p1 + 55, P.L - 70, -3.8, 10);
  for (let p = scn.marks.pG; p < P.L; p += 26) {
    const q = RAIL.at(P, p);
    o.push({ t: 'lamp', x: q.x - Math.sin(q.h) * 4.4, y: q.y + Math.cos(q.h) * 4.4, h: q.h, highway: true });
  }
  blockFill(o, r, end.x + 16, yc - 90, end.x + 170, yc - 12, { zmin: 8, zmax: 18, maxs: 30 });
  blockFill(o, r, end.x + 16, yc + 12, end.x + 90, yc + 60, { zmin: 7, zmax: 14, maxs: 30 });
  // Place Casino safely behind the far cross-street sidewalk so an overshooting car hits the curb first!
  o.push({ t: 'casino', x: end.x, y: yc - 46, h: 0 });
  treeScatter(o, r, 540, -360, y1, 420, y0, (x, y) => (x > hw.sL - 6 && x < hw.nR + 6) || nearPath(P, x, y, 8.5) || (y > yc - 95 && y < yc + 65 && x > end.x - 8));
  for (let p = 0; p < P.L - 90; p += 16) {
    const q = RAIL.at(P, p);
    const rx = q.x - Math.sin(q.h) * 8.5, ry = q.y + Math.cos(q.h) * 8.5;
    if (rx > hw.nR + 5) o.push({ t: 'tree', x: rx, y: ry, r: 2.4 + r() * 1.4 });
  }
  scn.lanes = [
    { x: xr - 3.7, dir: 1, v: 30, n: 4 }, { x: xr - 7.4, dir: 1, v: 33, n: 3 },
    { x: hw.sL + 1.85, dir: -1, v: 33, n: 3 }, { x: hw.sL + 5.55, dir: -1, v: 30, n: 4 },
    { x: hw.sL + 9.25, dir: -1, v: 28, n: 3 },
  ];
  return o;
}

function sceneFree(scn) {
  const o = [], r = rng(44), P = scn.nom[0].P;
  o.push({ t: 'rect', x: -400, y: -500, w: 1000, h: 900, c: COL.ground, kind: 'ground' });
  const c = RAIL.offset(P, 2.25, 0, P.L, 1); c.push(c[0], c[1]);
  o.push({ t: 'road', pts: c, w: 15, c: COL.side });
  o.push({ t: 'road', pts: c, w: 9, c: COL.asph });
  o.push({ t: 'line', pts: c, w: 0.12, c: COL.yellow, dash: [3, 6] });
  // Lamps & corner LED chevrons all around the Monte Carlo loop!
  for (let p = 0; p < P.L; p += 22) {
    const q = RAIL.at(P, p);
    const k = RAIL.curvatureAt(P, p);
    o.push({ t: 'lamp', x: q.x - Math.sin(q.h) * 3.8, y: q.y + Math.cos(q.h) * 3.8, h: q.h, side: 1 });
    o.push({ t: 'lamp', x: q.x + Math.sin(q.h) * 8.2, y: q.y - Math.cos(q.h) * 8.2, h: q.h + Math.PI, side: -1 });
    if (Math.abs(k) < 0.015) {
      o.push({ t: 'tree', x: q.x - Math.sin(q.h) * 5.6, y: q.y + Math.cos(q.h) * 5.6, r: 2.2, blvd: true });
      o.push({ t: 'tree', x: q.x + Math.sin(q.h) * 9.8, y: q.y - Math.cos(q.h) * 9.8, r: 2.2, blvd: true });
    }
    if (Math.abs(k) > 0.015) {
      // Outside of the 90-degree corner (left side since we turn right +90 deg)
      o.push({ t: 'chevronBoard', x: q.x + Math.sin(q.h) * 7.6, y: q.y - Math.cos(q.h) * 7.6, h: q.h, side: 1 });
    }
  }
  // Extra dense chevrons right on all 4 corners!
  const cornerStarts = [180, 180 + 34.56 + 110, 180 + 34.56 + 110 + 34.56 + 180, 180 + 34.56 + 110 + 34.56 + 180 + 34.56 + 110];
  for (const cs of cornerStarts) {
    addCurveChevrons(o, P, cs, cs + 34.5, 7.4, 5.8);
  }
  // Iconic Grand Casino framed at the end of the opening straight!
  o.push({ t: 'casino', x: 8, y: -228, h: 0 });
  o.push({ t: 'casino', x: 186, y: -90, h: -Math.PI / 2 });
  blockFill(o, r, 12, -190, 142, 10, { maxs: 28, park: 0.18 });
  blockFill(o, r, -110, -320, -11, 130, { maxs: 30 });
  blockFill(o, r, 165, -320, 280, 130, { maxs: 30 });
  blockFill(o, r, 35, -320, 165, -213, { maxs: 30 });
  blockFill(o, r, -11, 33, 165, 130, { maxs: 30 });
  scn.loopTraffic = [{ off: 4.5, v: -11, n: 5 }];
  return o;
}

export const SCN = (() => {
  const N = -Math.PI / 2;
  const R = 4.8, TH = Math.acos(1 - 2.6 / (2 * R)) / D2R;
  return [
    {
      id: 'launch', name: 'Launch', subtitle: 'CASINO BOULEVARD',
      goal: 'Pull away cleanly & stop at the line',
      start: { pose: { x: 5.25, y: 0, h: N } },
      legs: [{ dir: 1, prims: [{ s: 160 }], end: 'stop', zb: 4, za: 0.6, ext: 50 }],
      scene: sceneLaunch,
      lanes: [{ x: -1.75, dir: -1, v: 11, n: 4 }],
    },
    {
      id: 'parallel', name: 'Parallel', subtitle: 'RUE DES BOUTIQUES',
      goal: 'Slot into the curbside bay without bumping',
      start: { pose: { x: 2.15, y: 14, h: N } },
      legs: [
        { dir: 1, prims: [{ s: 14 }], end: 'turn', zb: 0.8, ext: 10 },
        { dir: -1, prims: [{ s: 0.8 }, { arc: -TH, R }, { arc: TH, R }, { s: 1 }], end: 'turn', zb: 0.8, wall: { axis: 'y', v: 11.27, sgn: 1 } },
        { dir: 1, prims: [{ s: 0.66 }, { s: 1 }], end: 'stop', zb: 0.6, za: 9, wall: { axis: 'y', v: 2.2, sgn: -1 } },
      ],
      scene: sceneParallel,
    },
    {
      id: '3pt', name: '3-Point', subtitle: 'VILLA CORNICHE',
      goal: 'Reverse cleanly across the narrow lane',
      start: { pose: { x: 2.2, y: 0, h: N } },
      legs: [
        { dir: 1, prims: [{ s: 1 }, { arc: -75, R: 4.8 }, { s: 0.8 }], end: 'turn', zb: 0.8, wall: { axis: 'x', v: -4.9, sgn: -1 } },
        { dir: -1, prims: [{ s: 0.8 }, { arc: -30, R: 4.8 }, { s: 0.8 }], end: 'turn', zb: 0.8, wall: { axis: 'x', v: 4.9, sgn: 1 } },
        { dir: 1, prims: [{ s: 0.8 }, { arc: -75, R: 4.8 }, { s: 40 }], end: 'line' },
      ],
      scene: scene3pt,
    },
    {
      id: 'merge', name: 'Merge', subtitle: 'AUTOROUTE RAMP',
      goal: 'Hit 50 MPH before joining expressway traffic',
      start: { pose: { x: 0, y: 0, h: -130 * D2R } },
      legs: [{ dir: 1, prims: [{ s: 30 }, { arc: 40, R: 180 }, { s: 110 }, { arc: -6.05, R: 331 }, { arc: 6.05, R: 331 }, { s: 450 }], end: 'line' }],
      marks: { pA: 30 + 180 * 40 * D2R, pS: 30 + 180 * 40 * D2R + 110 + 2 * 331 * 6.05 * D2R },
      checks: [{ k: 0, type: 'min', p: 30 + 180 * 40 * D2R + 110, mph: 50, fault: 'Slow' }],
      scene: sceneMerge,
    },
    {
      id: 'exit', name: 'Exit', subtitle: 'MONTE CARLO EXIT',
      goal: 'Downshift to 45 MPH for the ramp, stop at sign',
      start: { pose: { x: 0, y: 0, h: N }, v: 29.06, gear: '5' },
      legs: [{ dir: 1, prims: [{ s: 100 }, { arc: 6.05, R: 331 }, { arc: -6.05, R: 331 }, { s: 70 }, { arc: 40, R: 150 }, { s: 60 }, { arc: -40, R: 130 }, { s: 90 }], end: 'stop', zb: 5, za: 0.8, ext: 15 }],
      marks: { pS0: 100, pS1: 100 + 2 * 331 * 6.05 * D2R, pG: 100 + 2 * 331 * 6.05 * D2R + 50 },
      checks: [{ k: 0, type: 'max', p0: 100 + 2 * 331 * 6.05 * D2R + 70, p1: 100 + 2 * 331 * 6.05 * D2R + 70 + 150 * 40 * D2R, mph: 45, fault: 'Fast' }],
      scene: sceneExit,
    },
    {
      id: 'free', name: 'Free', subtitle: 'MONTE CARLO LOOP',
      goal: 'Endless wet midnight street circuit',
      start: { pose: { x: 0, y: 0, h: N } },
      legs: [{ dir: 1, prims: [{ s: 180 }, { arc: 90, R: 22 }, { s: 110 }, { arc: 90, R: 22 }, { s: 180 }, { arc: 90, R: 22 }, { s: 110 }, { arc: 90, R: 22 }], end: 'loop' }],
      scene: sceneFree,
    },
  ];
})();
