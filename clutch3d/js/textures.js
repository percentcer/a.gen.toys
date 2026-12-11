// Clutch 3D — Procedural PBR textures (Belle Époque facades, wet asphalt, liveries, signs, glows)
import * as THREE from 'three';

function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function makeTex(canvas, repeatX = 1, repeatY = 1, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ---------------- Soft radial glow sprite ---------------- */
export function createGlowTexture(inner = 'rgba(255,220,150,1)', mid = 'rgba(255,155,60,0.45)', outer = 'rgba(255,100,20,0)') {
  const [c, g] = mkCanvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.25, mid);
  gr.addColorStop(0.65, outer.replace(/,0\)/, ',0.08)'));
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------------- Belle Époque / Monte Carlo building facades ---------------- */
export function createFacadeSet(variant = 0, isHouse = false) {
  const W = 512, H = 512;
  const [ca, ga] = mkCanvas(W, H);
  const [ce, ge] = mkCanvas(W, H);

  // Deterministic pseudo-rng per variant
  let s = (variant * 2654435761 + (isHouse ? 777 : 13)) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);

  // Stone base palettes (warm Riviera limestone / cream / ochre / slate)
  const palettes = isHouse
    ? [['#786554', '#5b4b3e'], ['#847766', '#615648'], ['#6f5e53', '#52453c'], ['#7a6c5e', '#584e44']]
    : [['#8e7e6a', '#675b4c'], ['#7d7061', '#5c5246'], ['#97856d', '#70604c'], ['#736d66', '#544f49']];
  const [stone, darkStone] = palettes[variant % palettes.length];

  // Fill stone base
  ga.fillStyle = stone;
  ga.fillRect(0, 0, W, H);
  ge.fillStyle = '#000000';
  ge.fillRect(0, 0, W, H);

  // Subtle horizontal stone ashlar courses & weathering
  for (let y = 0; y < H; y += 16) {
    ga.fillStyle = y % 32 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,245,225,0.04)';
    ga.fillRect(0, y, W, 2);
  }
  // Vertical limestone noise streaks
  for (let i = 0; i < 120; i++) {
    ga.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,240,210,0.04)';
    ga.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 20 + rnd() * 90);
  }

  const cols = isHouse ? 4 : 6;
  const rows = isHouse ? 2 : 5;
  const cw = W / cols;
  const rh = H / rows;

  // Ground floor arcade / boutique storefront (bottom row: r = rows - 1)
  const gfY = H - rh;
  ga.fillStyle = darkStone;
  ga.fillRect(0, gfY, W, rh);
  // Cornice band above ground floor
  ga.fillStyle = '#b6a388';
  ga.fillRect(0, gfY - 5, W, 8);
  ga.fillStyle = 'rgba(0,0,0,0.35)';
  ga.fillRect(0, gfY + 3, W, 4);

  // Draw rows of windows
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Floor stringcourse molding
    ga.fillStyle = 'rgba(255,235,205,0.16)';
    ga.fillRect(0, y0, W, 4);
    ga.fillStyle = 'rgba(0,0,0,0.28)';
    ga.fillRect(0, y0 + 4, W, 3);

    for (let c = 0; c < cols; c++) {
      const cx = c * cw + cw * 0.5;
      const isGround = r === rows - 1;
      const winW = isGround ? cw * 0.68 : cw * 0.48;
      const winH = isGround ? rh * 0.72 : rh * 0.62;
      const wx = cx - winW * 0.5;
      const wy = y0 + (isGround ? rh * 0.16 : rh * 0.18);

      // Ornate stone window surround / arch
      ga.fillStyle = '#b4a083';
      ga.fillRect(wx - 5, wy - 6, winW + 10, winH + 10);
      ga.fillStyle = 'rgba(0,0,0,0.45)';
      ga.fillRect(wx - 2, wy - 2, winW + 4, winH + 4);

      // Decide if window is warmly illuminated
      const litChance = isGround ? (isHouse ? 0.55 : 0.82) : (isHouse ? 0.48 : 0.44);
      const lit = rnd() < litChance;
      const warmth = rnd();

      const drawWindowShape = (ctx, fill) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        if (!isHouse && (isGround || r === 1)) {
          // Classical arched top
          const rad = winW * 0.5;
          ctx.arc(cx, wy + rad * 0.7, rad, Math.PI, 0);
          ctx.lineTo(wx + winW, wy + winH);
          ctx.lineTo(wx, wy + winH);
          ctx.closePath();
        } else {
          ctx.rect(wx, wy, winW, winH);
        }
        ctx.fill();
      };

      if (lit) {
        const lum = 0.55 + rnd() * 0.45;
        const rC = Math.round((255) * lum);
        const gC = Math.round((190 + warmth * 40) * lum);
        const bC = Math.round((105 + warmth * 45) * lum);
        const grA = ga.createLinearGradient(0, wy, 0, wy + winH);
        grA.addColorStop(0, `rgb(${Math.min(255, rC + 20)},${Math.min(255, gC + 20)},${Math.min(255, bC + 15)})`);
        grA.addColorStop(0.55, `rgb(${rC},${gC},${bC})`);
        grA.addColorStop(1, `rgb(${Math.round(rC * 0.65)},${Math.round(gC * 0.52)},${Math.round(bC * 0.35)})`);
        drawWindowShape(ga, grA);

        const grE = ge.createLinearGradient(0, wy, 0, wy + winH);
        grE.addColorStop(0, `rgb(${Math.min(255, rC + 30)},${Math.min(255, gC + 15)},${Math.min(255, bC)})`);
        grE.addColorStop(1, `rgb(${Math.round(rC * 0.75)},${Math.round(gC * 0.55)},${Math.round(bC * 0.25)})`);
        drawWindowShape(ge, grE);
      } else {
        // Dark reflective midnight window glass
        const grD = ga.createLinearGradient(0, wy, 0, wy + winH);
        grD.addColorStop(0, '#131b26');
        grD.addColorStop(1, '#1d2229');
        drawWindowShape(ga, grD);
      }

      // Mullions / French window panes
      const mullion = (ctx) => {
        ctx.fillStyle = '#1d1b18';
        ctx.fillRect(cx - 1.5, wy, 3, winH);
        ctx.fillRect(wx, wy + winH * 0.45, winW, 2.5);
        if (!isGround && !isHouse) {
          // Wrought iron Juliet balcony balustrade
          ctx.fillStyle = '#121214';
          ctx.fillRect(wx - 4, wy + winH * 0.72, winW + 8, 3);
          for (let bx = wx - 2; bx <= wx + winW + 2; bx += 6) {
            ctx.fillRect(bx, wy + winH * 0.72, 1.5, winH * 0.28);
          }
        }
      };
      mullion(ga);
      if (lit) mullion(ge);
    }
  }

  // Top roof cornice
  ga.fillStyle = '#bca98c';
  ga.fillRect(0, 0, W, 10);
  ga.fillStyle = 'rgba(0,0,0,0.4)';
  ga.fillRect(0, 10, W, 5);

  return {
    map: makeTex(ca, 1, 1, true),
    emissiveMap: makeTex(ce, 1, 1, true),
  };
}

