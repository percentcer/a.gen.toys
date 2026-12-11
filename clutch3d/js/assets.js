// Clutch 3D — Open-Licensed GLB/glTF + Draco + Poly Haven CC0 PBR Texture Packs & Night HDRI Loader
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const DRACO_PATH = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

/* Procedural warm interior room/mullion/curtain window texture (replaces flat orange window slabs!) */
function createWindowInteriorTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  // Rich warm chandelier/lamp gradient inside rooms
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#ffd894');
  bg.addColorStop(0.35, '#e89c42');
  bg.addColorStop(0.75, '#8f4d1c');
  bg.addColorStop(1, '#3b1c0a');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);

  // Subtle warm ceiling light pools & curtain drapes on left/right edges
  for (let col = 0; col < 2; col++) {
    const x0 = col * 128;
    const lg = g.createRadialGradient(x0 + 64, 54, 6, x0 + 64, 68, 72);
    lg.addColorStop(0, 'rgba(255,244,210,0.85)');
    lg.addColorStop(0.5, 'rgba(255,180,85,0.22)');
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg;
    g.fillRect(x0, 0, 128, 256);

    // Subtle drape shadow on sides
    g.fillStyle = 'rgba(22,12,6,0.42)';
    g.fillRect(x0, 0, 18, 256);
    g.fillRect(x0 + 110, 0, 18, 256);
    // Crisp dark French window mullions
    g.fillStyle = 'rgba(15,12,10,0.82)';
    g.fillRect(x0 + 62, 0, 4, 256);
    g.fillRect(x0, 86, 128, 4);
    g.fillRect(x0, 174, 128, 4);
    g.fillRect(x0, 0, 128, 5);
    g.fillRect(x0, 250, 128, 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Generate a window-mask emissiveMap from a building's diffuse atlas (strictly glass texels!) */
function makeNightWindowMask(srcTex, isHouse = false) {
  const img = srcTex?.image;
  if (!img || !img.width || !img.height) return null;
  const w = Math.min(img.width, 512), h = Math.min(img.height, 512);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, h);
  const id = g.getImageData(0, 0, w, h);
  const d = id.data;

  let litPx = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const isBlueGlass = (b - r > (isHouse ? 18 : 10) && b > 65 && gr > 50 && b > gr - 8);
    const isDarkSlateGlass = !isHouse && (b >= r + 5 && r < 110 && gr < 120 && b > 62 && b < 170 && Math.abs(gr - b) < 22);
    if (isBlueGlass || isDarkSlateGlass) {
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
      litPx++;
    } else {
      d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 255;
    }
  }
  if (litPx < 12) return null;
  g.putImageData(id, 0, 0);
  const et = new THREE.CanvasTexture(c);
  et.flipY = srcTex.flipY;
  et.wrapS = srcTex.wrapS;
  et.wrapT = srcTex.wrapT;
  return et;
}

/* Inject world-space triplanar-style Poly Haven PBR masonry detail + realistic interior window depth
   directly onto 3DStreet atlas-colored buildings! Eliminates flat untextured plastic & flat orange windows! */
