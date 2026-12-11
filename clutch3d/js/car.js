// Clutch 3D — High-Detail Open GLB Hero Car (Pearl White Ferrari 458 Italia) & GLB Traffic Vehicles
import * as THREE from 'three';
import { createGlowTexture } from './textures.js';
import { clamp } from './sim.js';

function createPlateTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  // Monaco/Euro amber license plate (`K24 · 88E-5`)
  const pl = g.createLinearGradient(0, 0, 0, 96);
  pl.addColorStop(0, '#e89d2a');
  pl.addColorStop(1, '#c47814');
  g.fillStyle = pl;
  g.fillRect(0, 0, 256, 96);
  g.fillStyle = '#1b479e';
  g.fillRect(0, 0, 32, 96);
  g.fillStyle = '#ffd24c';
  g.fillRect(10, 14, 12, 12);
  g.fillStyle = '#fff';
  g.font = '700 18px sans-serif';
  g.textAlign = 'center';
  g.fillText('MC', 16, 82);
  g.fillStyle = '#141418';
  g.font = '800 50px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.textBaseline = 'middle';
  g.fillText('K24·88E5', 146, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ============================================================================
   HERO CAR — Official Three.js Ferrari 458 Italia GLB in Glossy Pearl White
   with real spinning/steering wheels, active ruby taillights, xenon headlights,
   reverse lamps, amber Monaco plate, suspension physics & wet tire spray!
   ============================================================================ */
export function createHeroCar(assets) {
  const root = new THREE.Group();
  const body = new THREE.Group(); // suspension-sprung body
  root.add(body);

  // Materials for dynamic car lighting & glossy Pearl White clearcoat
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xeae7e0,
    roughness: 0.14,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.25,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x05070c,
    roughness: 0.04,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.0,
    transparent: true,
    opacity: 0.88,
  });
  const carbonMat = new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.34, metalness: 0.45 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa2b0, roughness: 0.18, metalness: 0.92 });
  const brakeTailMat = new THREE.MeshStandardMaterial({
    color: 0x600606, emissive: 0xff160c, emissiveIntensity: 2.2, roughness: 0.12, metalness: 0.2,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 3.8, roughness: 0.08,
  });
  const revMat = new THREE.MeshStandardMaterial({
    color: 0xd0d6e0, emissive: 0xeef6ff, emissiveIntensity: 0.0, roughness: 0.12,
  });

  const wheels = [];
  const frontSteerPivots = [];
  let steeringWheel = null;

  if (assets?.raw?.ferrari) {
    const model = assets.raw.ferrari.scene.clone(true);
    // Measure exact bounds so car sits flush on y = 0 and centered in X/Z
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const sz = new THREE.Vector3(), ctr = new THREE.Vector3();
    box.getSize(sz); box.getCenter(ctr);

    const carWrap = new THREE.Group();
    model.position.set(-ctr.x, -box.min.y, -ctr.z);
    // Scale slightly to match 4.45m realistic wheelbase/footprint
    const sc = 4.45 / Math.max(sz.x, sz.z, 1);
    carWrap.scale.setScalar(sc);
    carWrap.add(model);
    body.add(carWrap);

    // Assign photorealistic Pearl White clearcoat & night emissive materials!
    model.traverse(o => {
      if (!o.isMesh) return;
      const n = (o.name || '').toLowerCase();
      const mn = (o.material?.name || '').toLowerCase();
      if (n === 'body' || mn === 'body_color') {
        o.material = paintMat;
      } else if (n === 'glass' || mn === 'glass_gray') {
        o.material = glassMat;
      } else if (n === 'lights_red' || mn === 'taillight_glass') {
        o.material = brakeTailMat;
      } else if (n === 'lights' || n === 'leds' || mn === 'projector_glass') {
        o.material = headMat;
      } else if (n.includes('carbon') || mn.includes('carbon')) {
        o.material = carbonMat;
      } else if (n.startsWith('rim_') || mn === 'metal_chrome') {
        o.material = rimMat;
      } else if (mn === 'tires') {
        o.material = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.82, metalness: 0.04 });
      }
    });

    // Grab all 4 wheel nodes & wrap front wheels in steering pivots!
    for (const wName of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      const wNode = model.getObjectByName(wName);
      if (!wNode) continue;
      if (wName === 'wheel_fl' || wName === 'wheel_fr') {
        const pivot = new THREE.Group();
        pivot.position.copy(wNode.position);
        wNode.parent.add(pivot);
        wNode.position.set(0, 0, 0);
        pivot.add(wNode);
        frontSteerPivots.push(pivot);
      }
      wheels.push(wNode);
    }
    steeringWheel = model.getObjectByName('steering_wheel');
  }

  // Amber Monaco license plate (`K24·88E5`) cleanly above the Ferrari's triple center exhaust!
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.115),
    new THREE.MeshStandardMaterial({ map: createPlateTexture(), roughness: 0.3, metalness: 0.15 })
  );
  plateMesh.position.set(0, 0.56, 2.13);
  body.add(plateMesh);

  for (const sx of [-0.30, 0.30]) {
    const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.038, 0.04), revMat);
    revLamp.position.set(sx, 0.56, 2.12);
    body.add(revLamp);
  }

  // Soft ruby taillight halo sprites positioned right on the Ferrari's twin round taillights!
  const redGlowTex = createGlowTexture('rgba(255,60,35,0.92)', 'rgba(220,18,10,0.38)', 'rgba(180,0,0,0)');
  const tailGlowSprites = [];
  for (const sx of [-0.66, 0.66]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: redGlowTex, color: 0xff2414, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55,
    }));
    sp.position.set(sx, 0.78, 2.18);
    sp.scale.set(0.75, 0.55, 1);
    body.add(sp);
    tailGlowSprites.push(sp);
  }

  // Clean license plate light + dynamic crimson brake light bouncing off wet asphalt!
  const plateGlow = new THREE.PointLight(0xfff0d6, 0.45, 3.2, 2.0);
  plateGlow.position.set(0, 0.52, 2.55);
  body.add(plateGlow);

  const brakeLight = new THREE.PointLight(0xff1e10, 1.1, 9, 2.0);
  brakeLight.position.set(0, 0.72, 2.75);
  body.add(brakeLight);

  // Dual Xenon Headlight SpotLight casting onto the wet midnight boulevard!
  const headSpot = new THREE.SpotLight(0xffecc8, 48, 65, Math.PI * 0.29, 0.65, 1.35);
  headSpot.position.set(0, 0.66, -2.05);
  const headTarget = new THREE.Object3D();
  headTarget.position.set(0, 0.0, -28);
  body.add(headSpot);
  body.add(headTarget);
  headSpot.target = headTarget;

  // Deep grounded contact shadow
  const shTex = createGlowTexture('rgba(0,0,0,0.96)', 'rgba(0,0,0,0.72)', 'rgba(0,0,0,0)');
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 5.15),
    new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0.94 })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.014;
  root.add(shadowPlane);

  // Wet tire spray mist behind rear tires
  const SPRAY_N = 44;
  const sprayPos = new Float32Array(SPRAY_N * 3);
  const sprayVel = [];
  const sprayAge = new Float32Array(SPRAY_N);
  for (let i = 0; i < SPRAY_N; i++) {
    sprayAge[i] = Math.random();
    sprayVel.push(new THREE.Vector3());
    sprayPos[i * 3 + 1] = -99;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    map: createGlowTexture('rgba(205,192,175,0.28)', 'rgba(145,135,125,0.10)', 'rgba(100,100,100,0)'),
    size: 0.88, transparent: true, opacity: 0.30, depthWrite: false,
  });
  const sprayPts = new THREE.Points(sprayGeo, sprayMat);
  sprayPts.frustumCulled = false;

  let pitch = 0, roll = 0, wheelAngle = 0, steerAngle = 0;

  function update(s, pose, curvature, dt, shakeAmt) {
    root.position.set(pose.x, 0, pose.y);
    root.rotation.y = -pose.h - Math.PI / 2;

    // Spin all 4 real GLB wheels & steer front wheels smoothly along the rail!
    wheelAngle -= (s.v / 0.332) * dt;
    const tgtSteer = clamp(-curvature * 2.8, -0.52, 0.52);
    steerAngle += (tgtSteer - steerAngle) * Math.min(1, dt * 12);
    for (const w of wheels) w.rotation.x = wheelAngle;
    for (const p of frontSteerPivots) p.rotation.y = steerAngle;
    if (steeringWheel) steeringWheel.rotation.y = steerAngle * 2.5;

    // Dynamic suspension pitch, cornering roll, lugging & clutch lurch shudder!
    const accel = clamp((s.FdAvg / 1465) - s.brake * 8.5 * Math.sign(s.v || 1), -12, 10);
    const tgtPitch = clamp(-accel * 0.0048, -0.04, 0.04);
    const latG = clamp(s.v * s.v * curvature * 0.0042, -0.05, 0.05);
    pitch += (tgtPitch - pitch) * Math.min(1, dt * 10);
    roll += (latG - roll) * Math.min(1, dt * 9);

    const rpm = Math.abs(s.we * (30 / Math.PI));
    const lug = s.running && s.locked && s.gear !== 'N' && rpm < 1050 ? (1050 - rpm) / 650 : 0;
    const crankJit = s.crank > 0 ? 0.015 : 0;
    const vib = (lug * 0.013 + crankJit + shakeAmt * 0.022);
    body.rotation.x = pitch + (vib ? (Math.random() - 0.5) * vib : 0);
    body.rotation.z = roll + (vib ? (Math.random() - 0.5) * vib * 1.4 : 0);
    body.position.y = (vib ? (Math.random() - 0.5) * vib * 0.5 : 0);

    // Brake, stall hazard & reverse lamp feedback
    const braking = s.brake > 0.04;
    const reversing = s.gear === 'R';
    const stallBlink = !s.running && ((performance.now() / 360) | 0) % 2 === 0;
    brakeTailMat.emissiveIntensity = braking ? 7.5 : (stallBlink ? 4.2 : 2.1);
    revMat.emissiveIntensity = reversing ? 5.2 : 0.0;
    brakeLight.intensity = braking ? 5.2 : 1.1;
    brakeLight.color.setHex(reversing && !braking ? 0xddeeff : 0xff1e10);
    for (const sp of tailGlowSprites) {
      sp.material.opacity = braking ? 0.92 : 0.45;
      const sc = braking ? 1.15 : 0.68;
      sp.scale.set(sc, sc * 0.72, 1);
    }

    // Tire spray
    const sp = Math.abs(s.v);
    const cosH = Math.cos(pose.h), sinH = Math.sin(pose.h);
    const rx = -sinH, rz = cosH;
    for (let i = 0; i < SPRAY_N; i++) {
      sprayAge[i] += dt * (1.8 + sp * 0.06);
      if (sprayAge[i] >= 1) {
        sprayAge[i] -= 1;
        if (sp > 4.5) {
          const side = (i & 1) ? 0.86 : -0.86;
          const back = -1.78 * Math.sign(s.v || 1);
          sprayPos[i * 3] = pose.x + cosH * back + rx * side + (Math.random() - 0.5) * 0.2;
          sprayPos[i * 3 + 1] = 0.12 + Math.random() * 0.14;
          sprayPos[i * 3 + 2] = pose.y + sinH * back + rz * side + (Math.random() - 0.5) * 0.2;
          sprayVel[i].set(
            -cosH * sp * 0.22 + (Math.random() - 0.5) * 1.0,
            0.5 + Math.random() * 0.9,
            -sinH * sp * 0.22 + (Math.random() - 0.5) * 1.0
          );
        } else {
          sprayPos[i * 3 + 1] = -99;
        }
      } else if (sprayPos[i * 3 + 1] > -10) {
        sprayPos[i * 3] += sprayVel[i].x * dt;
        sprayPos[i * 3 + 1] += sprayVel[i].y * dt;
        sprayPos[i * 3 + 2] += sprayVel[i].z * dt;
        sprayVel[i].y -= 2.2 * dt;
      }
    }
    sprayGeo.attributes.position.needsUpdate = true;
    sprayMat.opacity = clamp((sp - 4) / 26, 0, 0.30);
  }

  return { root, sprayPts, update };
}