/* ---------------- Wet Asphalt Normal + Puddle Map ---------------- */
export function createAsphaltTextures() {
  const N = 256;
  const [cN, gN] = mkCanvas(N, N);
  const [cP, gP] = mkCanvas(N, N);

  const imgN = gN.createImageData(N, N);
  const imgP = gP.createImageData(N, N);

  // Tileable value noise helper
  const perm = new Uint8Array(512);
  let seed = 1337;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const p0 = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p0[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p0[i]; p0[i] = p0[j]; p0[j] = t; }
  for (let i = 0; i < 512; i++) perm[i] = p0[i & 255];

  function hash2(ix, iy, period) {
    ix = ((ix % period) + period) % period;
    iy = ((iy % period) + period) % period;
    return perm[(perm[ix & 255] + iy) & 255] / 255;
  }
  function vnoise(x, y, period) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, period), b = hash2(ix + 1, iy, period);
    const c = hash2(ix, iy + 1, period), d = hash2(ix + 1, iy + 1, period);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(u, v) {
    return (
      vnoise(u * 4, v * 4, 4) * 0.50 +
      vnoise(u * 8, v * 8, 8) * 0.28 +
      vnoise(u * 16, v * 16, 16) * 0.14 +
      vnoise(u * 32, v * 32, 32) * 0.08
    );
  }

  const hBuf = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      // Macro puddle height + fine aggregate grain
      const puddle = fbm(u, v);
      const grain = hash2(x, y, N) * 0.5 + vnoise(u * 64, v * 64, 64) * 0.5;
      hBuf[y * N + x] = grain;
      // Wetness: smooth puddles where puddle > 0.48
      const wet = Math.max(0, Math.min(1, (puddle - 0.34) / 0.34));
      const idx = (y * N + x) * 4;
      // R = wetness (1 = mirror puddle, 0 = damp asphalt), G = aggregate albedo variation, B = tire polish
      imgP.data[idx] = Math.round(wet * 255);
      imgP.data[idx + 1] = Math.round((0.6 + grain * 0.4) * 255);
      imgP.data[idx + 2] = Math.round(puddle * 255);
      imgP.data[idx + 3] = 255;
    }
  }
  // Compute normal map from aggregate grain
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N, xp = (x + 1) % N;
      const ym = (y - 1 + N) % N, yp = (y + 1) % N;
      const dx = (hBuf[y * N + xp] - hBuf[y * N + xm]) * 1.4;
      const dy = (hBuf[yp * N + x] - hBuf[ym * N + x]) * 1.4;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * N + x) * 4;
      imgN.data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      imgN.data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      imgN.data[idx + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      imgN.data[idx + 3] = 255;
    }
  }
  gN.putImageData(imgN, 0, 0);
  gP.putImageData(imgP, 0, 0);

  return {
    normalMap: makeTex(cN, 1, 1, false),
    puddleMap: makeTex(cP, 1, 1, false),
  };
}