function attachWorldPBRShader(mat, pbrDetail, winTex, isHouse = false) {
  mat.customProgramCacheKey = () => `clutch_bldg_pbr_${isHouse ? 'h' : 'c'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailDiff = { value: pbrDetail.diff };
    shader.uniforms.uDetailRough = { value: pbrDetail.rough };
    shader.uniforms.uWinTex = { value: winTex };
    shader.uniforms.uDetailScale = { value: isHouse ? 0.24 : 0.16 };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorldPosPBR;\nvarying vec3 vWorldNormPBR;`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 wpPbr = modelMatrix * vec4(transformed, 1.0);
         vWorldPosPBR = wpPbr.xyz;
         vWorldNormPBR = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDetailDiff;
         uniform sampler2D uDetailRough;
         uniform sampler2D uWinTex;
         uniform float uDetailScale;
         varying vec3 vWorldPosPBR;
         varying vec3 vWorldNormPBR;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // Triplanar world-space UV for real scanned Poly Haven limestone/plaster texture!
         vec3 anP = abs(vWorldNormPBR);
         vec2 uvW = anP.x > anP.z ? vWorldPosPBR.zy : vWorldPosPBR.xy;
         if (anP.y > 0.72) uvW = vWorldPosPBR.xz;
         vec3 stoneD = texture2D(uDetailDiff, uvW * uDetailScale).rgb;
         // Multiply scanned masonry micro-texture into base architectural color
         diffuseColor.rgb *= mix(vec3(1.0), stoneD * 1.48, 0.72);
         // Smooth ground-contact Ambient Occlusion darkening at base of walls & columns
         float wallAO = mix(0.24, 1.0, smoothstep(0.0, 1.35, vWorldPosPBR.y));
         diffuseColor.rgb *= wallAO;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         vec3 anR = abs(vWorldNormPBR);
         vec2 uvR = anR.x > anR.z ? vWorldPosPBR.zy : vWorldPosPBR.xy;
         if (anR.y > 0.72) uvR = vWorldPosPBR.xz;
         float rDet = texture2D(uDetailRough, uvR * uDetailScale).g;
         roughnessFactor = clamp(mix(roughnessFactor, rDet, 0.75), 0.22, 0.96);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
           float winMask = texture2D(emissiveMap, vEmissiveMapUv).r;
           vec3 anE = abs(vWorldNormPBR);
           vec2 uvE = anE.x > anE.z ? vWorldPosPBR.zy : vWorldPosPBR.xy;
           // Per-room variation so some apartments are warmly lit, some dim, some dark!
           vec2 roomId = floor(uvE * vec2(0.32, 0.28));
           float roomHash = fract(sin(dot(roomId, vec2(127.1, 311.7))) * 43758.5453);
           float roomLit = smoothstep(0.22, 0.34, roomHash) * (0.45 + 0.55 * fract(roomHash * 13.7));
           // Ground-floor storefronts/arcades stay warmly illuminated
           float isGround = 1.0 - smoothstep(3.2, 4.6, vWorldPosPBR.y);
           float finalLit = max(roomLit, isGround * 0.85);
           vec3 winCol = texture2D(uWinTex, uvE * vec2(0.34, 0.30)).rgb;
           totalEmissiveRadiance *= winMask * winCol * finalLit * 1.15;
         #endif`
      );
  };
  mat.needsUpdate = true;
}

/* Normalize a loaded GLTF scene into a clean pivot with bottom flush on y = 0 and centered in X/Z */
function normalizeAsset(root, opts = {}) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const wrap = new THREE.Group();
  root.position.x -= center.x;
  root.position.y -= box.min.y;
  root.position.z -= center.z;
  wrap.add(root);

  let s = 1;
  if (opts.targetHeight && size.y > 1e-4) s = opts.targetHeight / size.y;
  else if (opts.targetLength && Math.max(size.x, size.z) > 1e-4) {
    s = opts.targetLength / Math.max(size.x, size.z);
  }
  if (opts.rotY) root.rotation.y += opts.rotY;
  wrap.scale.setScalar(s);
  wrap.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wrap);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);
  return { scene: wrap, size: finalSize };
}

/* Apply scanned Poly Haven PBR stone/plaster detail + interior window depth to building GLBs */
function enhanceBuilding(root, pbrDetail, winTex, isHouse = false) {
  const cache = new Map();
  root.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map(m => {
      if (cache.has(m)) return cache.get(m);
      const nm = m.clone();
      const mName = (nm.name || '').toLowerCase();
      if (mName.includes('glass') || mName.includes('window')) {
        nm.color = new THREE.Color(0x201812);
        nm.emissiveMap = winTex;
        nm.emissive = new THREE.Color(0xffbe68);
        nm.emissiveIntensity = 1.05;
        nm.roughness = 0.14;
        nm.metalness = 0.25;
        nm.transparent = false;
        nm.opacity = 1.0;
      } else {
        if (nm.color) nm.color.multiplyScalar(0.66);
        nm.roughness = Math.max(nm.roughness ?? 0.72, 0.72);
        nm.metalness = Math.min(nm.metalness ?? 0.04, 0.12);
        if (nm.map) {
          const mask = makeNightWindowMask(nm.map, isHouse);
          if (mask) {
            nm.emissiveMap = mask;
            nm.emissive = new THREE.Color(0xffbd64);
            nm.emissiveIntensity = 1.1;
          }
        }
        if (pbrDetail) attachWorldPBRShader(nm, pbrDetail, winTex, isHouse);
      }
      cache.set(m, nm);
      return nm;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
}

/* Deepen foliage & bark materials for realistic midnight look + vertical root-collar ground AO */
function enhanceFoliage(root) {
  root.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => {
      if (m.color) m.color.multiplyScalar(0.36);
      m.roughness = 0.78;
      m.metalness = 0.02;
      if (m.alphaMap || m.transparent) {
        m.alphaTest = 0.35;
        m.side = THREE.DoubleSide;
      }
      m.customProgramCacheKey = () => 'clutch_foliage_ao';
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vWorldYFol;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldYFol = (modelMatrix * vec4(transformed, 1.0)).y;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vWorldYFol;')
          .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.20, 1.0, smoothstep(0.0, 1.45, vWorldYFol));');
      };
      m.needsUpdate = true;
    });
  });
}