/* ============================================================================
   TRAFFIC & PARKED CARS — Real 3D Open GLB Sedans, SUVs & Hatchbacks!
   ============================================================================ */
const tHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.4, 1.8) });
const tTailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.22, 0.12) });
const tLightGeo = new THREE.BoxGeometry(0.32, 0.11, 0.06);
const tShadowGeo = new THREE.PlaneGeometry(2.55, 5.15);
let tShadowMat = null;
let trafficCounter = 0;

export function createTrafficCar(hexColor, isMoving = true, assets = null) {
  const g = new THREE.Group();
  const pool = assets?.traffic || [];

  // Grounded AO contact shadow beneath every parked & moving traffic car!
  if (!tShadowMat) {
    tShadowMat = new THREE.MeshBasicMaterial({
      map: createGlowTexture('rgba(0,0,0,0.95)', 'rgba(0,0,0,0.68)', 'rgba(0,0,0,0)'),
      transparent: true, depthWrite: false, opacity: 0.90,
    });
  }
  const sh = new THREE.Mesh(tShadowGeo, tShadowMat);
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.013;
  g.add(sh);

  if (pool.length > 0) {
    const entry = pool[(trafficCounter++) % pool.length];
    const m = assets.clone(entry.scene);
    // Tint body paint subtly for color variety across parked/moving cars
    const tint = new THREE.Color(hexColor).multiplyScalar(0.62);
    m.traverse(o => {
      if (!o.isMesh || !o.material) return;
      const nm = o.material.clone();
      const mn = (nm.name || '').toLowerCase();
      if (mn.includes('body')) {
        nm.color.copy(tint);
        nm.roughness = 0.22;
        nm.metalness = 0.35;
      }
      o.material = nm;
    });
    // All 3DStreet vehicles face +Z; rotate 180 deg so every traffic & parked car faces local -Z!
    m.rotation.y = Math.PI;
    g.add(m);
  }

  // Add crisp emissive headlights & crimson taillights on moving traffic!
  if (isMoving) {
    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(tLightGeo, tHeadMat);
      hl.userData.sharedGeo = true;
      hl.position.set(sx, 0.64, -2.18);
      g.add(hl);
      const tl = new THREE.Mesh(tLightGeo, tTailMat);
      tl.userData.sharedGeo = true;
      tl.position.set(sx, 0.72, 2.18);
      g.add(tl);
    }
  }
  return g;
}