/* ---------------- Hero Car Rear Fascia & Side Livery ---------------- */
export function createCarRearTexture() {
  const [c, g] = mkCanvas(512, 256);
  // Pearl warm white base
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#f4f1ea');
  bg.addColorStop(0.5, '#eae5db');
  bg.addColorStop(1, '#d8d2c6');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 256);

  // Trunk seam line
  g.strokeStyle = 'rgba(30,30,35,0.35)';
  g.lineWidth = 2;
  g.strokeRect(86, 12, 340, 118);

  // Honda/Accord emblem & script
  g.fillStyle = '#383c44';
  g.font = '700 18px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('ACCORD', 256, 62);
  g.fillStyle = '#6d727c';
  g.font = 'italic 600 12px Georgia, serif';
  g.fillText('2.4 i-VTEC  ·  88E5', 256, 82);

  // License plate recess
  g.fillStyle = '#24252a';
  g.fillRect(198, 134, 116, 68);
  // Monaco / Euro warm-amber license plate (homage to screenshot's M3-467-WH amber plate!)
  const pl = g.createLinearGradient(0, 138, 0, 198);
  pl.addColorStop(0, '#e39a2b');
  pl.addColorStop(1, '#c27917');
  g.fillStyle = pl;
  g.fillRect(203, 138, 106, 60);
  // Blue Euro band on left
  g.fillStyle = '#1b479e';
  g.fillRect(203, 138, 13, 60);
  g.fillStyle = '#ffd24c';
  g.fillRect(207, 146, 5, 5);
  g.fillStyle = '#fff';
  g.font = '700 8px sans-serif';
  g.fillText('MC', 210, 190);
  // Plate text
  g.fillStyle = '#151518';
  g.font = '800 22px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.fillText('K24', 262, 164);
  g.fillText('88E-5', 262, 189);

  // Subtle motorsport decals on bumper (homage to screenshot's COBRA / KONI / MOTEGI)
  g.fillStyle = '#1b1d22';
  g.textAlign = 'left';
  g.font = '900 italic 19px system-ui, sans-serif';
  g.fillText('SOBER', 48, 190);
  g.font = '800 13px system-ui, sans-serif';
  g.fillText('K24Z2', 92, 160);
  // Little badge circle "21"
  g.strokeStyle = '#222';
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(174, 158, 10, 0, Math.PI * 2); g.stroke();
  g.font = '700 10px sans-serif'; g.textAlign = 'center';
  g.fillText('5M', 174, 162);

  g.textAlign = 'right';
  g.font = '900 italic 17px system-ui, sans-serif';
  g.fillText('SYNCHRO', 466, 188);
  g.font = '800 italic 13px system-ui, sans-serif';
  g.fillText('CLUTCH', 442, 156);

  // Bottom diffuser trim
  g.fillStyle = '#181a1f';
  g.fillRect(0, 214, 512, 42);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createCarSideTexture() {
  const [c, g] = mkCanvas(512, 256);
  g.fillStyle = '#efebe2';
  g.fillRect(0, 0, 512, 256);

  // Signature diagonal matte-black graphic stripes on rear quarter (homage to screenshot!)
  g.fillStyle = '#1b1d22';
  for (let i = 0; i < 6; i++) {
    const x = 315 + i * 24;
    g.beginPath();
    g.moveTo(x, 20);
    g.lineTo(x + 12, 20);
    g.lineTo(x - 16, 175);
    g.lineTo(x - 28, 175);
    g.closePath();
    g.fill();
  }
  // Subtle door seam & rocker sill
  g.strokeStyle = 'rgba(20,22,26,0.22)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(150, 25); g.lineTo(150, 225);
  g.moveTo(310, 25); g.lineTo(310, 225);
  g.stroke();
  g.fillStyle = '#1b1d22';
  g.fillRect(0, 228, 512, 28);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ---------------- Glowing LED Chevron Turn Board ---------------- */
export function createChevronTexture() {
  const [c, g] = mkCanvas(256, 256);
  g.fillStyle = '#121318';
  g.fillRect(0, 0, 256, 256);
  // Subtle metallic frame
  g.strokeStyle = '#343844';
  g.lineWidth = 10;
  g.strokeRect(6, 6, 244, 244);

  // Crisp glowing white/warm chevron arrow (just like the screenshot's illuminated curve boards!)
  g.fillStyle = '#fff9ee';
  g.shadowColor = '#ffd599';
  g.shadowBlur = 18;
  g.beginPath();
  g.moveTo(82, 34);
  g.lineTo(148, 34);
  g.lineTo(206, 128);
  g.lineTo(148, 222);
  g.lineTo(82, 222);
  g.lineTo(140, 128);
  g.closePath();
  g.fill();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------------- Road Signs (STOP, MIN 50, 45 MPH) ---------------- */
export function createSignTexture(kind, num) {
  const [c, g] = mkCanvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  if (kind === 'stop') {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + i * Math.PI / 4;
      const px = 128 + Math.cos(a) * 116;
      const py = 128 + Math.sin(a) * 116;
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath();
    g.fillStyle = '#d12620';
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = '#f8f6f0';
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '800 68px "Barlow Condensed", system-ui, sans-serif';
    g.fillText('STOP', 128, 134);
  } else {
    const adv = kind === 'adv';
    g.fillStyle = adv ? '#f3bf27' : '#f4f2eb';
    g.beginPath();
    g.roundRect(24, 10, 208, 236, 18);
    g.fill();
    g.lineWidth = 10;
    g.strokeStyle = '#15161a';
    g.stroke();
    g.fillStyle = '#15161a';
    g.font = '800 44px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(adv ? 'RAMP' : 'MIN', 128, 62);
    g.font = '900 108px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(String(num), 128, 152);
    g.font = '800 32px "Barlow Condensed", system-ui, sans-serif';
    g.fillText('MPH', 128, 214);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------------- Striped Boutique Awning Texture ---------------- */
export function createAwningTexture(colorA = '#7a2520', colorB = '#e8dfd0') {
  const [c, g] = mkCanvas(256, 128);
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 === 0 ? colorA : colorB;
    g.fillRect(i * sw, 0, sw, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