/* Enhance Poly Haven CC0 street_lamp_02 with crisp HDR warm lantern bulb */
function enhanceStreetLamp(root) {
  root.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const n = (o.material.name || '').toLowerCase();
    if (n.includes('bulb')) {
      o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.25, 1.15) });
    } else if (n.includes('glass')) {
      o.material = new THREE.MeshPhysicalMaterial({
        color: 0xffd89c, emissive: 0xffa638, emissiveIntensity: 1.5,
        roughness: 0.12, transparent: true, opacity: 0.78,
      });
    } else {
      o.material.roughness = 0.42;
      o.material.metalness = 0.72;
    }
  });
}

/* Prepare traffic vehicle GLBs with glossy midnight clearcoat paint */
function prepareTrafficVehicle(gltfScene, targetLength = 4.35) {
  gltfScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltfScene);
  const sz = new THREE.Vector3();
  box.getSize(sz);

  const rotY = sz.x > sz.z ? Math.PI / 2 : 0;
  const norm = normalizeAsset(gltfScene, { targetLength, rotY });

  norm.scene.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => {
      const n = (m.name || '').toLowerCase();
      if (n.includes('glass')) {
        m.color = new THREE.Color(0x05070b);
        m.roughness = 0.05;
        m.metalness = 0.25;
      } else if (n.includes('optic') || n.includes('light')) {
        m.emissive = new THREE.Color(0x55120c);
        m.emissiveIntensity = 0.55;
      } else {
        if (m.color) m.color.multiplyScalar(0.62);
        m.roughness = 0.22;
        m.metalness = 0.35;
      }
    });
  });

  return norm;
}

/* ============================================================================
   Load All Open-Licensed GLB Models + Poly Haven CC0 PBR Packs + Night HDRI
   ============================================================================ */
