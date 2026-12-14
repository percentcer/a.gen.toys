import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// =============================================================================
// Prop & Scene Asset Catalog (matching assets/models/*.glb)
// =============================================================================
const PROPS = [
  {
    id: 'cargo_crate',
    name: 'Wooden Cargo Crate',
    short: 'Crate · Anchor Stencil',
    icon: '📦',
    file: './assets/models/cargo_crate.glb',
    desc: 'Chunky beveled oak frame rails, recessed horizontal plank panels with distressed harbor anchor stencil, diagonal cross-brace, and 8 riveted wrought-iron corner brackets.',
    dioramaPos: [-1.35, 0.0, -0.45],
    dioramaRot: [0, 0.34, 0],
    camOffset: [1.65, 1.15, 1.75],
    targetY: 0.45,
    pedestalScale: 1.0,
  },
  {
    id: 'oak_barrel',
    name: 'Iron-Banded Oak Barrel',
    short: 'Barrel · Riveted Hoops',
    icon: '🛢️',
    file: './assets/models/oak_barrel.glb',
    desc: 'Stout bulged oak cargo barrel with seam-aligned hand-painted vertical staves, recessed anchor-branded lid, four conically tapered riveted cast-iron hoops, and side bung.',
    dioramaPos: [-0.36, 0.0, -0.82],
    dioramaRot: [0, -0.48, 0],
    camOffset: [1.45, 1.05, 1.55],
    targetY: 0.48,
    pedestalScale: 1.0,
  },
  {
    id: 'mooring_bollard',
    name: 'Cast-Iron Mooring Bollard',
    short: 'Bollard · Braided Rope',
    icon: '⚓',
    file: './assets/models/mooring_bollard.glb',
    desc: 'Heavy mushroom-capped cast-iron harbor bollard bolted to four weathered timber dock planks, wrapped in chunky coils of golden braided hemp mooring rope.',
    dioramaPos: [1.35, 0.0, 0.72],
    dioramaRot: [0, -0.68, 0],
    camOffset: [1.55, 1.02, 1.65],
    targetY: 0.34,
    pedestalScale: 1.0,
  },
  {
    id: 'oil_lantern',
    name: 'Brass & Iron Oil Lantern',
    short: 'Lantern · Glowing Globe',
    icon: '🏮',
    file: './assets/models/oil_lantern.glb',
    desc: 'Tarnished maritime brass reservoir and vented chimney cap, protective wrought-iron cage with wavy bail handle, painterly rippled amber emissive glass globe, and glowing inner flame.',
    dioramaPos: [-1.29, 0.90, -0.40], // Perched right on top of the cargo crate
    dioramaRot: [0, 0.42, 0],
    camOffset: [0.82, 0.56, 0.92],
    targetY: 0.25,
    pedestalScale: 0.65,
  },
  {
    id: 'sack_barrow',
    name: 'Wooden Dock Sack Barrow',
    short: 'Hand Truck · Iron Wheels',
    icon: '🛒',
    file: './assets/models/sack_barrow.glb',
    desc: '1850s dockworker two-wheeled cargo dolly with curved oak handles, four arched wooden cross-slats, forged iron shovel toe-plate, and iron-rimmed spoked wooden wheels.',
    dioramaPos: [0.22, 0.0, 0.55],
    dioramaRot: [0, -0.35, 0],
    camOffset: [1.85, 1.15, 1.85],
    targetY: 0.56,
    pedestalScale: 1.0,
  },
  {
    id: 'pulley_hook',
    name: 'Timber Pulley & Cargo Hook',
    short: 'Rigging Block · Iron Hook',
    icon: '🪝',
    file: './assets/models/pulley_hook.glb',
    desc: 'Double-cheeked oval oak ship rigging block strapped in hammered wrought iron, grooved wooden sheave on a tarnished brass axle, braided hemp hoist rope, and forged iron cargo hook.',
    dioramaPos: [1.19, 0.84, -0.68], // Suspended cleanly from the jib crane eye
    dioramaRot: [0, 0.35, 0],
    camOffset: [1.25, 0.85, 1.35],
    targetY: 0.44,
    pedestalScale: 0.9,
  },
  {
    id: 'grain_sacks',
    name: 'Stacked Burlap Grain Sacks',
    short: 'Cargo · Woven Burlap',
    icon: '🌾',
    file: './assets/models/grain_sacks.glb',
    desc: 'Cluster of three plump hand-tied 1850s woven burlap flour and grain sacks cinched with braided hemp twine and slumped naturally onto the timber wharf.',
    dioramaPos: [-1.62, 0.0, 0.72],
    dioramaRot: [0, 0.52, 0],
    camOffset: [1.45, 0.98, 1.55],
    targetY: 0.38,
    pedestalScale: 1.0,
  },
  {
    id: 'jib_crane',
    name: 'Dockside Timber Jib Crane',
    short: 'Crane · Hand Winch',
    icon: '🏗️',
    file: './assets/models/jib_crane.glb',
    desc: 'Heavy tarred creosote-oak harbor crane with bolted cast-iron base collar, diagonal knee brace, riveted iron boom straps, coiled hemp rope winch drum, and brass-pinned hand crank.',
    dioramaPos: [2.02, 0.0, -0.68],
    dioramaRot: [0, 0, 0],
    camOffset: [2.85, 2.05, 3.10],
    targetY: 1.08,
    pedestalScale: 1.5,
  },
  {
    id: 'harbor_warehouse',
    name: '1850s Harbor Warehouse',
    short: 'Building · Brick & Slate',
    icon: '🏛️',
    file: './assets/models/harbor_warehouse.glb',
    desc: 'Victorian brick-and-timber dockside cargo warehouse with granite seawall plinth, overhanging blue-slate shingle roof, upper loft hoist beam, brick chimney, and warm glowing mullioned windows.',
    dioramaPos: [-3.4, 0.28, -5.6],
    dioramaRot: [0, 0.14, 0],
    camOffset: [7.4, 4.8, 8.2],
    targetY: 2.75,
    pedestalScale: 4.65,
  },
  {
    id: 'sailing_vessel',
    name: '1850s Merchant Sailing Ship',
    short: 'Vessel · Billowing Sails',
    icon: '⛵',
    file: './assets/models/sailing_vessel.glb',
    desc: 'Sculpted Prussian-navy planked 1850s coastal merchant brigantine with timber deckhouse, glowing stern cabin windows, bowsprit, crow\'s nest, braided hemp shrouds, and billowing cream canvas sails.',
    dioramaPos: [6.8, -1.16, 0.25],
    dioramaRot: [0, -0.32, 0],
    camOffset: [10.8, 6.2, 11.4],
    targetY: 3.1,
    pedestalScale: 5.6,
  },
];

