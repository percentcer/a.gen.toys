// Clutch 3D — High-Octane + Sober WebAudio Synthesizer
import { PHYS, clamp } from './sim.js';

const RPM = PHYS.RPM;

export function createAudio() {
  const AU = { ctx: null, on: true };

  function init() {
    if (AU.ctx) {
      if (AU.ctx.state === 'suspended') AU.ctx.resume();
      return;
    }
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      AU.ctx = ac;
      const master = ac.createGain();
      master.gain.value = AU.on ? 0.48 : 0;
      master.connect(ac.destination);
      AU.master = master;

      // Engine harmonic synth: primary sawtooth + sub square + warm midrange triangle
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 380;
      lp.Q.value = 3.5;

      const eg = ac.createGain();
      eg.gain.value = 0;
      lp.connect(eg);
      eg.connect(master);

      const o1 = ac.createOscillator(); o1.type = 'sawtooth';
      const o2 = ac.createOscillator(); o2.type = 'square';
      const o3 = ac.createOscillator(); o3.type = 'triangle';
      const g2 = ac.createGain(); g2.gain.value = 0.34;
      const g3 = ac.createGain(); g3.gain.value = 0.25;
      o1.connect(lp);
      o2.connect(g2); g2.connect(lp);
      o3.connect(g3); g3.connect(lp);
      o1.start(); o2.start(); o3.start();
      Object.assign(AU, { lp, eg, o1, o2, o3 });

      // Shared white noise buffer for gear grind, wet tire spray & synchro
      const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      AU.noise = nb;

      // Gear grind channel
      const ns = ac.createBufferSource(); ns.buffer = nb; ns.loop = true;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 3.2;
      const gg = ac.createGain(); gg.gain.value = 0;
      ns.connect(bp); bp.connect(gg); gg.connect(master); ns.start();
      AU.grind = gg;

      // Wet tire road hiss channel
      const ts = ac.createBufferSource(); ts.buffer = nb; ts.loop = true;
      const tbp = ac.createBiquadFilter(); tbp.type = 'bandpass'; tbp.frequency.value = 1100; tbp.Q.value = 0.8;
      const tg = ac.createGain(); tg.gain.value = 0;
      ts.connect(tbp); tbp.connect(tg); tg.connect(master); ts.start();
      AU.tire = tg; AU.tireF = tbp;

      // Starter motor
      const st = ac.createOscillator(); st.type = 'sawtooth'; st.frequency.value = 95;
      const sg = ac.createGain(); sg.gain.value = 0;
      st.connect(sg); sg.connect(master); st.start();
      AU.starter = sg; AU.stOsc = st;
    } catch (e) {
      AU.ctx = null;
    }
  }

  function frame(s) {
    if (!AU.ctx) return;
    const t = AU.ctx.currentTime;
    const rpm = Math.max(0, s.we * RPM);
    const f = Math.max(10, (rpm / 60) * 2);
    AU.o1.frequency.setTargetAtTime(f, t, 0.02);
    AU.o2.frequency.setTargetAtTime(f * 0.5, t, 0.02);
    AU.o3.frequency.setTargetAtTime(f * 1.5, t, 0.02);
    AU.lp.frequency.setTargetAtTime(210 + s.thr * 1950 + rpm * 0.16, t, 0.035);

    const lug = s.locked && s.running && rpm < 1100 && s.gear !== 'N' ? 0.045 : 0;
    const limiterCut = rpm > PHYS.C.limiter - 40 ? 0.45 : 1.0;
    const gain = s.running ? (0.065 + 0.125 * s.thr + (rpm / 6500) * 0.055 + lug) * limiterCut : (s.crank > 0 ? 0.03 : 0);
    AU.eg.gain.setTargetAtTime(gain, t, s.running ? 0.04 : 0.12);

    AU.starter.gain.setTargetAtTime(s.crank > 0 ? 0.055 * (0.6 + 0.4 * Math.sin(t * 60)) : 0, t, 0.02);
    AU.stOsc.frequency.setTargetAtTime(80 + rpm * 0.1, t, 0.05);

    // Wet tire hiss scales with speed
    const sp = Math.abs(s.v);
    const tireGain = clamp((sp - 1.5) / 36, 0, 0.09);
    AU.tire.gain.setTargetAtTime(tireGain, t, 0.08);
    AU.tireF.frequency.setTargetAtTime(700 + sp * 45, t, 0.08);
  }

  function grindSound() {
    if (!AU.ctx) return;
    const t = AU.ctx.currentTime;
    AU.grind.gain.cancelScheduledValues(t);
    AU.grind.gain.setValueAtTime(0.24, t);
    AU.grind.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
  }

  function shiftClick(clean = true) {
    if (!AU.ctx) return;
    const ac = AU.ctx, t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(clean ? 420 : 280, t);
    o.frequency.exponentialRampToValueAtTime(clean ? 140 : 90, t + 0.055);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(g); g.connect(AU.master);
    o.start(t); o.stop(t + 0.08);
  }

  function thud(f = 55, v = 0.5) {
    if (!AU.ctx) return;
    const ac = AU.ctx, t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(f * 2, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.15);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(AU.master);
    o.start(t); o.stop(t + 0.4);
  }

  function chime() {
    if (!AU.ctx) return;
    const ac = AU.ctx, t = ac.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.08);
      g.gain.linearRampToValueAtTime(0.12, t + i * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.55);
      o.connect(g); g.connect(AU.master);
      o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.62);
    });
  }

  function setMute(on) {
    AU.on = on;
    if (AU.master) AU.master.gain.value = on ? 0.48 : 0;
  }

  return { AU, init, frame, grindSound, shiftClick, thud, chime, setMute };
}