export async function loadAllAssets(onProgress) {
  const gltfLoader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_PATH);
  gltfLoader.setDRACOLoader(draco);
  const texLoader = new THREE.TextureLoader();
  const rgbeLoader = new RGBELoader();

  const GLB_MANIFEST = [
    ['ferrari', './assets/models/ferrari.glb'],
    ['sedan', './assets/models/sedan.glb'],
    ['suv', './assets/models/suv.glb'],
    ['hatchback', './assets/models/hatchback.glb'],
    ['bldg_arched_1', './assets/models/bldg_arched_1.glb'],
    ['bldg_arched_2', './assets/models/bldg_arched_2.glb'],
    ['bldg_arched_3', './assets/models/bldg_arched_3.glb'],
    ['bldg_mixed_5fl', './assets/models/bldg_mixed_5fl.glb'],
    ['bldg_mixed_4fl', './assets/models/bldg_mixed_4fl.glb'],
    ['bldg_civic', './assets/models/bldg_civic.glb'],
    ['house_1', './assets/models/house_1.glb'],
    ['house_2', './assets/models/house_2.glb'],
    ['tree_oak', './assets/models/tree_oak.glb'],
    ['tree_palm', './assets/models/tree_palm.glb'],
    ['street_lamp', './assets/models/street_lamp_02/street_lamp_02_1k.gltf'],
    ['bollard', './assets/models/bollard.glb'],
    ['urn', './assets/models/urn.glb'],
  ];

  const PBR_PACKS = ['asphalt', 'sidewalk', 'limestone', 'plaster', 'roof_slate', 'grass', 'copper'];
  const totalJobs = GLB_MANIFEST.length + PBR_PACKS.length * 3 + 1;
  let loaded = 0;
  const tick = (label) => { loaded++; onProgress?.(loaded / totalJobs, label); };

  const loadTex = (url, isColor) => texLoader.loadAsync(url).then(t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }).catch(() => null);

  const raw = {};
  const pbr = {};
  let nightHDR = null;

  const jobs = [];
  // 1. Load PBR texture packs
  for (const name of PBR_PACKS) {
    pbr[name] = {};
    for (const [slot, file, isCol] of [['diff', 'diff.jpg', true], ['nor', 'nor.jpg', false], ['rough', 'rough.jpg', false]]) {
      jobs.push(loadTex(`./assets/textures/${name}/${file}`, isCol).then(t => {
        pbr[name][slot] = t;
        tick(`PBR ${name}`);
      }));
    }
  }
  // 2. Load real European Cobblestone Street Night HDRI!
  jobs.push(
    rgbeLoader.loadAsync('./assets/textures/cobblestone_street_night_1k.hdr').then(hdr => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      nightHDR = hdr;
      tick('NIGHT HDRI');
    }).catch(() => { tick('NIGHT HDRI'); })
  );
  // 3. Load GLB/glTF 3D models
  for (const [key, url] of GLB_MANIFEST) {
    jobs.push(
      gltfLoader.loadAsync(url).then(gltf => {
        raw[key] = gltf;
        tick(key);
      }).catch(err => {
        console.warn('Asset load fallback for', key, err);
        tick(key);
      })
    );
  }

  await Promise.all(jobs);

  const winTex = createWindowInteriorTexture();
  const assets = { raw, pbr, nightHDR, winTex, buildings: [], houses: [], trees: [], traffic: [] };

  // Prepare buildings with real world-space scanned Poly Haven Limestone & Plaster PBR!
  for (const k of ['bldg_arched_1', 'bldg_arched_2', 'bldg_arched_3', 'bldg_mixed_5fl', 'bldg_mixed_4fl']) {
    if (!raw[k]) continue;
    const detail = k.includes('arched') ? pbr.limestone : pbr.plaster;
    enhanceBuilding(raw[k].scene, detail, winTex, false);
    assets.buildings.push(normalizeAsset(raw[k].scene, {}));
  }
  if (raw.bldg_civic) {
    enhanceBuilding(raw.bldg_civic.scene, pbr.limestone, winTex, false);
    assets.civic = normalizeAsset(raw.bldg_civic.scene, { targetHeight: 19 });
  }
  for (const k of ['house_1', 'house_2']) {
    if (!raw[k]) continue;
    enhanceBuilding(raw[k].scene, pbr.plaster, winTex, true);
    assets.houses.push(normalizeAsset(raw[k].scene, {}));
  }

  // Prepare trees
  if (raw.tree_oak) {
    enhanceFoliage(raw.tree_oak.scene);
    assets.treeOak = normalizeAsset(raw.tree_oak.scene, { targetHeight: 7.6 });
    assets.trees.push(assets.treeOak);
  }
  if (raw.tree_palm) {
    enhanceFoliage(raw.tree_palm.scene);
    assets.treePalm = normalizeAsset(raw.tree_palm.scene, { targetHeight: 8.8 });
    assets.trees.push(assets.treePalm);
  }

  // Prepare Poly Haven CC0 street lamp
  if (raw.street_lamp) {
    enhanceStreetLamp(raw.street_lamp.scene);
    assets.streetLamp = normalizeAsset(raw.street_lamp.scene, { targetHeight: 1.55 });
  }

  // Prepare royal bollard & classical garden urn
  if (raw.bollard) {
    raw.bollard.scene.traverse(o => {
      if (o.isMesh && o.material) {
        o.material.color?.setHex(0x1f2228);
        o.material.roughness = 0.32;
        o.material.metalness = 0.80;
      }
    });
    assets.bollard = normalizeAsset(raw.bollard.scene, { targetHeight: 0.95 });
  }
  if (raw.urn) {
    raw.urn.scene.traverse(o => {
      if (o.isMesh && o.material) {
        if (o.material.color) o.material.color.multiplyScalar(0.62);
        o.material.roughness = 0.65;
      }
    });
    assets.urn = normalizeAsset(raw.urn.scene, { targetHeight: 1.55 });
  }

  // Prepare traffic cars
  if (raw.sedan) assets.traffic.push({ key: 'sedan', ...prepareTrafficVehicle(raw.sedan.scene, 4.42) });
  if (raw.suv) assets.traffic.push({ key: 'suv', ...prepareTrafficVehicle(raw.suv.scene, 4.65) });
  if (raw.hatchback) assets.traffic.push({ key: 'hatchback', ...prepareTrafficVehicle(raw.hatchback.scene, 4.10) });

  assets.clone = (obj) => cloneSkeleton(obj);

  return assets;
}