const TEXTURE_GALLERY = [
  { name: 'Weathered Oak Timber', sub: 'Planks · Crate · Hand Truck', file: './assets/textures/weathered_timber_albedo.jpg' },
  { name: 'Crate Stencil Panel', sub: 'Distressed Harbor Anchor Mark', file: './assets/textures/crate_panel_albedo.jpg' },
  { name: 'Branded Barrel Lid', sub: 'Circular Oak Barrel Head', file: './assets/textures/anchor_wood_albedo.jpg' },
  { name: 'Oak Barrel Staves', sub: 'Seam-Aligned Cylindrical Wrap', file: './assets/textures/barrel_staves_albedo.jpg' },
  { name: 'Hammered Wrought Iron', sub: 'Bollard · Hoops · Brackets · Hook', file: './assets/textures/wrought_iron_albedo.jpg' },
  { name: 'Braided Hemp Rope', sub: 'Mooring Coils · Rigging · Twine', file: './assets/textures/hemp_rope_albedo.jpg' },
  { name: 'Aged Maritime Brass', sub: 'Lantern Cap · Reservoir · Winch', file: './assets/textures/aged_brass_albedo.jpg' },
  { name: 'Rippled Lantern Glass', sub: 'Painterly Emissive Amber Globe', file: './assets/textures/lantern_glass_albedo.jpg' },
  { name: 'Salt-Bleached Pier Planks', sub: 'Wharf Deck · Ship Deck', file: './assets/textures/pier_planks_albedo.jpg' },
  { name: 'Tarred Crane Timber', sub: 'Jib Crane · Pilings · Framing', file: './assets/textures/crane_timber_albedo.jpg' },
  { name: 'Woven Burlap Sackcloth', sub: 'Stitched Grain Sacks', file: './assets/textures/burlap_sack_albedo.jpg' },
  { name: 'Granite Harbor Seawall', sub: 'Wharf Quay · Cobblestones', file: './assets/textures/harbor_stone_albedo.jpg' },
  { name: 'Victorian Harbor Brick', sub: 'Waterfront Warehouses', file: './assets/textures/victorian_brick_albedo.jpg' },
  { name: 'Weathered Slate Roof', sub: 'Scalloped Mossy Shingles', file: './assets/textures/slate_roof_albedo.jpg' },
  { name: 'Painted Ship Hull', sub: 'Prussian-Navy Chipped Planks', file: './assets/textures/ship_hull_albedo.jpg' },
  { name: 'Canvas Sailcloth', sub: 'Stitched Sun-Bleached Sails', file: './assets/textures/sail_cloth_albedo.jpg' },
  { name: 'Painterly Harbor Water', sub: 'Swirling Oil-Brush Ocean Waves', file: './assets/textures/harbor_water_albedo.jpg' },
  { name: 'Harbor Sky & Coastline', sub: 'Far-Field 360° Panorama', file: './assets/textures/harbor_sky_panorama.jpg' },
];

// =============================================================================
// Renderer, Scene & Camera
// =============================================================================
const canvas = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.10;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.08, 260);
camera.position.set(-4.8, 3.65, 8.6);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.minDistance = 0.45;
controls.maxDistance = 38.0;
controls.maxPolarAngle = Math.PI * 0.492;
controls.target.set(0.75, 1.25, -1.15);
controls.update();

// =============================================================================
// Texture Loader Helper
// =============================================================================
const texLoader = new THREE.TextureLoader();
function loadPbrMat(name, repeatX = 1, repeatY = 1, tint = 0xffffff, normalScale = 0.85) {
  const map = texLoader.load(`./assets/textures/${name}_albedo.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);

  const normalMap = texLoader.load(`./assets/textures/${name}_normal.png`);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repeatX, repeatY);

  const mrMap = texLoader.load(`./assets/textures/${name}_mr.png`);
  mrMap.wrapS = mrMap.wrapT = THREE.RepeatWrapping;
  mrMap.repeat.set(repeatX, repeatY);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: mrMap,
    metalnessMap: mrMap,
    roughness: 1.0,
    metalness: 1.0,
    color: tint,
  });
}

// =============================================================================
// Far-Field 2D Painterly Sky & Coastline Horizon Dome (Seamless 360° Sphere)
// =============================================================================
// Build a seamless equirectangular sky+coastline sphere texture from harbor_sky_panorama.jpg
// so there is ZERO zenith cap seam and the painted horizon sits flush at eye/water level!
const skyGroup = new THREE.Group();
const skySphereMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  side: THREE.BackSide,
  fog: false,
  depthWrite: false,
});
const skySphere = new THREE.Mesh(new THREE.SphereGeometry(108, 64, 36), skySphereMat);
skySphere.rotation.y = Math.PI * 0.68; // Frame sunset glow, lighthouse & distant town behind the harbor bay
skyGroup.add(skySphere);
scene.add(skyGroup);

const skyImg = new Image();
skyImg.src = './assets/textures/harbor_sky_panorama.jpg';
skyImg.onload = () => {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext('2d');

  // Fill seamless zenith gradient & lower deep-sea nadir base
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 1024);
  baseGrad.addColorStop(0.0, '#2e5266');
  baseGrad.addColorStop(0.16, '#396176');
  baseGrad.addColorStop(0.54, '#c48d68');
  baseGrad.addColorStop(0.68, '#285263');
  baseGrad.addColorStop(1.0, '#183c4c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 2048, 1024);

  // Draw the painted panorama spanning v = 0.14..0.72 so its internal horizon (~64% down)
  // lands right at the sphere's equator (v = 0.51, aligned seamlessly with the 3D ocean!)
  const topY = 128;
  const drawH = 600;
  ctx.drawImage(skyImg, 0, 0, skyImg.width, skyImg.height, 0, topY, 2048, drawH);

  // Softly feather top edge of panorama into the zenith slate-teal sky (zero cap seam!)
  const topFeather = ctx.createLinearGradient(0, topY - 10, 0, topY + 125);
  topFeather.addColorStop(0.0, 'rgba(54, 92, 114, 1.0)');
  topFeather.addColorStop(0.45, 'rgba(57, 97, 118, 0.55)');
  topFeather.addColorStop(1.0, 'rgba(57, 97, 118, 0.0)');
  ctx.fillStyle = topFeather;
  ctx.fillRect(0, topY - 10, 2048, 135);

  // Softly feather bottom edge into deep maritime ocean teal
  const botY = topY + drawH;
  const botFeather = ctx.createLinearGradient(0, botY - 90, 0, botY + 10);
  botFeather.addColorStop(0.0, 'rgba(28, 68, 84, 0.0)');
  botFeather.addColorStop(0.6, 'rgba(26, 63, 78, 0.65)');
  botFeather.addColorStop(1.0, 'rgba(24, 60, 76, 1.0)');
  ctx.fillStyle = botFeather;
  ctx.fillRect(0, botY - 90, 2048, 100);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  skySphereMat.map = tex;
  skySphereMat.needsUpdate = true;
};

// =============================================================================
// Environment Reflections & Lighting Presets
// =============================================================================
const pmrem = new THREE.PMREMGenerator(renderer);

function makeSkyEnv(topHex, midHex, botHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.52, midHex);
  grad.addColorStop(1.0, botHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const rt = pmrem.fromEquirectangular(tex);
  tex.dispose();
  return rt;
}

const hemiLight = new THREE.HemisphereLight(0xffe1b5, 0x26394d, 0.95);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xffcf92, 2.45);
keyLight.position.set(8.0, 9.5, 6.5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 36;
keyLight.shadow.camera.left = -12;
keyLight.shadow.camera.right = 12;
keyLight.shadow.camera.top = 12;
keyLight.shadow.camera.bottom = -12;
keyLight.shadow.bias = -0.0005;
keyLight.shadow.normalBias = 0.02;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7cb8e8, 0.95);
rimLight.position.set(-9.5, 5.2, -8.0);
scene.add(rimLight);

// Warm flickering point light attached to the hero oil lantern
const lanternLight = new THREE.PointLight(0xff9b32, 2.4, 7.0, 1.4);
scene.add(lanternLight);

// Soft warm harbor window bounce light on the stone quay
const quayGlowLight = new THREE.PointLight(0xffa448, 1.2, 11.0, 1.5);
quayGlowLight.position.set(-1.5, 2.2, -3.2);
scene.add(quayGlowLight);

let currentEnvRT = null;
const LIGHT_PRESETS = {
  sunset: {
    bg: 0x2a3b4c,
    fog: [0x6e858c, 34, 108],
    sky: ['#3b6379', '#e29e65', '#1d3240'],
    skyTint: 0xffffff,
    waterDeep: 0x062533,
    waterShallow: 0x125e66,
    waterReflect: 0xc98b58,
    waterSun: 0xffcf82,
    waterFoam: 0xe6dac4,
    waterSunDir: [0.42, 0.28, -0.86],
    waterLanternGlow: 0.72,
    waterSpecMult: 0.62,
    hemi: [0xffe0b2, 0x2a3e50, 0.95],
    key: [0xffcc88, 2.45, [9.0, 9.2, 7.0]],
    rim: [0x74b2e0, 1.0, [-9.0, 5.0, -7.5]],
    exposure: 1.10,
    lanternMult: 1.0,
    quayGlow: 1.1,
  },
  overcast: {
    bg: 0x5c6b78,
    fog: [0x8c9aa6, 26, 98],
    sky: ['#6b7e91', '#b4bec4', '#394752'],
    skyTint: 0x9fb0be,
    waterDeep: 0x0d2733,
    waterShallow: 0x215059,
    waterReflect: 0x7e909c,
    waterSun: 0xb8ccd6,
    waterFoam: 0xc4d0d4,
    waterSunDir: [0.35, 0.65, -0.66],
    waterLanternGlow: 0.35,
    waterSpecMult: 0.32,
    hemi: [0xdbe7f2, 0x3b444c, 1.28],
    key: [0xf2f6fa, 1.9, [6.2, 11.0, 6.5]],
    rim: [0x9db8cc, 0.88, [-8.0, 6.0, -6.5]],
    exposure: 1.05,
    lanternMult: 0.7,
    quayGlow: 0.65,
  },
  night: {
    bg: 0x0d1520,
    fog: [0x122233, 24, 98],
    sky: ['#0b1322', '#1b2f47', '#080e16'],
    skyTint: 0x2c4260,
    waterDeep: 0x030c14,
    waterShallow: 0x08202e,
    waterReflect: 0x162b42,
    waterSun: 0x4b77a6,
    waterFoam: 0x3b586b,
    waterSunDir: [-0.45, 0.45, -0.77],
    waterLanternGlow: 2.1,
    waterSpecMult: 0.35,
    hemi: [0x5178a8, 0x151e29, 0.56],
    key: [0x88b4e6, 0.85, [-7.5, 9.5, -6.5]],
    rim: [0xffa952, 0.60, [5.0, 3.5, 5.5]],
    exposure: 1.16,
    lanternMult: 2.5,
    quayGlow: 2.8,
  },
};

let activePresetKey = 'sunset';

function applyLightPreset(key) {
  activePresetKey = key;
  const p = LIGHT_PRESETS[key];
  scene.background = new THREE.Color(p.bg);
  scene.fog = new THREE.Fog(...p.fog);
  if (currentEnvRT) currentEnvRT.dispose();
  currentEnvRT = makeSkyEnv(...p.sky);
  scene.environment = currentEnvRT.texture;
  skySphereMat.color.setHex(p.skyTint);
  waterUniforms.uDeepColor.value.setHex(p.waterDeep);
  waterUniforms.uShallowColor.value.setHex(p.waterShallow);
  waterUniforms.uSkyReflectColor.value.setHex(p.waterReflect);
  waterUniforms.uSunColor.value.setHex(p.waterSun);
  waterUniforms.uFoamColor.value.setHex(p.waterFoam);
  waterUniforms.uSunDir.value.set(...p.waterSunDir).normalize();
  waterUniforms.uLanternGlow.value = p.waterLanternGlow;
  waterUniforms.uSpecMult.value = p.waterSpecMult;
  hemiLight.color.setHex(p.hemi[0]);
  hemiLight.groundColor.setHex(p.hemi[1]);
  hemiLight.intensity = p.hemi[2];
  keyLight.color.setHex(p.key[0]);
  keyLight.intensity = p.key[1];
  keyLight.position.set(...p.key[2]);
  rimLight.color.setHex(p.rim[0]);
  rimLight.intensity = p.rim[1];
  rimLight.position.set(...p.rim[2]);
  quayGlowLight.intensity = p.quayGlow;
  renderer.toneMappingExposure = p.exposure;
}

// =============================================================================
// High-Fidelity Timber Dock Pier + Granite Stone Quay + Animated Ocean
// =============================================================================
const pierPlankMat = loadPbrMat('pier_planks', 2.4, 0.35, 0xf3eee6, 0.95);
const craneTimberMat = loadPbrMat('crane_timber', 1.0, 2.0, 0xf2ece4, 0.95);
const craneBeamHorizMat = loadPbrMat('crane_timber', 2.5, 0.5, 0xf2ece4, 0.90);
const stoneQuayTopMat = loadPbrMat('harbor_stone', 6.0, 2.6, 0xf5f2eb, 0.95);
const stoneQuayWallMat = loadPbrMat('harbor_stone', 6.5, 1.0, 0xe8e4dc, 1.0);
const ironRingMat = loadPbrMat('wrought_iron', 2.0, 1.0, 0xffffff, 0.85);
const pedestalPlankMat = loadPbrMat('pier_planks', 1.6, 1.6, 0xf2ece4, 0.9);

const stageGroup = new THREE.Group();
scene.add(stageGroup);

// 1. Salt-Bleached Timber Dock Pier Planks (individual chamfered feel + subtle height variation)
for (let i = -5; i <= 5; i++) {
  const w = 0.48;
  const plank = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, w - 0.028), pierPlankMat);
  plank.position.set(0.15, -0.08 + ((i % 3) * 0.004), i * w);
  plank.receiveShadow = true;
  plank.castShadow = true;
  stageGroup.add(plank);
}

// Heavy creosote-timber edge curb rails & stringer beams beneath pier
for (const x of [-2.45, 0.15, 2.75]) {
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 5.5), craneBeamHorizMat);
  beam.position.set(x, -0.28, 0);
  beam.receiveShadow = true;
  stageGroup.add(beam);
}
// Front edge timber fender curb & iron mooring rings along wharf lip
const frontCurb = new THREE.Mesh(new THREE.BoxGeometry(5.65, 0.12, 0.18), craneBeamHorizMat);
frontCurb.position.set(0.15, 0.04, 2.58);
frontCurb.castShadow = true;
frontCurb.receiveShadow = true;
stageGroup.add(frontCurb);

// Heavy mossy tarred vertical timber dock pilings rising slightly as corner bollards!
for (const x of [-2.52, 0.15, 2.82]) {
  for (const z of [-2.45, 0.0, 2.50]) {
    const isCorner = (x !== 0.15 && z === 2.50);
    const h = isCorner ? 3.25 : 2.65;
    const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.20, h, 14), craneTimberMat);
    piling.position.set(x, isCorner ? -1.15 : -1.35, z);
    piling.castShadow = true;
    piling.receiveShadow = true;
    stageGroup.add(piling);
    if (isCorner) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.09, 14), ironRingMat);
      band.position.set(x, 0.36, z);
      stageGroup.add(band);
    }
  }
}

// 2. Chunky 1850s Granite Harbor Seawall Quay behind the wooden pier (Z = -2.6 to -10.4)
const quayDeck = new THREE.Mesh(new THREE.BoxGeometry(26.0, 2.2, 8.2), [
  stoneQuayWallMat,
  stoneQuayWallMat,
  stoneQuayTopMat,
  stoneQuayWallMat,
  stoneQuayWallMat,
  stoneQuayWallMat,
]);
quayDeck.position.set(-0.5, -0.82, -6.75);
quayDeck.receiveShadow = true;
quayDeck.castShadow = true;
stageGroup.add(quayDeck);

// Beveled stone coping curb blocks along front edge of the stone quay
for (let i = -6; i <= 6; i++) {
  const coping = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.18, 0.42), stoneQuayWallMat);
  coping.position.set(i * 1.98 - 0.5, 0.34, -2.72);
  coping.receiveShadow = true;
  coping.castShadow = true;
  stageGroup.add(coping);
}

// Timber ramp/bridge planks seamlessly linking the granite quay to our wooden wharf pier
const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.95), pierPlankMat);
ramp.position.set(-0.2, 0.12, -2.58);
ramp.rotation.x = 0.28;
ramp.receiveShadow = true;
ramp.castShadow = true;
stageGroup.add(ramp);

// 3. Stylized Sea of Thieves Painterly GLSL Harbor Ocean (Dual-Scrolling Brushstrokes + Contact Foam!)
const waterAlbedoTex = texLoader.load('./assets/textures/harbor_water_albedo.jpg');
waterAlbedoTex.colorSpace = THREE.SRGBColorSpace;
waterAlbedoTex.wrapS = waterAlbedoTex.wrapT = THREE.RepeatWrapping;

const waterNormTex = texLoader.load('./assets/textures/harbor_water_normal.png');
waterNormTex.wrapS = waterNormTex.wrapT = THREE.RepeatWrapping;

const waterUniforms = {
  uTime: { value: 0.0 },
  uWaterMap: { value: waterAlbedoTex },
  uWaterNorm: { value: waterNormTex },
  uDeepColor: { value: new THREE.Color(0x062533) },
  uShallowColor: { value: new THREE.Color(0x125e66) },
  uSkyReflectColor: { value: new THREE.Color(0xc98b58) },
  uSunColor: { value: new THREE.Color(0xffcf82) },
  uFoamColor: { value: new THREE.Color(0xe6dac4) },
  uSunDir: { value: new THREE.Vector3(0.42, 0.28, -0.86).normalize() },
  uLanternGlow: { value: 0.72 },
  uSpecMult: { value: 0.62 },
};

const waterMat = new THREE.ShaderMaterial({
  uniforms: waterUniforms,
  transparent: true,
  depthWrite: true,
  vertexShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vWorldPos;
    varying vec3 vWaveNorm;
    varying float vWaveHeight;

    // 6 non-orthogonal, irrational-wavelength harbor swells (eliminates regular sine checkerboard!)
    float waveSum(vec2 p, float t, out vec2 grad) {
      float h = 0.0;
      grad = vec2(0.0);

      // Broad long harbor swell (lambda ~29m)
      vec2 k1 = vec2(0.19, 0.10);
      float a1 = dot(p, k1) + t * 0.78;
      h += sin(a1) * 0.068;
      grad += cos(a1) * 0.068 * k1;

      // Cross-swell at irrational angle (lambda ~19.4m)
      vec2 k2 = vec2(-0.14, 0.29);
      float a2 = dot(p, k2) + t * 0.94 + 1.3;
      h += sin(a2) * 0.052;
      grad += cos(a2) * 0.052 * k2;

      // Oblique swell (lambda ~13.7m)
      vec2 k3 = vec2(0.41, -0.21);
      float a3 = dot(p, k3) + t * 1.18 + 2.7;
      h += sin(a3) * 0.036;
      grad += cos(a3) * 0.036 * k3;

      // Mid chop (lambda ~8.9m)
      vec2 k4 = vec2(-0.56, -0.43);
      float a4 = dot(p, k4) + t * 1.47 + 0.5;
      h += sin(a4) * 0.022;
      grad += cos(a4) * 0.022 * k4;

      // Short wind ripple (lambda ~5.4m)
      vec2 k5 = vec2(0.82, 0.82);
      float a5 = dot(p, k5) + t * 1.85 + 4.1;
      h += sin(a5) * 0.012;
      grad += cos(a5) * 0.012 * k5;

      // Fine cross-chop (lambda ~3.7m)
      vec2 k6 = vec2(-1.35, 1.02);
      float a6 = dot(p, k6) + t * 2.15 + 1.9;
      h += sin(a6) * 0.007;
      grad += cos(a6) * 0.007 * k6;

      return h;
    }

    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      float dist = length(wp.xz);
      float damp = 1.0 - smoothstep(42.0, 96.0, dist);
      vec2 grad;
      float h = waveSum(wp.xz, uTime, grad) * damp;
      wp.y += h;

      vWorldPos = wp.xyz;
      vWaveHeight = h;
      vWaveNorm = normalize(vec3(-grad.x * damp, 1.0, -grad.y * damp));
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform sampler2D uWaterMap;
    uniform sampler2D uWaterNorm;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform vec3 uSkyReflectColor;
    uniform vec3 uSunColor;
    uniform vec3 uFoamColor;
    uniform vec3 uSunDir;
    uniform float uLanternGlow;
    uniform float uSpecMult;

    varying vec3 vWorldPos;
    varying vec3 vWaveNorm;
    varying float vWaveHeight;

    // Hash & smooth 2D value noise for organic non-periodic currents, domain warp & cloud shadows
    vec2 hash22(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = hash22(i + vec2(0.0, 0.0)).x;
      float b = hash22(i + vec2(1.0, 0.0)).x;
      float c = hash22(i + vec2(0.0, 1.0)).x;
      float d = hash22(i + vec2(1.0, 1.0)).x;
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float amp = 0.5;
      mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        v += amp * vnoise(p);
        p = rot * p * 2.03 + vec2(17.1, 31.7);
        amp *= 0.5;
      }
      return v;
    }

    // Stochastic Voronoi-cell no-tile texture sampler (Inigo Quilez method):
    // Each cell samples the water texture with a unique random offset & rotation,
    // completely hiding tiling repetition even from high/wide bird's-eye views!
    void sampleNoTileWater(vec2 uv, out vec3 colOut, out vec2 normOut) {
      vec2 iuv = floor(uv);
      vec2 fuv = fract(uv);

      vec3 sumCol = vec3(0.0);
      vec2 sumNorm = vec2(0.0);
      float sumW = 0.0;

      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 cell = iuv + vec2(float(i), float(j));
          vec2 rnd = hash22(cell);
          // Jittered Voronoi seed center inside cell
          vec2 seed = vec2(float(i), float(j)) + 0.15 + 0.70 * rnd;
          vec2 diff = seed - fuv;
          float d2 = dot(diff, diff);
          float w = exp(-4.8 * d2);

          // Unique random rotation + UV shift per cell
          float ang = rnd.x * 6.2831853;
          float ca = cos(ang), sa = sin(ang);
          vec2 localUV = mat2(ca, -sa, sa, ca) * (uv - cell - 0.5) + rnd * 2.7;

          vec3 c = texture2D(uWaterMap, localUV).rgb;
          vec2 nXY = texture2D(uWaterNorm, localUV).xy * 2.0 - 1.0;
          // Rotate tangent normal back into world XZ frame to match cell rotation!
          vec2 rotN = mat2(ca, sa, -sa, ca) * nXY;

          sumCol += c * w;
          sumNorm += rotN * w;
          sumW += w;
        }
      }
      colOut = sumCol / max(sumW, 0.0001);
      normOut = sumNorm / max(sumW, 0.0001);
    }

    // Tapered boat-hull waterline distance (pointed bow along +localY, fuller transom stern along -localY)
    float sdShipHull(vec2 p, vec2 center, float rotY, vec2 radii) {
      vec2 d = p - center;
      float c = cos(rotY), s = sin(rotY);
      vec2 r = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
      float u = clamp(r.y / radii.y, -1.0, 1.0);
      float beamFactor = (u >= 0.0) ? pow(max(0.05, 1.0 - pow(u, 1.7)), 0.75) : (1.0 - 0.35 * u * u);
      float halfW = radii.x * beamFactor;
      float dx = abs(r.x) - halfW;
      float dy = abs(r.y) - radii.y;
      return length(max(vec2(dx, dy), 0.0)) + min(max(dx, dy), 0.0);
    }

    void main() {
      vec2 xz = vWorldPos.xz;
      float dist = length(xz);

      // 1. Organic domain warp + non-periodic stochastic Voronoi-blended painterly water
      vec2 warp = vec2(
        fbm(xz * 0.055 + vec2(uTime * 0.020, -uTime * 0.014)) - 0.5,
        fbm(xz * 0.055 + vec2(-uTime * 0.016, uTime * 0.022) + vec2(9.2, 4.7)) - 0.5
      ) * 1.45;

      // Near detail layer + broad far-field layer (crossfaded by distance so wide views stay lush & organic!)
      vec2 uvNear = (xz + warp) * 0.092 + vec2(uTime * 0.016, uTime * 0.011);
      vec2 uvBroad = (xz + warp * 1.8) * 0.036 + vec2(-uTime * 0.009, uTime * 0.012);

      vec3 paintNear, paintBroad;
      vec2 normNear, normBroad;
      sampleNoTileWater(uvNear, paintNear, normNear);
      sampleNoTileWater(uvBroad, paintBroad, normBroad);

      float farBlend = smoothstep(14.0, 56.0, dist);
      vec3 paintMix = mix(paintNear, paintBroad, 0.30 + 0.45 * farBlend);
      vec2 rippleXY = mix(normNear, normBroad, 0.35 + 0.40 * farBlend) * 0.62;

      vec3 paintLin = pow(max(paintMix, vec3(0.001)), vec3(2.2));
      float paintLum = dot(paintMix, vec3(0.299, 0.587, 0.114));

      vec3 N = normalize(vWaveNorm + vec3(rippleXY.x, 0.0, rippleXY.y) * (0.68 - 0.25 * farBlend));
      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(uSunDir);

      // 2. Macro Organic Ocean Currents & Drifting Cloud Shadows (replaces periodic wave checkerboard!)
      float macroCurrent = fbm(xz * 0.028 + vec2(uTime * 0.006, -uTime * 0.004));
      float cloudShadow = smoothstep(0.32, 0.74, fbm(xz * 0.016 + vec2(uTime * 0.008, uTime * 0.003) + vec2(21.4, 7.8)));
      float crest = smoothstep(-0.08, 0.13, vWaveHeight);
      float nearShore = 1.0 - smoothstep(0.5, 11.0, max(0.0, xz.y + 2.6));

      float colorT = clamp(macroCurrent * 0.62 + crest * 0.24 + nearShore * 0.22 + (paintLum - 0.35) * 0.32, 0.0, 1.0);
      vec3 baseTone = mix(uDeepColor, uShallowColor, colorT);
      // Modulate richly by Nano Banana oil brushstrokes + gentle drifting cloud-shadow contrast
      vec3 waterCol = baseTone * (0.68 + 1.25 * paintLin * 2.2) * (0.76 + 0.30 * cloudShadow);

      // Subtle backlit turquoise subsurface glow on sunlit wave crests
      float backLight = pow(clamp(dot(-V, L), 0.0, 1.0), 3.2);
      waterCol += uShallowColor * (0.16 * crest + 0.32 * backLight * crest) * (0.55 + 0.45 * cloudShadow);

      // 3. Painterly Fresnel Sky Reflection & Golden Sun-Path Shimmer
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.5);
      float reflectAmt = clamp(0.08 + 0.52 * fresnel, 0.0, 0.60);
      waterCol = mix(waterCol, uSkyReflectColor, reflectAmt * (0.44 + 0.16 * cloudShadow));

      vec3 H = normalize(L + V);
      float specRaw = pow(max(dot(N, H), 0.0), 60.0);
      float specDab = smoothstep(0.32, 0.72, specRaw * 1.4 + (paintLum - 0.48) * 0.35) * smoothstep(0.04, 0.22, specRaw);
      waterCol += uSunColor * (specRaw * 0.45 + specDab * 0.36) * uSpecMult * (0.5 + 0.5 * cloudShadow) * (1.0 - smoothstep(48.0, 96.0, dist));

      // 4. Shimmering Warm Amber Reflections from Waterfront Warehouses & Pier Lanterns
      vec2 waveJitter = N.xz * 1.45;
      float whGlow1 = exp(-dot(xz + waveJitter - vec2(-3.2, -1.3), xz + waveJitter - vec2(-3.2, -1.3)) * 0.045);
      float whGlow2 = exp(-dot(xz + waveJitter - vec2(2.6, -1.5), xz + waveJitter - vec2(2.6, -1.5)) * 0.045);
      float lantGlow = exp(-dot(xz + waveJitter - vec2(-1.3, 0.2), xz + waveJitter - vec2(-1.3, 0.2)) * 0.14);
      float rippleSparkle = 0.45 + 0.75 * smoothstep(0.36, 0.68, paintLum + rippleXY.x * 0.65);
      vec3 warmAmber = vec3(1.0, 0.52, 0.14);
      waterCol += warmAmber * (whGlow1 * 0.28 + whGlow2 * 0.24 + lantGlow * 0.36) * rippleSparkle * uLanternGlow;

      // 5. Delicate Lacy Painterly Contact Foam (Seawall + 9 Pier Pilings + 3 Ship Hulls!)
      float foam = 0.0;
      float foamNoise = smoothstep(0.30, 0.68, paintLum + rippleXY.y * 0.35);

      // (a) Granite seawall lapping foam along Z = -2.65
      if (xz.x > -13.8 && xz.x < 12.8) {
        float dWall = abs(xz.y - (-2.65));
        float waveLap = sin(dWall * 7.5 - uTime * 2.1 + paintLum * 4.2);
        float wallEdge = 1.0 - smoothstep(0.0, 0.78, dWall);
        float wallBand = wallEdge * smoothstep(0.18, 0.68, foamNoise * 0.75 + waveLap * 0.35 + wallEdge * 0.32);
        foam = max(foam, wallBand * 0.62);
      }

      // (b) 9 Timber pier pilings subtle lacy foam rings
      for (int ix = 0; ix < 3; ix++) {
        float px = (ix == 0) ? -2.52 : ((ix == 1) ? 0.15 : 2.82);
        for (int iz = 0; iz < 3; iz++) {
          float pz = (iz == 0) ? -2.45 : ((iz == 1) ? 0.0 : 2.50);
          float dP = length(xz - vec2(px, pz)) - 0.19;
          if (dP < 0.52) {
            float pEdge = 1.0 - smoothstep(0.0, 0.46, dP);
            float ring = pEdge * smoothstep(0.24, 0.70, foamNoise * 0.72 + sin(dP * 11.0 - uTime * 2.4) * 0.30 + pEdge * 0.32);
            foam = max(foam, ring * 0.68);
          }
        }
      }

      // (c) Hugged tapered contact foam lapping closely around all 3 sailing vessel hulls!
      float dShip1 = sdShipHull(xz, vec2(6.8, 0.25), -0.32, vec2(1.18, 3.65));
      float dShip2 = sdShipHull(xz, vec2(-10.5, 7.8), 0.95, vec2(1.08, 3.35));
      float dShip3 = sdShipHull(xz, vec2(14.5, -1.8), -1.22, vec2(0.92, 2.75));
      float dShip = min(dShip1, min(dShip2, dShip3));
      if (dShip < 0.62) {
        float sEdge = 1.0 - smoothstep(-0.05, 0.56, dShip);
        float lapS = sin(dShip * 9.0 - uTime * 2.3 + paintLum * 3.8);
        float sFoam = sEdge * smoothstep(0.22, 0.68, foamNoise * 0.74 + lapS * 0.28 + sEdge * 0.36);
        foam = max(foam, sFoam * 0.68);
      }

      // (d) Subtle organic open-water painterly whitecap wisps (modulated by macro noise so never periodic)
      float whitecap = smoothstep(0.62, 0.82, paintLum + crest * 0.16 + (macroCurrent - 0.5) * 0.16)
                     * (1.0 - smoothstep(22.0, 68.0, dist)) * 0.22;
      foam = clamp(max(foam, whitecap), 0.0, 0.74);
      waterCol = mix(waterCol, uFoamColor, foam);

      // 6. Soft Radial Dissolution into Painted Horizon Coastline
      float alpha = 1.0 - smoothstep(56.0, 102.0, dist);
      waterCol = mix(waterCol, uSkyReflectColor * 0.55, smoothstep(44.0, 98.0, dist) * 0.55);

      gl_FragColor = vec4(waterCol, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});

const waterGeo = new THREE.PlaneGeometry(212, 212, 128, 128);
waterGeo.rotateX(-Math.PI * 0.5);
const waterMesh = new THREE.Mesh(waterGeo, waterMat);
waterMesh.position.y = -0.92;
stageGroup.add(waterMesh);

// 4. Adaptive Turntable Pedestal Disk (visible only in Single-Prop Inspector mode)
const turntableGroup = new THREE.Group();
turntableGroup.visible = false;
const pedDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.98, 0.08, 36), pedestalPlankMat);
pedDisk.position.y = -0.04;
pedDisk.receiveShadow = true;
turntableGroup.add(pedDisk);

const pedRim = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.028, 10, 44), ironRingMat);
pedRim.rotation.x = Math.PI * 0.5;
pedRim.position.y = -0.01;
turntableGroup.add(pedRim);
scene.add(turntableGroup);

applyLightPreset('sunset');

// =============================================================================
// Load All 10 GLB Assets + Stage Secondary Harbor Dressing Clones
// =============================================================================
const loader = new GLTFLoader();
const propRoot = new THREE.Group();
scene.add(propRoot);

// Extra cloned dressing props (second warehouse, distant anchored ship, extra crates/barrels/sacks)
const dioramaExtras = new THREE.Group();
scene.add(dioramaExtras);

const loadedProps = new Map(); // id -> { cfg, group, tris, verts, mats }
const bobbingVessels = [];     // { obj, baseY, phase, rollAmp, pitchAmp }
let totalTris = 0;
let totalVerts = 0;

function countGeometryStats(rootObj) {
  let tris = 0;
  let verts = 0;
  const matSet = new Set();
  rootObj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      const g = child.geometry;
      verts += g.attributes.position.count;
      tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      if (child.material) {
        const arr = Array.isArray(child.material) ? child.material : [child.material];
        arr.forEach((m) => matSet.add(m.name || m.uuid));
      }
    }
  });
  return { tris: Math.round(tris), verts, mats: matSet.size };
}

function addDressingClone(propId, pos, rot, scale = [1, 1, 1], bob = false, bobPhase = 0) {
  const src = loadedProps.get(propId);
  if (!src) return null;
  const clone = src.group.clone(true);
  clone.position.set(...pos);
  clone.rotation.set(...rot);
  clone.scale.set(...scale);
  clone.traverse((n) => {
    n.userData.propId = propId;
    if (n.isMesh) {
      n.castShadow = true;
      n.receiveShadow = true;
    }
  });
  dioramaExtras.add(clone);
  if (bob) {
    bobbingVessels.push({ obj: clone, baseY: pos[1], phase: bobPhase, rollAmp: 0.022, pitchAmp: 0.012 });
  }
  return clone;
}

const loadFill = document.getElementById('loadFill');
const loadMsg = document.getElementById('loadMsg');
const loaderEl = document.getElementById('loader');

async function loadAllProps() {
  for (let i = 0; i < PROPS.length; i++) {
    const cfg = PROPS[i];
    loadMsg.textContent = `Loading ${cfg.name} (${i + 1}/${PROPS.length})…`;
    loadFill.style.width = `${Math.round(((i + 0.5) / PROPS.length) * 100)}%`;

    const gltf = await loader.loadAsync(cfg.file);
    const group = gltf.scene;
    group.name = cfg.id;
    group.userData.propId = cfg.id;
    group.traverse((n) => {
      n.userData.propId = cfg.id;
    });

    const stats = countGeometryStats(group);
    totalTris += stats.tris;
    totalVerts += stats.verts;

    propRoot.add(group);
    loadedProps.set(cfg.id, { cfg, group, ...stats });
  }

  // Populate rich 1850s Harbor Waterfront Dressing Clones (visible in Full Diorama Mode!)
  // 1. Companion Harbor Warehouses flanking the stone quay
  addDressingClone('harbor_warehouse', [2.65, 0.28, -6.15], [0, -0.18, 0], [0.92, 1.12, 0.94]);
  addDressingClone('harbor_warehouse', [-8.8, 0.28, -6.4], [0, 0.24, 0], [1.08, 0.90, 1.0]);

  // 2. Second Merchant Sailing Ship anchored out in the scenic harbor bay!
  addDressingClone('sailing_vessel', [-10.5, -1.16, 7.8], [0, 0.95, 0], [0.92, 0.92, 0.92], true, 1.8);
  // Third smaller coastal cutter anchored further east in the harbor
  addDressingClone('sailing_vessel', [14.5, -1.12, -1.8], [0, -1.22, 0], [0.76, 0.76, 0.76], true, 3.4);

  // 3. Extra dockside cargo stacks on the pier & stone quay
  addDressingClone('oak_barrel', [-2.05, 0.0, -1.45], [0, 0.9, 0], [0.95, 0.95, 0.95]);
  addDressingClone('cargo_crate', [-2.18, 0.0, -0.32], [0, -0.12, 0], [0.84, 0.84, 0.84]);
  addDressingClone('grain_sacks', [-2.15, 0.28, -3.45], [0, -0.75, 0], [1.05, 1.05, 1.05]);
  addDressingClone('cargo_crate', [1.25, 0.28, -3.55], [0, 0.22, 0], [0.96, 0.96, 0.96]);
  addDressingClone('oil_lantern', [1.22, 1.14, -3.52], [0, -0.5, 0], [1.0, 1.0, 1.0]);

  // Register hero moored ship for gentle ocean swell bobbing
  const heroShip = loadedProps.get('sailing_vessel');
  if (heroShip) {
    bobbingVessels.push({
      obj: heroShip.group,
      baseY: heroShip.cfg.dioramaPos[1],
      phase: 0.0,
      rollAmp: 0.020,
      pitchAmp: 0.010,
      isHero: true,
    });
  }

  loadFill.style.width = '100%';
  loadMsg.textContent = 'Ready!';
  setTimeout(() => loaderEl.classList.add('fade-out'), 180);

  selectMode('diorama', false);
}

// =============================================================================
// Camera Transition & Mode Switching (Full Harbor Diorama vs Single Prop)
// =============================================================================
let activeMode = 'diorama';
let spinEnabled = false;
let wireEnabled = false;

let camAnim = null;
function animateCameraTo(pos, target, duration = 680) {
  camAnim = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...target),
    startTime: performance.now(),
    duration,
  };
}

function selectMode(modeId, animate = true) {
  activeMode = modeId;

  document.querySelectorAll('.prop-card').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.prop === modeId);
  });

  const inspTag = document.getElementById('inspTag');
  const inspTitle = document.getElementById('inspTitle');
  const inspDesc = document.getElementById('inspDesc');
  const btnDownload = document.getElementById('btnDownload');
  const statAssets = document.getElementById('statAssets');
  const statTris = document.getElementById('statTris');
  const statVerts = document.getElementById('statVerts');
  const statMats = document.getElementById('statMats');

  propRoot.rotation.y = 0;

  if (modeId === 'diorama') {
    stageGroup.visible = true;
    dioramaExtras.visible = true;
    skyGroup.visible = true;
    turntableGroup.visible = false;
    quayGlowLight.visible = true;
    controls.maxDistance = 40.0;

    for (const [id, item] of loadedProps.entries()) {
      item.group.visible = true;
      item.group.position.set(...item.cfg.dioramaPos);
      item.group.rotation.set(...item.cfg.dioramaRot);
    }

    inspTag.textContent = '1850s HARBOR DIORAMA';
    inspTitle.textContent = 'Victorian Wharf & Bay';
    inspDesc.textContent =
      'All 10 stylized hand-painted assets staged on a salt-bleached timber pier with granite seawall warehouses, moored sailing vessels, jib crane, and a 360° painted coastal horizon.';
    btnDownload.classList.add('hidden');
    statAssets.textContent = `${PROPS.length} GLBs`;
    statTris.textContent = totalTris.toLocaleString();
    statVerts.textContent = totalVerts.toLocaleString();
    statMats.textContent = '16 PBR';

    if (animate) {
      animateCameraTo([-4.8, 3.65, 8.6], [0.75, 1.25, -1.15]);
    } else {
      camera.position.set(-4.8, 3.65, 8.6);
      controls.target.set(0.75, 1.25, -1.15);
      controls.update();
    }
  } else {
    const item = loadedProps.get(modeId);
    if (!item) return;

    stageGroup.visible = false;
    dioramaExtras.visible = false;
    skyGroup.visible = false;
    turntableGroup.visible = true;
    quayGlowLight.visible = false;

    const ps = item.cfg.pedestalScale || 1.0;
    turntableGroup.scale.set(ps, 1.0, ps);
    controls.maxDistance = Math.max(12.0, ps * 6.5);

    for (const [id, entry] of loadedProps.entries()) {
      const isSelected = id === modeId;
      entry.group.visible = isSelected;
      if (isSelected) {
        entry.group.position.set(0, 0, 0);
        entry.group.rotation.set(0, 0.35, 0);
      }
    }

    inspTag.textContent = 'SINGLE ASSET · GLB 2.0';
    inspTitle.textContent = item.cfg.name;
    inspDesc.textContent = item.cfg.desc;
    btnDownload.classList.remove('hidden');
    btnDownload.href = item.cfg.file;
    btnDownload.download = `${item.cfg.id}.glb`;

    statAssets.textContent = `${item.cfg.id}.glb`;
    statTris.textContent = item.tris.toLocaleString();
    statVerts.textContent = item.verts.toLocaleString();
    statMats.textContent = `${item.mats} PBR`;

    if (animate) {
      animateCameraTo(item.cfg.camOffset, [0, item.cfg.targetY, 0]);
    } else {
      camera.position.set(...item.cfg.camOffset);
      controls.target.set(0, item.cfg.targetY, 0);
      controls.update();
    }
  }
}

// =============================================================================
// UI Wiring (Sidebar, Lighting, Wireframe, Spin, Modal, Raycast Click)
// =============================================================================
const propListEl = document.getElementById('propList');
PROPS.forEach((p, idx) => {
  const btn = document.createElement('button');
  btn.className = 'prop-card';
  btn.dataset.prop = p.id;
  btn.innerHTML = `
    <span class="prop-icon">${p.icon}</span>
    <span class="prop-meta">
      <strong>${idx + 1}. ${p.name}</strong>
      <small>${p.short}</small>
    </span>
  `;
  btn.addEventListener('click', () => selectMode(p.id, true));
  propListEl.appendChild(btn);
});

document.querySelector('[data-prop="diorama"]').addEventListener('click', () => selectMode('diorama', true));

document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    applyLightPreset(btn.dataset.light);
  });
});

const btnSpin = document.getElementById('btnSpin');
btnSpin.addEventListener('click', () => {
  spinEnabled = !spinEnabled;
  btnSpin.classList.toggle('on', spinEnabled);
  btnSpin.textContent = spinEnabled ? '↻ Spin: On' : '↻ Spin: Off';
});

const btnWire = document.getElementById('btnWire');
btnWire.addEventListener('click', () => {
  wireEnabled = !wireEnabled;
  btnWire.classList.toggle('on', wireEnabled);
  const toggleWire = (root) =>
    root.traverse((child) => {
      if (child.isMesh && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => (m.wireframe = wireEnabled));
      }
    });
  toggleWire(propRoot);
  toggleWire(dioramaExtras);
});

// Concept Art & Texture Sheet Modal
const conceptModal = document.getElementById('conceptModal');
const texGrid = document.getElementById('texGrid');
TEXTURE_GALLERY.forEach((t) => {
  const card = document.createElement('div');
  card.className = 'tex-card';
  card.innerHTML = `
    <img src="${t.file}" alt="${t.name}" loading="lazy" />
    <div class="tex-card-meta">
      <strong>${t.name}</strong>
      <span>${t.sub}</span>
    </div>
  `;
  texGrid.appendChild(card);
});

document.getElementById('btnConcept').addEventListener('click', () => conceptModal.classList.remove('hidden'));
document.getElementById('btnCloseConcept').addEventListener('click', () => conceptModal.classList.add('hidden'));
conceptModal.addEventListener('click', (e) => {
  if (e.target === conceptModal) conceptModal.classList.add('hidden');
});

// Keyboard shortcuts (0 = Diorama, 1-9 = Assets 1-9, W = Wireframe, Space = Spin, Esc = Close Modal)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') conceptModal.classList.add('hidden');
  else if (e.key === '0') selectMode('diorama', true);
  else if (e.key >= '1' && e.key <= '9') {
    const idx = Number(e.key) - 1;
    if (PROPS[idx]) selectMode(PROPS[idx].id, true);
  } else if (e.key.toLowerCase() === 'w') btnWire.click();
  else if (e.key === ' ') {
    e.preventDefault();
    btnSpin.click();
  }
});

// Click directly on any 3D prop/building/vessel in Diorama Mode to isolate it!
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = null;

renderer.domElement.addEventListener('pointerdown', (e) => {
  downPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || activeMode !== 'diorama') return;
  const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
  if (dist > 6) return;
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...propRoot.children, ...dioramaExtras.children], true);
  if (hits.length > 0 && hits[0].object.userData.propId) {
    selectMode(hits[0].object.userData.propId, true);
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// =============================================================================
// Main Render Loop (Ocean Swell, Ship Bobbing, Lantern Flicker, Pulley Sway)
// =============================================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (camAnim) {
    const raw = (performance.now() - camAnim.startTime) / camAnim.duration;
    const ease = raw >= 1 ? 1 : 1 - Math.pow(1 - raw, 3);
    camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
    controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
    if (raw >= 1) camAnim = null;
  }

  if (spinEnabled) {
    if (activeMode === 'diorama') {
      camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.16);
    } else {
      propRoot.rotation.y += dt * 0.55;
    }
  }

  // Gentle swaying of suspended pulley block in diorama mode
  const pulley = loadedProps.get('pulley_hook');
  if (pulley && activeMode === 'diorama') {
    pulley.group.rotation.z = Math.sin(t * 1.15) * 0.028;
    pulley.group.rotation.x = Math.cos(t * 0.85) * 0.015;
  }

  // Gentle harbor swell bobbing & rolling for all moored & anchored ships!
  if (activeMode === 'diorama') {
    for (const v of bobbingVessels) {
      v.obj.position.y = v.baseY + Math.sin(t * 1.05 + v.phase) * 0.075;
      v.obj.rotation.z = Math.sin(t * 0.85 + v.phase) * v.rollAmp;
      v.obj.rotation.x = Math.cos(t * 0.65 + v.phase) * v.pitchAmp;
    }
  }

  // Warm flickering oil lantern light follows the hero lantern
  const lantern = loadedProps.get('oil_lantern');
  if (lantern && lantern.group.visible) {
    const lp = new THREE.Vector3(0, 0.21, 0);
    lantern.group.localToWorld(lp);
    lanternLight.position.copy(lp);
    const flicker = 0.88 + 0.12 * Math.sin(t * 7.3) + 0.07 * Math.sin(t * 17.1);
    lanternLight.intensity = 2.2 * LIGHT_PRESETS[activePresetKey].lanternMult * flicker;
  } else {
    lanternLight.intensity = 0;
  }

  // Advance GPU painterly ocean water shader clock
  if (stageGroup.visible) {
    waterUniforms.uTime.value = t;
  }

  controls.update();
  renderer.render(scene, camera);
}

loadAllProps().then(() => animate());
