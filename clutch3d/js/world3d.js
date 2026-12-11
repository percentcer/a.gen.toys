// Clutch 3D — Photorealistic Midnight Monte Carlo 3D World Renderer
// Features: Poly Haven CC0 scanned PBR materials (asphalt, cobblestone, limestone, slate, oxidized copper,
// foliage ground), 360° European Night Street HDRI, real-time planar wet reflections, 4x MSAA EffectComposer,
// volumetric streetlamp light cones, drifting night mist, UnrealBloomPass, and 14-tap velocity motion blur.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RAIL, RUN, clamp } from './sim.js';
import {
  createAsphaltTextures, createChevronTexture, createFacadeSet, createGlowTexture, createSignTexture,
} from './textures.js';
import { createHeroCar, createTrafficCar } from './car.js';

const MAX_SHADER_LAMPS = 8;

/* ============================================================================
   Helper: World-Space XZ Tiled PBR Material (prevents UV stretching on 1000m sidewalks & lawns!)
   ============================================================================ */
function makeWorldTiledPBR(pbrPack, opts = {}) {
  const scale = opts.scale ?? 0.35;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.color ?? 0xffffff),
    map: pbrPack?.diff || null,
    normalMap: pbrPack?.nor || null,
    normalScale: new THREE.Vector2(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0),
    roughnessMap: pbrPack?.rough || null,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0.05,
    side: opts.side ?? THREE.FrontSide,
  });
  mat.customProgramCacheKey = () => `world_xz_pbr_${scale.toFixed(3)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vec4 wpUV = modelMatrix * vec4(position, 1.0);
        vec2 wuv = wpUV.xz * ${scale.toFixed(4)};
        #ifdef USE_MAP
          vMapUv = wuv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = wuv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = wuv;
        #endif
      `);
  };
  return mat;
}

/* ============================================================================
   Ground-Contact AO Decal Texture (Rectangular soft penumbra for buildings/curbs)
   ============================================================================ */
function createRectAOTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  const d = img.data;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      // Normalized distance from inner core (0.72 box) to outer edge (1.0)
      const u = Math.abs((x + 0.5) / 64 - 1.0);
      const v = Math.abs((y + 0.5) / 64 - 1.0);
      const dx = Math.max(0, (u - 0.68) / 0.32);
      const dy = Math.max(0, (v - 0.68) / 0.32);
      const dist = Math.hypot(dx, dy);
      const a = Math.max(0, Math.min(1, 1.0 - dist));
      const smooth = a * a * (3 - 2 * a);
      const idx = (y * 128 + x) * 4;
      d[idx] = 0; d[idx + 1] = 0; d[idx + 2] = 0;
      d[idx + 3] = Math.round(smooth * 225);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/* ============================================================================
   Volumetric 3D Multi-Blade Curved Grass Tuft Geometry + Night Wind Shader
   ============================================================================ */
function createGrassTuftGeometry() {
  const positions = [];
  const bladeH = [];
  const indices = [];
  let vOff = 0;

  // 22 fine, slender, organically varied curved blades per 1.1m meadow patch!
  const BLADES = 22;
  const SEGS = 3;
  for (let b = 0; b < BLADES; b++) {
    const ang = (b * 2.399963); // golden-angle phyllotaxis for natural non-clumpy distribution!
    const rad = Math.sqrt((b + 0.5) / BLADES) * 0.62;
    const bx = Math.cos(ang) * rad;
    const bz = Math.sin(ang) * rad;
    const h = 0.14 + ((b * 37) % 11) * 0.021; // 0.14m to 0.35m slender meadow grass
    const w0 = 0.017 + ((b * 13) % 4) * 0.004;
    const lean = 0.06 + ((b * 19) % 5) * 0.028;
    const dirX = Math.cos(ang + (b % 3) * 0.7), dirZ = Math.sin(ang + (b % 3) * 0.7);
    const perpX = -dirZ, perpZ = dirX;

    for (let s = 0; s <= SEGS; s++) {
      const t = s / SEGS;
      const curve = t * t * lean;
      const cx = bx + dirX * curve;
      const cy = t * h;
      const cz = bz + dirZ * curve;
      const w = w0 * (1.0 - t * 0.88);
      if (s < SEGS) {
        positions.push(
          cx - perpX * w, cy, cz - perpZ * w,
          cx + perpX * w, cy, cz + perpZ * w
        );
        bladeH.push(t, t);
      } else {
        // Pointed blade tip
        positions.push(cx, cy, cz);
        bladeH.push(1.0);
      }
    }
    for (let s = 0; s < SEGS - 1; s++) {
      const r0 = vOff + s * 2;
      const r1 = vOff + (s + 1) * 2;
      indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
    }
    const lastRow = vOff + (SEGS - 1) * 2;
    const tip = vOff + SEGS * 2;
    indices.push(lastRow, lastRow + 1, tip);
    vOff += SEGS * 2 + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(bladeH, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createVolumetricGrassMaterial(lampUniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(0x0b0807) },
      uFogDensity: { value: 0.0052 },
      uCarPos: { value: new THREE.Vector3() },
      uCarFwd: { value: new THREE.Vector3(0, 0, -1) },
      uBrakeAmt: { value: 0 },
      uLamps: { value: lampUniforms },
    },
    vertexShader: /* glsl */`
      attribute float aBladeH;
      uniform float uTime;
      varying float vH;
      varying vec3 vWorldPos;
      varying float vTint;

      void main() {
        vH = aBladeH;
        vec3 p = position;
        // Extract world origin of this tuft from instanceMatrix
        vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float phase = instOrigin.x * 0.45 + instOrigin.z * 0.35;
        vTint = fract(sin(dot(instOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453);

        // Smooth distance-fade shrink beyond 70m so distant blades blend softly into ground texture
        float camD = length(cameraPosition - instOrigin.xyz);
        float distScale = 1.0 - smoothstep(55.0, 105.0, camD);
        p.y *= distScale;

        // Gentle organic night breeze swaying upper grass tips
        float sway = sin(uTime * 1.9 + phase) * 0.065 + sin(uTime * 3.1 + phase * 1.7) * 0.025;
        p.x += sway * aBladeH * aBladeH * distScale;
        p.z += cos(uTime * 1.5 + phase) * 0.04 * aBladeH * aBladeH * distScale;

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uCarPos;
      uniform vec3 uCarFwd;
      uniform float uBrakeAmt;
      uniform vec3 uLamps[${MAX_SHADER_LAMPS}];

      varying float vH;
      varying vec3 vWorldPos;
      varying float vTint;

      void main() {
        // Rich dark midnight meadow palette with deep root-collar Ambient Occlusion!
        vec3 rootCol = vec3(0.005, 0.009, 0.004);
        vec3 tipA = vec3(0.032, 0.058, 0.020);
        vec3 tipB = vec3(0.048, 0.064, 0.022);
        vec3 baseCol = mix(rootCol, mix(tipA, tipB, vTint), smoothstep(0.0, 0.92, vH));
        // Strong root ambient occlusion anchors every tuft seamlessly to the soil!
        float rootAO = mix(0.14, 1.0, smoothstep(0.0, 0.65, vH));

        // Ambient midnight sky/moon tint
        vec3 col = baseCol * (0.42 + 0.58 * vH) * rootAO;

        // Warm golden streetlamp translucent rim glow on grass tips!
        for (int i = 0; i < ${MAX_SHADER_LAMPS}; i++) {
          vec3 lp = uLamps[i];
          if (lp.y < -50.0) continue;
          vec3 toL = lp - vWorldPos;
          float d2 = dot(toL, toL);
          if (d2 > 900.0) continue;
          float atten = 1.0 / (1.0 + 0.025 * d2);
          col += vec3(0.95, 0.62, 0.25) * baseCol * atten * (1.2 + 2.6 * vH) * rootAO;
        }

        // Ferrari Xenon Headlight beam illuminating 3D grass blades as you sweep past!
        vec3 fromCar = vWorldPos - uCarPos;
        float fwdDot = dot(fromCar, uCarFwd);
        if (fwdDot > 1.0 && fwdDot < 52.0) {
          vec3 rightVec = vec3(-uCarFwd.z, 0.0, uCarFwd.x);
          float lat = abs(dot(fromCar, rightVec));
          float coneW = 1.6 + fwdDot * 0.42;
          float beam = smoothstep(coneW, coneW * 0.15, lat) * smoothstep(52.0, 3.0, fwdDot);
          float falloff = 1.0 / (1.0 + 0.007 * fwdDot * fwdDot);
          col += vec3(1.0, 0.92, 0.75) * baseCol * beam * falloff * (2.6 + 4.0 * vH) * rootAO;
        }

        // Subtle crimson brake light catch on nearby grass verge
        vec3 rearCenter = uCarPos - uCarFwd * 2.2;
        float rD2 = dot(vWorldPos - rearCenter, vWorldPos - rearCenter);
        if (rD2 < 24.0) {
          col += vec3(0.9, 0.12, 0.06) * baseCol * exp(-rD2 * 0.22) * (0.6 + 1.8 * uBrakeAmt) * vH;
        }

        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/* ============================================================================
   Volumetric Streetlamp Light Cone Shader (soft Fresnel-faded damp night mist shaft!)
   ============================================================================ */
function createVolumetricConeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xffb45c) },
      uOpacity: { value: 0.14 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        // Soft edge roll-off so cone silhouette never looks hard-edged
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float edge = pow(ndv, 1.6);
        // Strong near bulb at top (vUv.y ~ 1), fading cleanly toward wet pavement (vUv.y ~ 0)
        float vert = smoothstep(0.0, 0.78, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float a = edge * vert * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

/* ============================================================================
   Custom Wet Asphalt Planar Reflection + Real Scanned Poly Haven PBR Shader
   ============================================================================ */
function createWetRoadMaterial(reflTex, fallbackNormal, puddleMap, asphPbr) {
  const lampUniforms = [];
  for (let i = 0; i < MAX_SHADER_LAMPS; i++) lampUniforms.push(new THREE.Vector3(0, -999, 0));

  const diffMap = asphPbr?.diff || puddleMap;
  const norMap = asphPbr?.nor || fallbackNormal;
  const roughMap = asphPbr?.rough || puddleMap;

  return new THREE.ShaderMaterial({
    uniforms: {
      uReflTex: { value: reflTex },
      uReflMatrix: { value: new THREE.Matrix4() },
      uDiffMap: { value: diffMap },
      uNormalMap: { value: norMap },
      uRoughMap: { value: roughMap },
      uPuddleMap: { value: puddleMap },
      uHasRealPBR: { value: asphPbr?.diff ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(0x0b0807) },
      uFogDensity: { value: 0.0052 },
      uCarPos: { value: new THREE.Vector3() },
      uCarFwd: { value: new THREE.Vector3(0, 0, -1) },
      uBrakeAmt: { value: 0 },
      uRevAmt: { value: 0 },
      uLamps: { value: lampUniforms },
    },
    vertexShader: /* glsl */`
      uniform mat4 uReflMatrix;
      varying vec3 vWorldPos;
      varying vec4 vReflCoord;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflCoord = uReflMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uReflTex;
      uniform sampler2D uDiffMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uRoughMap;
      uniform sampler2D uPuddleMap;
      uniform float uHasRealPBR;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uCarPos;
      uniform vec3 uCarFwd;
      uniform float uBrakeAmt;
      uniform float uRevAmt;
      uniform vec3 uLamps[${MAX_SHADER_LAMPS}];

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;

      void main() {
        vec2 uvMacro = vWorldPos.xz * 0.044;
        vec2 uvAsph = vWorldPos.xz * 0.28;

        vec3 pudSample = texture2D(uPuddleMap, uvMacro).rgb;
        float scannedRough = texture2D(uRoughMap, uvAsph).g;
        // Combine macro rain puddles with scanned asphalt surface hollows!
        float puddleRaw = pudSample.r * 0.72 + (1.0 - scannedRough) * 0.36;
        float wetness = smoothstep(0.32, 0.84, puddleRaw);

        // Real scanned asphalt normal map (suppressed smoothly where standing water fills pores!)
        vec3 nMap = texture2D(uNormalMap, uvAsph).xyz * 2.0 - 1.0;
        float roughFactor = mix(1.0, 0.12, wetness);
        vec3 N = normalize(vec3(nMap.x * 0.42 * roughFactor, 1.0, nMap.y * 0.42 * roughFactor));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Schlick Fresnel modulated by puddles & scanned roughness
        float NoV = max(dot(N, V), 0.001);
        float F0 = mix(0.05, 0.25, wetness);
        float fresnel = F0 + (1.0 - F0) * pow(1.0 - NoV, 3.2);
        fresnel = clamp(fresnel * mix(0.58, 1.18, wetness), 0.06, 0.96);

        // Projective planar reflection UV with normal distortion
        vec2 reflUV = (vReflCoord.xy / max(vReflCoord.w, 0.0001)) * 0.5 + 0.5;
        vec2 distort = N.xz * mix(0.048, 0.007, wetness);
        vec2 uvR = clamp(reflUV + distort, vec2(0.002), vec2(0.998));

        // Roughness-modulated multi-tap planar reflection (mirror-sharp in puddles, streaky on damp aggregate)
        float blur = mix(0.012 * (0.65 + 0.5 * scannedRough), 0.0016, wetness);
        vec3 reflCol = texture2D(uReflTex, uvR).rgb * 0.34;
        reflCol += texture2D(uReflTex, clamp(uvR + vec2(0.0, blur * 2.0), 0.002, 0.998)).rgb * 0.22;
        reflCol += texture2D(uReflTex, clamp(uvR - vec2(0.0, blur * 2.0), 0.002, 0.998)).rgb * 0.22;
        reflCol += texture2D(uReflTex, clamp(uvR + vec2(blur * 0.8, 0.0), 0.002, 0.998)).rgb * 0.11;
        reflCol += texture2D(uReflTex, clamp(uvR - vec2(blur * 0.8, 0.0), 0.002, 0.998)).rgb * 0.11;

        // Real scanned asphalt diffuse albedo (darkened by moisture absorption!)
        vec3 scannedDiff = texture2D(uDiffMap, uvAsph).rgb;
        vec3 baseAsph = mix(vec3(0.008), scannedDiff * 0.048, uHasRealPBR);
        baseAsph *= mix(1.0, 0.38, wetness);

        // Direct golden streetlamp diffuse + crisp micro-aggregate wet specular streaks
        vec3 direct = vec3(0.0);
        for (int i = 0; i < ${MAX_SHADER_LAMPS}; i++) {
          vec3 lp = uLamps[i];
          if (lp.y < -50.0) continue;
          vec3 toL = lp - vWorldPos;
          float dist2 = dot(toL, toL);
          if (dist2 > 1650.0) continue;
          float invD = inversesqrt(dist2);
          vec3 L = toL * invD;
          float atten = 1.0 / (1.0 + 0.019 * dist2);
          float diff = max(dot(N, L), 0.0);
          vec3 H = normalize(L + V);
          float shininess = mix(28.0 + (1.0 - scannedRough) * 65.0, 270.0, wetness);
          float spec = pow(max(dot(N, H), 0.0), shininess) * mix(0.50, 2.35, wetness);
          vec3 lampCol = vec3(1.0, 0.64, 0.28);
          direct += lampCol * atten * (baseAsph * diff * 5.2 + vec3(spec) * 0.72);
        }

        // Headlights cone illuminating real scanned asphalt normal texture ahead of the car!
        vec3 fromCar = vWorldPos - uCarPos;
        float fwdDot = dot(fromCar, uCarFwd);
        if (fwdDot > 1.2 && fwdDot < 60.0) {
          vec3 rightVec = vec3(-uCarFwd.z, 0.0, uCarFwd.x);
          float lat = abs(dot(fromCar, rightVec));
          float coneW = 1.35 + fwdDot * 0.35;
          float beam = smoothstep(coneW, coneW * 0.16, lat) * smoothstep(60.0, 4.0, fwdDot);
          float falloff = 1.0 / (1.0 + 0.0075 * fwdDot * fwdDot);
          float microLit = 0.65 + 0.7 * max(dot(N, normalize(-uCarFwd + vec3(0.0, 0.22, 0.0))), 0.0);
          direct += vec3(1.0, 0.90, 0.72) * beam * falloff * microLit * (0.14 + 0.24 * wetness);
        }

        // Player rear taillights + subtle underbody warm bounce on wet road
        vec3 rearCenter = uCarPos - uCarFwd * 2.35;
        vec3 toRear = vWorldPos - rearCenter;
        float rDist2 = dot(toRear, toRear);
        if (rDist2 < 42.0) {
          float rAtten = exp(-rDist2 * 0.16);
          float underGlow = exp(-rDist2 * 0.65);
          direct += vec3(0.95, 0.68, 0.24) * underGlow * 0.075;
          float behind = smoothstep(-0.6, 1.4, -dot(fromCar, uCarFwd));
          vec3 tailTint = mix(vec3(1.0, 0.12, 0.06), vec3(0.86, 0.94, 1.0), uRevAmt * (1.0 - uBrakeAmt * 0.6));
          float tPower = mix(0.11, 0.48, uBrakeAmt) + uRevAmt * 0.16;
          direct += tailTint * rAtten * behind * tPower * (0.65 + 0.95 * wetness);
        }

        vec3 col = mix(baseAsph, reflCol * 1.15, fresnel) + direct;

        // Distance humid coastal night fog
        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/* ============================================================================
   14-Tap Velocity-Directional + Peripheral Radial Motion Blur & Cinema Grade
   ============================================================================ */
const ArcadeCinemaShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
    uTurnVel: { value: 0.0 },
    uShock: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uTurnVel;
    uniform float uShock;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      // Vanishing point slightly above center, shifted gently into turns!
      vec2 center = vec2(0.5 + clamp(uTurnVel * 0.08, -0.14, 0.14), 0.49);
      vec2 dir = vUv - center;
      float dist = length(dir);

      // Keep the hero Ferrari & immediate center razor-sharp while streaking sidewalks, lamps & periphery!
      float carZone = 1.0 - smoothstep(0.10, 0.28, length((vUv - vec2(0.5, 0.24)) * vec2(1.1, 1.5)));
      float edgeMask = smoothstep(0.14, 0.72, dist) * (1.0 - carZone * 0.85);
      float blur = uBlurStrength * edgeMask;

      // Blend radial speed streak + lateral cornering camera-pan blur
      vec2 velVec = dir * blur * 0.14 + vec2(uTurnVel * 0.022 * edgeMask, 0.0);

      vec3 col = vec3(0.0);
      if (length(velVec) > 0.0005) {
        const int SAMPLES = 14;
        float total = 0.0;
        for (int i = 0; i < SAMPLES; i++) {
          float t = float(i) / float(SAMPLES - 1);
          float w = 1.0 - t * 0.58;
          vec2 sampleUv = clamp(vUv - velVec * t, vec2(0.001), vec2(0.999));
          col += texture2D(tDiffuse, sampleUv).rgb * w;
          total += w;
        }
        col /= total;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle chromatic aberration on high-speed periphery or clutch lurch/bump shock
      float ca = (uBlurStrength * 0.0010 + uShock * 0.0055) * edgeMask;
      if (ca > 0.0002) {
        col.r = texture2D(tDiffuse, clamp(vUv + dir * ca, 0.001, 0.999)).r;
        col.b = texture2D(tDiffuse, clamp(vUv - dir * ca, 0.001, 0.999)).b;
      }

      // ACES Filmic Tone Mapping
      col = max(col, vec3(0.0));
      vec3 a = col * (2.51 * col + 0.03);
      vec3 b = col * (2.43 * col + 0.59) + 0.14;
      col = clamp(a / b, 0.0, 1.0);

      // Subtle warm midnight grade & soft edge vignette
      col *= vec3(1.03, 0.99, 0.95);
      float vig = smoothstep(1.10, 0.28, dist * 1.14);
      col *= mix(0.64, 1.0, vig);

      // Ultra-fine film grain
      float grain = fract(sin(dot(vUv * 512.0 + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453);
      col += (grain - 0.5) * 0.004;

      // sRGB output
      col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/* ============================================================================
   Ribbon Geometry Builder (with UVs for textured road/markings!)
   ============================================================================ */
function buildRibbonGeo(pts, width, y = 0.01, dash = null) {
  if (!pts || pts.length < 2) return null;
  const positions = [], uvs = [], indices = [];
  let vCount = 0;

  const pushSeg = (p0, p1, d0, d1) => {
    const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const nx = (-dz / len) * (width * 0.5);
    const nz = (dx / len) * (width * 0.5);
    positions.push(
      p0[0] + nx, y, p0[1] + nz,
      p0[0] - nx, y, p0[1] - nz,
      p1[0] + nx, y, p1[1] + nz,
      p1[0] - nx, y, p1[1] - nz
    );
    uvs.push(0, d0 * 0.25, 1, d0 * 0.25, 0, d1 * 0.25, 1, d1 * 0.25);
    indices.push(vCount, vCount + 2, vCount + 1, vCount + 1, vCount + 2, vCount + 3);
    vCount += 4;
  };

  if (!dash) {
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      if (i > 0) dist += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      const dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * (width * 0.5);
      const nz = (dx / len) * (width * 0.5);
      positions.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz);
      uvs.push(0, dist * 0.25, 1, dist * 0.25);
      if (i > 0) {
        const b = (i - 1) * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
  } else {
    const [onL, offL] = dash;
    const period = onL + offL;
    let dist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-4) continue;
      let t = 0;
      while (t < segLen) {
        const phase = (dist + t) % period;
        const inDash = phase < onL;
        const rem = inDash ? (onL - phase) : (period - phase);
        const step = Math.min(rem, segLen - t);
        if (inDash && step > 0.05) {
          const f0 = t / segLen, f1 = (t + step) / segLen;
          pushSeg(
            [a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0],
            [a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1],
            dist + t, dist + t + step
          );
        }
        t += step;
      }
      dist += segLen;
    }
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ============================================================================
   Grand Monte Carlo Casino Landmark with Real Scanned Poly Haven PBR Materials
   ============================================================================ */
function buildCasinoLandmark(facadeMat, assets) {
  const g = new THREE.Group();
  const pbr = assets?.pbr || {};

  const tileTex = (tex, rx, ry) => {
    if (!tex) return null;
    const c = tex.clone();
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    return c;
  };

  // Real scanned Limestone PBR for stone walls, cornice, drum & Corinthian columns!
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x8a7c6a,
    map: tileTex(pbr.limestone?.diff, 3, 2),
    normalMap: tileTex(pbr.limestone?.nor, 3, 2),
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: tileTex(pbr.limestone?.rough, 3, 2),
    roughness: 0.82,
    metalness: 0.06,
  });
  const trimStoneMat = new THREE.MeshStandardMaterial({
    color: 0xa2927c,
    map: tileTex(pbr.limestone?.diff, 2, 2),
    normalMap: tileTex(pbr.limestone?.nor, 2, 2),
    roughness: 0.72,
    metalness: 0.08,
  });
  // Detailed warm chandelier/curtain interior window material (replaces flat orange slabs!)
  const warmWindowMat = new THREE.MeshStandardMaterial({
    color: 0x322214,
    map: assets?.winTex || null,
    emissiveMap: assets?.winTex || null,
    emissive: new THREE.Color(0xffb85c),
    emissiveIntensity: 1.55,
    roughness: 0.16,
    metalness: 0.2,
  });
  // Real scanned Oxidized Copper PBR on the ribbed turquoise dome!
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: 0x2a7d73,
    map: tileTex(pbr.copper?.diff, 5, 3),
    normalMap: tileTex(pbr.copper?.nor, 5, 3),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: tileTex(pbr.copper?.rough, 5, 3),
    emissive: new THREE.Color(0x135950),
    emissiveIntensity: 1.15,
    roughness: 0.42,
    metalness: 0.62,
    clearcoat: 0.45,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x8f7248, roughness: 0.32, metalness: 0.88 });
  // Real scanned Slate Roof Tiles PBR on the mansard!
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x3b414c,
    map: tileTex(pbr.roof_slate?.diff, 4, 2),
    normalMap: tileTex(pbr.roof_slate?.nor, 4, 2),
    roughnessMap: tileTex(pbr.roof_slate?.rough, 4, 2),
    roughness: 0.72,
    metalness: 0.22,
  });

  // Real neoclassical GLB civic building wings flanking the Casino
  if (assets?.civic) {
    for (const sx of [-19, 19]) {
      const wing = assets.civic.scene.clone(true);
      wing.scale.multiplyScalar(0.95);
      wing.position.set(sx, 0, 0);
      g.add(wing);
    }
  }

  const main = new THREE.Mesh(new THREE.BoxGeometry(28, 20, 22), facadeMat);
  main.position.set(0, 10, -1);
  g.add(main);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(30, 1.3, 24), trimStoneMat);
  cornice.position.set(0, 20.4, -1);
  g.add(cornice);
  const mansard = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 19.5, 3.8, 4), roofMat);
  mansard.rotation.y = Math.PI / 4;
  mansard.position.set(0, 22.8, -1);
  g.add(mansard);

  // Grand entrance portico with 6 fluted Corinthian columns & detailed glowing arched French windows
  const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(20, 1.5, 7.5), trimStoneMat);
  porticoRoof.position.set(0, 12.6, 12.6);
  g.add(porticoRoof);
  const porticoSteps = new THREE.Mesh(new THREE.BoxGeometry(21.5, 1.0, 8.8), stoneMat);
  porticoSteps.position.set(0, 0.5, 13.0);
  g.add(porticoSteps);

  const colGeo = new THREE.CylinderGeometry(0.42, 0.48, 11.2, 16);
  const capGeo = new THREE.BoxGeometry(1.25, 0.65, 1.25);
  for (let i = 0; i < 6; i++) {
    const cx = -8.5 + i * 3.4;
    const col = new THREE.Mesh(colGeo, trimStoneMat);
    col.position.set(cx, 6.4, 15.6);
    g.add(col);
    const cap = new THREE.Mesh(capGeo, trimStoneMat);
    cap.position.set(cx, 11.9, 15.6);
    g.add(cap);
  }
  for (let i = -2; i <= 2; i++) {
    const arch = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.8, 0.4), warmWindowMat);
    arch.position.set(i * 3.6, 5.2, 10.2);
    g.add(arch);
  }

  // Sculpted Drum + Colonnade + Ribbed Patinated Oxidized Copper Dome
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 9.6, 6.4, 24), stoneMat);
  drum.position.set(0, 26.8, 1.5);
  g.add(drum);
  const drumRing = new THREE.Mesh(new THREE.TorusGeometry(9.1, 0.45, 10, 28), trimStoneMat);
  drumRing.rotation.x = Math.PI / 2;
  drumRing.position.set(0, 30.0, 1.5);
  g.add(drumRing);

  const drumColGeo = new THREE.CylinderGeometry(0.24, 0.28, 5.8, 10);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const w = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.2, 0.35), warmWindowMat);
    w.position.set(Math.sin(a) * 9.0, 26.9, 1.5 + Math.cos(a) * 9.0);
    w.rotation.y = a;
    g.add(w);
    const aCol = a + Math.PI / 12;
    const dc = new THREE.Mesh(drumColGeo, trimStoneMat);
    dc.position.set(Math.sin(aCol) * 9.35, 26.9, 1.5 + Math.cos(aCol) * 9.35);
    g.add(dc);
  }

  const domePts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = Math.cos(t * Math.PI * 0.5) * 9.0 * (1 + 0.08 * Math.sin(t * Math.PI));
    const y = Math.sin(t * Math.PI * 0.5) * 9.4;
    domePts.push(new THREE.Vector2(Math.max(0.2, r), y));
  }
  const dome = new THREE.Mesh(new THREE.LatheGeometry(domePts, 32), domeMat);
  dome.position.set(0, 30.0, 1.5);
  g.add(dome);

  for (let i = 0; i < 12; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(9.15, 0.14, 6, 16, Math.PI * 0.48), bronzeMat);
    rib.position.set(0, 30.0, 1.5);
    rib.rotation.y = (i / 12) * Math.PI * 2;
    g.add(rib);
  }

  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 3.8, 12), warmWindowMat);
  lantern.position.set(0, 40.6, 1.5);
  g.add(lantern);
  const cupolaCap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.2, 12), domeMat);
  cupolaCap.position.set(0, 44.0, 1.5);
  g.add(cupolaCap);

  // Classical stone garden urns + Riviera palms framing the grand forecourt!
  if (assets?.urn) {
    for (const sx of [-11.5, -5.5, 5.5, 11.5]) {
      const u = assets.urn.scene.clone(true);
      u.position.set(sx, 0, 17.5);
      g.add(u);
    }
  }
  if (assets?.treePalm) {
    for (const sx of [-16.5, 16.5]) {
      const palm = assets.treePalm.scene.clone(true);
      palm.position.set(sx, 0, 15.0);
      palm.scale.multiplyScalar(1.15);
      g.add(palm);
    }
  }

  const haloTex = createGlowTexture('rgba(255,190,105,0.48)', 'rgba(255,140,45,0.18)', 'rgba(0,0,0,0)');
  const tealTex = createGlowTexture('rgba(80,230,210,0.58)', 'rgba(40,180,165,0.18)', 'rgba(0,0,0,0)');
  const domeHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tealTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.44,
  }));
  domeHalo.position.set(0, 35.5, 1.5);
  domeHalo.scale.set(30, 20, 1);
  g.add(domeHalo);

  const warmHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.22,
  }));
  warmHalo.position.set(0, 11, 16);
  warmHalo.scale.set(42, 22, 1);
  g.add(warmHalo);

  return g;
}

/* ============================================================================
   Main 3D World Engine
   ============================================================================ */
export function createWorld3D(canvas, assets = null) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = false;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090706);
  scene.fog = new THREE.FogExp2(0x0b0807, 0.0052);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.15, 750);
  const reflCamera = new THREE.PerspectiveCamera(60, 1, 0.15, 750);

  // Real 360° European Night Street HDRI (`cobblestone_street_night_1k.hdr`) for photorealistic PBR IBL!
  const pmrem = new THREE.PMREMGenerator(renderer);
  if (assets?.nightHDR) {
    scene.environment = pmrem.fromEquirectangular(assets.nightHDR).texture;
    scene.environmentIntensity = 0.72;
  } else {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x07080d);
    scene.environment = pmrem.fromScene(envScene, 0.08).texture;
  }

  // Moody Midnight Riviera Lighting (balanced for real HDRI IBL + warm streetlamp speculars)
  const hemi = new THREE.HemisphereLight(0x3a4c66, 0x2b1d12, 0.36);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xffecd2, 0.56);
  moon.position.set(35, 65, 25);
  scene.add(moon);
  const rimLight = new THREE.DirectionalLight(0x4c7ba8, 0.28);
  rimLight.position.set(-45, 30, -35);
  scene.add(rimLight);

  // Height-Aware Coastal Night Sky Dome (warm Monte Carlo light-pollution horizon -> deep midnight sky)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(520, 28, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {},
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vPos;
        void main() {
          vec3 d = normalize(vPos);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 horizon = vec3(0.032, 0.016, 0.008);
          vec3 haze = vec3(0.012, 0.010, 0.014);
          vec3 zenith = vec3(0.0018, 0.0025, 0.005);
          vec3 col = mix(horizon, haze, smoothstep(0.0, 0.18, h));
          col = mix(col, zenith, smoothstep(0.16, 0.72, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  scene.add(sky);

  // Planar Reflection RenderTarget
  let reflRT = new THREE.WebGLRenderTarget(640, 360, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType,
  });

  // Shared textures & scanned Poly Haven CC0 wet-asphalt PBR material!
  const asphFallback = createAsphaltTextures();
  const wetRoadMat = createWetRoadMaterial(reflRT.texture, asphFallback.normalMap, asphFallback.puddleMap, assets?.pbr?.asphalt);
  const chevronTex = createChevronTexture();
  const lampGlowTex = createGlowTexture('rgba(255,235,180,1)', 'rgba(255,165,65,0.48)', 'rgba(255,100,15,0)');
  const volConeMat = createVolumetricConeMaterial();
  const volConeGeo = new THREE.ConeGeometry(3.4, 5.4, 16, 1, true);
  const rectAOMat = new THREE.MeshBasicMaterial({
    map: createRectAOTexture(), transparent: true, depthWrite: false, opacity: 0.82,
    polygonOffset: true, polygonOffsetFactor: -1,
  });
  const radialAOMat = new THREE.MeshBasicMaterial({
    map: createGlowTexture('rgba(0,0,0,0.92)', 'rgba(0,0,0,0.52)', 'rgba(0,0,0,0)'),
    transparent: true, depthWrite: false, opacity: 0.86,
    polygonOffset: true, polygonOffsetFactor: -1,
  });
  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);

  // Volumetric 3D Grass geometry & shader (shares uLamps uniform array with wetRoadMat!)
  const grassTuftGeo = createGrassTuftGeometry();
  const grassBladeMat = createVolumetricGrassMaterial(wetRoadMat.uniforms.uLamps.value);

  // Fallback architectural facade material for Casino central pavilion
  const cityFacadeMats = [0].map(i => {
    const f = createFacadeSet(i, false);
    return new THREE.MeshStandardMaterial({
      map: f.map, emissiveMap: f.emissiveMap, emissive: new THREE.Color(0xffb454),
      emissiveIntensity: 1.0, roughness: 0.78, metalness: 0.06,
    });
  });

  // Hardware 4x MSAA HDR Post-Processing Composer (crisp antialiasing before Bloom & 14-tap Speed Blur!)
  const composerRT = new THREE.WebGLRenderTarget(1280, 720, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, composerRT);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.42, 0.56, 1.15);
  composer.addPass(bloomPass);
  const cinemaPass = new ShaderPass(ArcadeCinemaShader);
  composer.addPass(cinemaPass);

  // Scene hierarchy groups
  const worldGroup = new THREE.Group();
  const roadSurfaceGroup = new THREE.Group();
  const aoGroup = new THREE.Group();
  const grassGroup = new THREE.Group();
  const guideGroup = new THREE.Group();
  const trafficGroup = new THREE.Group();
  scene.add(worldGroup);
  scene.add(roadSurfaceGroup);
  scene.add(aoGroup);
  scene.add(grassGroup);
  scene.add(guideGroup);
  scene.add(trafficGroup);

  // Hero Ferrari 458 Italia GLB
  const hero = createHeroCar(assets);
  scene.add(hero.root);
  scene.add(hero.sprayPts);

  // Atmospheric falling rain streaks
  const RAIN_N = 520;
  const rainPos = new Float32Array(RAIN_N * 6);
  const rainSeeds = [];
  for (let i = 0; i < RAIN_N; i++) {
    rainSeeds.push({
      x: (Math.random() - 0.5) * 48,
      y: Math.random() * 18,
      z: (Math.random() - 0.5) * 48,
      sp: 15 + Math.random() * 9,
    });
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMesh = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({ color: 0xffebd0, transparent: true, opacity: 0.14, depthWrite: false })
  );
  rainMesh.frustumCulled = false;
  scene.add(rainMesh);

  // Subtle drifting coastal night mist sprites floating low over the boulevard
  const MIST_N = 28;
  const mistTex = createGlowTexture('rgba(255,205,155,0.16)', 'rgba(180,155,140,0.06)', 'rgba(0,0,0,0)');
  const mistGroup = new THREE.Group();
  const mistSprites = [];
  for (let i = 0; i < MIST_N; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: mistTex, transparent: true, depthWrite: false, opacity: 0.22,
    }));
    const sc = 9 + Math.random() * 14;
    sp.scale.set(sc, sc * 0.42, 1);
    const seed = {
      ox: (Math.random() - 0.5) * 58,
      oz: (Math.random() - 0.5) * 95 - 18,
      oy: 1.2 + Math.random() * 2.4,
      drift: (Math.random() - 0.5) * 0.8,
      ph: Math.random() * 6.28,
    };
    mistGroup.add(sp);
    mistSprites.push({ sp, seed });
  }
  scene.add(mistGroup);

  let lampPositions = [];
  let chevronMats = [];
  let trafficMeshes = [];
  let guideDynamic = [];

  const CAM_MODES = ['CHASE', 'LOW', 'OVERHEAD'];
  let camModeIdx = 0;
  const camPos = new THREE.Vector3(0, 3, 10);
  const camLook = new THREE.Vector3(0, 1, 0);
  let camYaw = 0, prevCamYaw = 0, smoothDist = 5.85, smoothHeight = 2.48, smoothLookAhead = 6.2, smoothAccel = 0;
  let camInited = false;
  let revCamBlend = 0;

  function clearGroup(grp) {
    while (grp.children.length) grp.children.pop();
  }

  /* Helper: place a soft ground-contact AO shadow decal */
  function addRectAO(cx, cz, w, d, y = 0.008, opacityScale = 1.0) {
    const m = new THREE.Mesh(unitPlaneGeo, rectAOMat);
    m.position.set(cx, y, cz);
    m.scale.set(w, 1, d);
    aoGroup.add(m);
  }
  function addRadialAO(cx, cz, radius, y = 0.009) {
    const m = new THREE.Mesh(unitPlaneGeo, radialAOMat);
    m.position.set(cx, y, cz);
    m.scale.set(radius * 2, 1, radius * 2);
    aoGroup.add(m);
  }

  /* Build Instanced Volumetric 3D Grass across lawns, parks, tree bases, foundations & highway verges! */
  function buildVolumetricGrass(scn, world, run) {
    clearGroup(grassGroup);

    // Collect grass/park rects and exclusion zones (asphalt, sidewalks, driveways, buildings, roads)
    const grassZones = [];
    const blockRects = [];
    const roadRibbons = [];
    const trees = [];
    const bldgs = [];
    const normRect = (r, pad = 0) => ({
      x0: Math.min(r.x, r.x + r.w) - pad,
      x1: Math.max(r.x, r.x + r.w) + pad,
      y0: Math.min(r.y, r.y + r.h) - pad,
      y1: Math.max(r.y, r.y + r.h) + pad,
    });

    for (const o of world) {
      if (o.t === 'rect') {
        if (o.kind === 'grass' || o.kind === 'park') grassZones.push(normRect(o, 0));
        else if (o.kind === 'asph' || o.kind === 'side') blockRects.push(normRect(o, 0.75));
      } else if (o.t === 'road') {
        roadRibbons.push(o);
      } else if (o.t === 'bldg') {
        bldgs.push(o);
        blockRects.push(normRect(o, 0.55));
      } else if (o.t === 'casino') {
        blockRects.push({ x0: o.x - 36, x1: o.x + 36, y0: o.y - 20, y1: o.y + 22 });
      } else if (o.t === 'tree') {
        trees.push(o);
      }
    }
    if (grassZones.length === 0) return;

    const ptSegDist2 = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      if (l2 < 1e-6) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
      const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
      const qx = ax + t * dx, qy = ay + t * dy;
      return (px - qx) * (px - qx) + (py - qy) * (py - qy);
    };

    const isClearOfRoads = (x, y) => {
      let inGrass = false;
      for (const z of grassZones) {
        if (x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1) { inGrass = true; break; }
      }
      if (!inGrass) return false;
      for (const b of blockRects) {
        if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return false;
      }
      for (const r of roadRibbons) {
        const hw = r.w * 0.5 + 0.85;
        const hw2 = hw * hw;
        const pts = r.pts;
        for (let i = 0; i < pts.length - 1; i++) {
          if (ptSegDist2(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) < hw2) return false;
        }
      }
      return true;
    };

    // Deterministic fast RNG for grass placement
    let gs = 918273;
    const rnd = () => ((gs = (Math.imul(gs, 1664525) + 1013904223) >>> 0) / 4294967296);

    const pts = [];
    const MAX_TUFTS = 11500;
    const tryAdd = (x, y, scMin = 0.85, scMax = 1.45) => {
      if (pts.length >= MAX_TUFTS) return;
      if (!isClearOfRoads(x, y)) return;
      pts.push({ x, y, sc: scMin + rnd() * (scMax - scMin), rot: rnd() * Math.PI * 2 });
    };

    // 1. Lush dense tufts tucked right around tree trunks & roots (breaks hard trunk-ground seam!)
    for (const tr of trees) {
      if (pts.length > MAX_TUFTS * 0.28) break;
      for (let k = 0; k < 10; k++) {
        const a = rnd() * Math.PI * 2;
        const r = 0.25 + rnd() * 1.65;
        tryAdd(tr.x + Math.cos(a) * r, tr.y + Math.sin(a) * r, 0.9, 1.55);
      }
    }

    // 2. Dense foundation grass along house/building perimeters on lawns
    for (const b of bldgs) {
      if (pts.length > MAX_TUFTS * 0.42) break;
      for (let k = 0; k < 12; k++) {
        const side = k & 3;
        const px = side < 2 ? (b.x + rnd() * b.w) : (side === 2 ? b.x - 0.4 - rnd() * 1.1 : b.x + b.w + 0.4 + rnd() * 1.1);
        const py = side >= 2 ? (b.y + rnd() * b.h) : (side === 0 ? b.y - 0.4 - rnd() * 1.1 : b.y + b.h + 0.4 + rnd() * 1.1);
        tryAdd(px, py, 0.85, 1.45);
      }
    }

    // 3. Dense continuous meadow carpet along the scenario's RAIL path verges & lawns!
    const P = run.legs[0];
    const pSpan = Math.max(10, P.L);
    const corridorSamples = Math.min(9500, MAX_TUFTS - pts.length);
    for (let i = 0; i < corridorSamples * 2 && pts.length < MAX_TUFTS; i++) {
      const p = P.pmin + rnd() * (pSpan + 55);
      const q = RAIL.at(P, clamp(p, P.pmin, P.pmax));
      const side = rnd() < 0.5 ? -1 : 1;
      const dist = 2.6 + Math.pow(rnd(), 1.65) * 28.0;
      const gx = q.x + Math.sin(q.h) * side * dist + (rnd() - 0.5) * 3.0;
      const gy = q.y - Math.cos(q.h) * side * dist + (rnd() - 0.5) * 3.0;
      tryAdd(gx, gy, 0.85, 1.55);
    }

    if (pts.length === 0) return;

    const mesh = new THREE.InstancedMesh(grassTuftGeo, grassBladeMat, pts.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      dummy.position.set(pt.x, -0.028, pt.y);
      dummy.rotation.set(0, pt.rot, 0);
      dummy.scale.set(pt.sc, pt.sc * (0.85 + (i % 5) * 0.08), pt.sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    grassGroup.add(mesh);
  }

  /* ---------------- Build 3D Scenario World ---------------- */
  function loadScenario(scn, world, traffic, run) {
    clearGroup(worldGroup);
    clearGroup(roadSurfaceGroup);
    clearGroup(aoGroup);
    clearGroup(grassGroup);
    clearGroup(guideGroup);
    clearGroup(trafficGroup);
    lampPositions = [];
    chevronMats = [];
    trafficMeshes = [];
    guideDynamic = [];
    camInited = false;

    // REAL Scanned Poly Haven CC0 World-Tiled PBR Materials for sidewalks, grass, curbs & barriers!
    const pbr = assets?.pbr || {};
    const sideMat = makeWorldTiledPBR(pbr.sidewalk, {
      scale: 0.42, color: 0x45403b, roughness: 0.72, metalness: 0.05, normalScale: 0.95, side: THREE.DoubleSide,
    });
    const grassMat = makeWorldTiledPBR(pbr.grass, {
      scale: 0.25, color: 0x2a3326, roughness: 0.92, metalness: 0.0, normalScale: 1.1,
    });
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x090808, roughness: 0.92, metalness: 0.04 });

    // Worn-painted road markings (modulated with asphalt roughness so they look genuinely painted onto tarmac!)
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xe6ad2e, roughnessMap: pbr.asphalt?.rough || null, roughness: 0.52, metalness: 0.05,
      transparent: true, opacity: 0.84, depthWrite: false, side: THREE.DoubleSide,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xd4cec0, roughnessMap: pbr.asphalt?.rough || null, roughness: 0.56, metalness: 0.05,
      transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide,
    });
    const curbMat = makeWorldTiledPBR(pbr.limestone, {
      scale: 0.5, color: 0x6c655c, roughness: 0.65, side: THREE.DoubleSide,
    });
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x6b6d72, map: pbr.plaster?.diff || null, normalMap: pbr.plaster?.nor || null,
      roughnessMap: pbr.plaster?.rough || null, roughness: 0.78, metalness: 0.15,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.36, metalness: 0.82 });
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.9, 2.15, 1.2) });
    const hedgeMat = new THREE.MeshStandardMaterial({
      color: 0x162415, map: pbr.grass?.diff || null, normalMap: pbr.grass?.nor || null, roughness: 0.86,
    });

    const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), groundMat);
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.y = -0.06;
    roadSurfaceGroup.add(baseGround);

    const poleGeo = new THREE.CylinderGeometry(0.075, 0.13, 6.6, 10);
    const armGeo = new THREE.BoxGeometry(1.4, 0.08, 0.08);
    const globeGeo = new THREE.SphereGeometry(0.24, 10, 8);
    const hedgeGeo = new THREE.DodecahedronGeometry(0.85, 1);

    let bldgIdx = 0;
    for (const o of world) {
      if (o.t === 'rect') {
        const rw = Math.abs(o.w), rh = Math.abs(o.h);
        const cx = o.x + o.w / 2, cz = o.y + o.h / 2;
        if (o.kind === 'asph') {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), wetRoadMat);
          m.rotation.x = -Math.PI / 2;
          m.position.set(cx, 0.002, cz);
          roadSurfaceGroup.add(m);
        } else if (o.kind === 'side') {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), sideMat);
          m.rotation.x = -Math.PI / 2;
          m.position.set(cx, -0.014, cz);
          roadSurfaceGroup.add(m);
        } else if (o.kind === 'mark') {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), whiteMat);
          m.rotation.x = -Math.PI / 2;
          m.position.set(cx, 0.018, cz);
          roadSurfaceGroup.add(m);
        } else if (o.kind === 'grass' || o.kind === 'park') {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rh), grassMat);
          m.rotation.x = -Math.PI / 2;
          m.position.set(cx, -0.03, cz);
          roadSurfaceGroup.add(m);
        }
      } else if (o.t === 'road') {
        const isSide = o.c === '#77746d';
        const geo = buildRibbonGeo(o.pts, o.w, isSide ? -0.015 : 0.004, null);
        if (geo) roadSurfaceGroup.add(new THREE.Mesh(geo, isSide ? sideMat : wetRoadMat));
      } else if (o.t === 'line') {
        if (o.kind === 'barrier') {
          const p0 = o.pts[0], p1 = o.pts[o.pts.length - 1];
          const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.90, len), barrierMat);
          wall.position.set((p0[0] + p1[0]) / 2, 0.45, (p0[1] + p1[1]) / 2);
          worldGroup.add(wall);
        } else {
          const mat = o.c === '#e0b33c' ? yellowMat : o.c === '#a29e94' ? curbMat : whiteMat;
          const geo = buildRibbonGeo(o.pts, o.w * 1.15, 0.016, o.dash || null);
          if (geo) roadSurfaceGroup.add(new THREE.Mesh(geo, mat));
        }
      } else if (o.t === 'zebra') {
        if (o.v) {
          for (let x = o.x; x < o.x + o.w - 0.3; x += 1.1) {
            const s = new THREE.Mesh(new THREE.PlaneGeometry(0.55, o.h), whiteMat);
            s.rotation.x = -Math.PI / 2;
            s.position.set(x + 0.275, 0.017, o.y + o.h / 2);
            roadSurfaceGroup.add(s);
          }
        } else {
          for (let y = o.y; y < o.y + o.h - 0.3; y += 1.1) {
            const s = new THREE.Mesh(new THREE.PlaneGeometry(o.w, 0.55), whiteMat);
            s.rotation.x = -Math.PI / 2;
            s.position.set(o.x + o.w / 2, 0.017, y + 0.275);
            roadSurfaceGroup.add(s);
          }
        }
      } else if (o.t === 'bldg') {
        const cx = o.x + o.w / 2, cz = o.y + o.h / 2;
        const h = o.z * 0.92;
        const pool = o.house ? (assets?.houses || []) : (assets?.buildings || []);
        if (pool.length > 0) {
          const entry = pool[(bldgIdx++) % pool.length];
          const inst = entry.scene.clone(true);
          const bs = entry.size;
          const faceRight = cx < 0;
          const rotY = o.house ? (faceRight ? Math.PI / 2 : -Math.PI / 2) : ((bldgIdx & 1) ? 0 : Math.PI / 2);
          inst.rotation.y = rotY;
          const swapXZ = Math.abs(Math.sin(rotY)) > 0.7;
          const refW = swapXZ ? bs.z : bs.x;
          const refD = swapXZ ? bs.x : bs.z;
          const sx = clamp(o.w / Math.max(refW, 1), 0.55, 2.4);
          const sz = clamp(o.h / Math.max(refD, 1), 0.55, 2.4);
          const sy = clamp(h / Math.max(bs.y, 1), 0.72, 1.55);
          inst.scale.set(
            inst.scale.x * (swapXZ ? sz : sx),
            inst.scale.y * sy,
            inst.scale.z * (swapXZ ? sx : sz)
          );
          inst.position.set(cx, 0, cz);
          worldGroup.add(inst);
          // Ground-contact AO shadow skirt bleeding softly around the entire building footprint!
          addRectAO(cx, cz, o.w + 3.0, o.h + 3.0, 0.007);
        }
      } else if (o.t === 'casino') {
        const cas = buildCasinoLandmark(cityFacadeMats[0], assets);
        cas.position.set(o.x, 0, o.y);
        cas.rotation.y = o.h || 0;
        worldGroup.add(cas);
        addRectAO(o.x, o.y + 4, 62, 34, 0.007);
      } else if (o.t === 'lamp') {
        const lg = new THREE.Group();
        lg.position.set(o.x, 0, o.y);
        if (o.highway) {
          const h = 8.8;
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.scale.y = h / 6.6;
          pole.position.y = h / 2;
          lg.add(pole);
          const arm = new THREE.Mesh(armGeo, poleMat);
          arm.scale.x = 2.6;
          arm.position.y = h - 0.1;
          lg.add(arm);
          for (const sx of [-1.5, 1.5]) {
            const g1 = new THREE.Mesh(globeGeo, lampBulbMat);
            g1.position.set(sx, h - 0.25, 0);
            lg.add(g1);
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({
              map: lampGlowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.75,
            }));
            sp.position.set(sx, h - 0.25, 0);
            sp.scale.set(4.6, 4.6, 1);
            lg.add(sp);
            const cone = new THREE.Mesh(volConeGeo, volConeMat);
            cone.scale.set(1.4, 1.5, 1.4);
            cone.position.set(sx, h - 4.2, 0);
            lg.add(cone);
          }
          lampPositions.push(new THREE.Vector3(o.x, h - 0.3, o.y));
          addRadialAO(o.x, o.y, 1.1, 0.01);
        } else if (assets?.streetLamp) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.125, 4.95, 10), poleMat);
          post.position.y = 2.475;
          lg.add(post);
          const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, 0.42, 10), poleMat);
          collar.position.y = 0.21;
          lg.add(collar);
          const lampInst = assets.streetLamp.scene.clone(true);
          lampInst.position.set(0, 4.42, 0);
          lampInst.rotation.y = (o.side > 0 ? Math.PI : 0);
          lg.add(lampInst);
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({
            map: lampGlowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.76,
          }));
          sp.position.set(0, 5.55, 0);
          sp.scale.set(3.8, 3.8, 1);
          lg.add(sp);
          // Volumetric warm mist cone under each boulevard streetlamp!
          const cone = new THREE.Mesh(volConeGeo, volConeMat);
          cone.position.set(0, 2.8, 0);
          lg.add(cone);
          lampPositions.push(new THREE.Vector3(o.x, 5.6, o.y));
          addRadialAO(o.x, o.y, 0.95, 0.01);
          if (assets?.bollard) {
            const bol = assets.bollard.scene.clone(true);
            bol.position.set(0, 0, 5.2);
            lg.add(bol);
            addRadialAO(o.x, o.y + 5.2, 0.65, 0.01);
          }
        }
        worldGroup.add(lg);
      } else if (o.t === 'chevronBoard') {
        const bg = new THREE.Group();
        bg.position.set(o.x, 0, o.y);
        bg.rotation.y = -o.h - Math.PI / 2;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 6), poleMat);
        post.position.y = 0.95;
        bg.add(post);
        const cMat = new THREE.MeshStandardMaterial({
          map: chevronTex, emissiveMap: chevronTex,
          emissive: new THREE.Color(0xfff1d6), emissiveIntensity: 2.2, roughness: 0.25,
        });
        chevronMats.push({ mat: cMat, phase: chevronMats.length * 0.45 });
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 0.12), cMat);
        board.position.y = 1.65;
        if (o.side < 0) board.scale.x = -1;
        bg.add(board);
        worldGroup.add(bg);
        addRadialAO(o.x, o.y, 0.85, 0.01);
      } else if (o.t === 'tree') {
        const tPool = assets?.trees || [];
        if (tPool.length > 0) {
          const idx = Math.abs(Math.round(o.x * 7 + o.y * 13));
          const usePalm = o.blvd ? (idx % 3 === 0) : (idx % 4 === 0);
          const entry = (usePalm && assets.treePalm) ? assets.treePalm : (assets.treeOak || tPool[0]);
          const inst = entry.scene.clone(true);
          const sc = clamp(o.r / 2.4, 0.78, 1.48);
          inst.scale.multiplyScalar(sc);
          inst.rotation.y = (idx * 1.618) % (Math.PI * 2);
          inst.position.set(o.x, 0, o.y);
          worldGroup.add(inst);
          // Two-layer ground-contact AO shadow under every tree (wide canopy shadow + deep root collar AO!)
          addRadialAO(o.x, o.y, o.r * 1.45, 0.008);
          addRadialAO(o.x, o.y, 1.15, 0.010);
          if (!o.blvd && (idx % 2 === 0)) {
            const bx = o.x + Math.cos(idx) * 1.2, bz = o.y + Math.sin(idx) * 1.2;
            const bush = new THREE.Mesh(hedgeGeo, hedgeMat);
            bush.scale.set(1.2, 0.72, 1.2);
            bush.position.set(bx, 0.45, bz);
            worldGroup.add(bush);
            addRadialAO(bx, bz, 1.35, 0.009);
          }
        }
      } else if (o.t === 'car') {
        const cm = createTrafficCar(o.c, false, assets);
        cm.position.set(o.x, 0, o.y);
        cm.rotation.y = -o.h - Math.PI / 2;
        worldGroup.add(cm);
      } else if (o.t === 'sign') {
        const sg = new THREE.Group();
        sg.position.set(o.x, 0, o.y);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), poleMat);
        post.position.y = 1.6;
        sg.add(post);
        const tex = createSignTexture(o.kind, o.n);
        const sMat = new THREE.MeshStandardMaterial({
          map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.85, transparent: true, alphaTest: 0.2, roughness: 0.3,
        });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), sMat);
        face.position.set(0, 3.05, 0.05);
        sg.add(face);
        const back = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), poleMat);
        back.position.set(0, 3.05, -0.02);
        back.rotation.y = Math.PI;
        sg.add(back);
        worldGroup.add(sg);
      }
    }

    for (const c of traffic) {
      const m = createTrafficCar(c.c, true, assets);
      trafficGroup.add(m);
      trafficMeshes.push({ data: c, mesh: m });
    }

    // Add realistic far-curb stone balustrade wall on Exit T-intersection so overshoot bumps cleanly!
    if (scn.id === 'exit') {
      const P0 = scn.nom[0].P;
      const end = RAIL.at(P0, P0.L);
      const curbZ = end.y - 17.6;
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(28, 0.95, 0.55), barrierMat);
      parapet.position.set(end.x, 0.475, curbZ);
      worldGroup.add(parapet);
      addRectAO(end.x, curbZ, 29, 2.2, 0.008);
    }

    // Build instanced volumetric 3D grass across lawns, parks, tree bases & verges!
    buildVolumetricGrass(scn, world, run);
    buildGuides(scn, run);
  }

  function buildGuides(scn) {
    clearGroup(guideGroup);
    guideDynamic = [];

    for (let k = 0; k < scn.legs.length; k++) {
      const sp = scn.legs[k];
      if (sp.end === 'loop') continue;
      const Pk = scn.nom[k].P;
      const q = RAIL.at(Pk, Pk.L);
      const grp = new THREE.Group();
      grp.position.set(q.x, 0.03, q.y);
      grp.rotation.y = -q.h - Math.PI / 2;

      if (sp.end === 'stop' || sp.end === 'turn') {
        const fillMat = new THREE.MeshBasicMaterial({
          color: 0x52e088, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
        });
        const box = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 4.65), fillMat);
        box.rotation.x = -Math.PI / 2;
        grp.add(box);

        const edgeMat = new THREE.MeshBasicMaterial({ color: 0x72f59d, transparent: true, opacity: 0.85 });
        for (const sx of [-1.12, 1.12]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 4.65), edgeMat);
          bar.position.set(sx, 0.02, 0);
          grp.add(bar);
        }
        for (const sz of [-2.32, 2.32]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.04, 0.08), edgeMat);
          bar.position.set(0, 0.02, sz);
          grp.add(bar);
        }
        for (const sx of [-1.12, 1.12]) for (const sz of [-2.32, 2.32]) {
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.05, 1.25, 8),
            new THREE.MeshBasicMaterial({ color: 0x72f59d, transparent: true, opacity: 0.35, depthWrite: false })
          );
          beam.position.set(sx, 0.62, sz);
          grp.add(beam);
        }
        guideGroup.add(grp);
        guideDynamic.push({ leg: k, grp, fillMat, edgeMat, kind: sp.end });
      } else if (sp.end === 'line') {
        const tileGeo = new THREE.PlaneGeometry(0.75, 0.75);
        const wM = new THREE.MeshBasicMaterial({ color: 0xf4f4f0 });
        const bM = new THREE.MeshBasicMaterial({ color: 0x161618 });
        for (let i = -4; i < 4; i++) for (let j = 0; j < 2; j++) {
          const t = new THREE.Mesh(tileGeo, (i + j) % 2 ? wM : bM);
          t.rotation.x = -Math.PI / 2;
          t.position.set((i + 0.5) * 0.75, 0.01, -2.15 - j * 0.75);
          grp.add(t);
        }
        const pyMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.75 });
        for (const sx of [-3.6, 3.6]) {
          const py = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.8, 0.22), pyMat);
          py.position.set(sx, 2.4, -2.5);
          grp.add(py);
        }
        const bar = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.24, 0.24), pyMat);
        bar.position.set(0, 4.7, -2.5);
        grp.add(bar);
        guideGroup.add(grp);
        guideDynamic.push({ leg: k, grp, kind: 'line' });
      }
    }

    for (const ch of scn.checks || []) {
      const ps = ch.type === 'min' ? [ch.p] : [ch.p0, ch.p1];
      for (const p of ps) {
        const q = RAIL.at(scn.nom[0].P, p);
        const gMat = new THREE.MeshBasicMaterial({ color: 0xf0a03c, transparent: true, opacity: 0.7 });
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 0.35), gMat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(q.x, 0.025, q.y);
        strip.rotation.z = q.h + Math.PI / 2;
        guideGroup.add(strip);
        guideDynamic.push({ check: ch, mat: gMat, kind: 'check' });
      }
    }
  }

  /* ---------------- Resize ---------------- */
  function resize(w, h) {
    const W = Math.max(1, Math.floor(w));
    const H = Math.max(1, Math.floor(h));
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    bloomPass.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    reflCamera.aspect = W / H;
    reflCamera.updateProjectionMatrix();

    const rw = Math.max(256, Math.floor(W * 0.5));
    const rh = Math.max(144, Math.floor(H * 0.5));
    reflRT.setSize(rw, rh);
  }

  function cycleCamera() {
    camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
    return CAM_MODES[camModeIdx];
  }

  /* ---------------- Frame Render ---------------- */
  const tmpDir = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const reflMatrix = new THREE.Matrix4();

  function render(s, run, traffic, dt, shakeAmt, timeSec) {
    const q = RUN.pose(run);
    const P = run.legs[run.k];
    const curv = RAIL.curvatureAt(P, run.p);

    hero.update(s, q, curv, dt, shakeAmt);

    for (const tm of trafficMeshes) {
      const c = tm.data;
      if (c.lane) {
        tm.mesh.position.set(c.x, 0, c.y);
        tm.mesh.rotation.y = -(c.lane.dir > 0 ? -Math.PI / 2 : Math.PI / 2) - Math.PI / 2;
      } else {
        const L0 = run.legs[0], p = RAIL.at(L0, c.p), off = c.loop.off;
        tm.mesh.position.set(p.x + Math.sin(p.h) * off, 0, p.y - Math.cos(p.h) * off);
        tm.mesh.rotation.y = -(p.h + (c.v < 0 ? Math.PI : 0)) - Math.PI / 2;
      }
    }

    for (const ch of chevronMats) {
      const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5.5 - ch.phase);
      ch.mat.emissiveIntensity = 1.1 + pulse * 2.2;
    }

    for (const gd of guideDynamic) {
      if (gd.kind === 'stop' || gd.kind === 'turn') {
        const active = gd.leg === run.k, future = gd.leg > run.k;
        gd.grp.visible = active || future;
        const p = active ? (0.65 + 0.35 * Math.sin(timeSec * 5.0)) : 0.25;
        gd.fillMat.opacity = active ? 0.14 * p : 0.05;
        gd.edgeMat.opacity = active ? 0.9 * p : 0.25;
      } else if (gd.kind === 'check') {
        gd.mat.color.setHex(run.flags[gd.check.fault] ? 0xf0504a : 0xf0a03c);
      }
    }

    // Dynamic Arcade Camera — anchored in car-local frame (zero dt-dependent forward/back jitter at high speed!)
    const sp = Math.abs(s.v);
    const carYaw = -q.h - Math.PI / 2;
    const fwdX = Math.cos(q.h), fwdZ = Math.sin(q.h);
    const damp = (rate) => 1 - Math.exp(-rate * Math.max(dt, 0));

    const snapCam = !camInited;
    const mode = CAM_MODES[camModeIdx];
    const wantRev = s.gear === 'R' ? 1 : 0;

    let tgtDist = 5.85, tgtHeight = 2.48, tgtLookAhead = 6.2, lookY = 0.62, baseFov = 58;
    if (mode === 'LOW') {
      tgtDist = 4.65; tgtHeight = 1.65; tgtLookAhead = 9.0; lookY = 0.72; baseFov = 64;
    } else if (mode === 'OVERHEAD') {
      tgtDist = 10.5; tgtHeight = 11.5; tgtLookAhead = 3.0; lookY = 0.2; baseFov = 50;
    }

    // Smooth longitudinal acceleration pull-back / braking lean-in (purely from physics force, zero dt jitter)
    const rawAccel = clamp((s.FdAvg / 1465) - s.brake * 8.0 * Math.sign(s.v || 1), -10, 10);
    if (snapCam) {
      camYaw = carYaw;
      prevCamYaw = carYaw;
      revCamBlend = wantRev;
      smoothAccel = 0;
      const d0 = mode === 'CHASE' ? tgtDist + revCamBlend * 1.5 + clamp(sp * 0.022, 0, 0.75) : tgtDist;
      const h0 = mode === 'CHASE' ? tgtHeight + revCamBlend * 1.1 : tgtHeight;
      const la0 = mode === 'CHASE' ? tgtLookAhead * (1 - revCamBlend * 0.65) : tgtLookAhead;
      smoothDist = d0;
      smoothHeight = h0;
      smoothLookAhead = la0;
      camInited = true;
    } else {
      prevCamYaw = camYaw;
      let dy = carYaw - camYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      camYaw += dy * damp(6.5 + sp * 0.14);
      revCamBlend += (wantRev - revCamBlend) * damp(3.5);
      smoothAccel += (rawAccel - smoothAccel) * damp(5.5);

      const dTgt = mode === 'CHASE'
        ? tgtDist + revCamBlend * 1.5 + clamp(sp * 0.022, 0, 0.75) + clamp(smoothAccel * 0.045, -0.35, 0.45)
        : tgtDist;
      const hTgt = mode === 'CHASE' ? tgtHeight + revCamBlend * 1.1 : tgtHeight;
      const laTgt = mode === 'CHASE' ? tgtLookAhead * (1 - revCamBlend * 0.65) : tgtLookAhead;

      smoothDist += (dTgt - smoothDist) * damp(7.5);
      smoothHeight += (hTgt - smoothHeight) * damp(7.5);
      smoothLookAhead += (laTgt - smoothLookAhead) * damp(8.0);
    }

    let yawRate = snapCam ? 0 : (camYaw - prevCamYaw) / Math.max(dt, 0.008);
    if (Math.abs(yawRate) > 10) yawRate = 0;

    const cFwdX = -Math.sin(camYaw), cFwdZ = -Math.cos(camYaw);
    const sh = shakeAmt * 0.24;
    camPos.set(
      q.x - cFwdX * smoothDist + (sh ? (Math.random() - 0.5) * sh : 0),
      smoothHeight + (sh ? (Math.random() - 0.5) * sh * 0.6 : 0),
      q.y - cFwdZ * smoothDist + (sh ? (Math.random() - 0.5) * sh : 0)
    );
    camLook.set(
      q.x + cFwdX * smoothLookAhead,
      lookY,
      q.y + cFwdZ * smoothLookAhead
    );

    camera.position.copy(camPos);
    camera.lookAt(camLook);
    const tgtFov = baseFov + clamp(sp * 0.44, 0, 17);
    if (snapCam || Math.abs(camera.fov - tgtFov) > 0.05) {
      camera.fov = snapCam ? tgtFov : camera.fov + (tgtFov - camera.fov) * damp(5.5);
      camera.updateProjectionMatrix();
      reflCamera.fov = camera.fov;
      reflCamera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();

    sky.position.copy(camera.position);

    // Update falling rain streaks around car
    const rArr = rainGeo.attributes.position.array;
    for (let i = 0; i < RAIN_N; i++) {
      const rs = rainSeeds[i];
      rs.y -= rs.sp * dt;
      if (rs.y < 0) rs.y += 18;
      const wx = q.x + rs.x, wy = rs.y, wz = q.y + rs.z;
      const idx = i * 6;
      rArr[idx] = wx; rArr[idx + 1] = wy; rArr[idx + 2] = wz;
      rArr[idx + 3] = wx - fwdX * (0.08 + sp * 0.018);
      rArr[idx + 4] = wy - 0.58;
      rArr[idx + 5] = wz - fwdZ * (0.08 + sp * 0.018);
    }
    rainGeo.attributes.position.needsUpdate = true;

    // Update drifting night coastal mist around the street ahead
    for (const m of mistSprites) {
      const sd = m.seed;
      const driftX = Math.sin(timeSec * 0.25 + sd.ph) * 4.5 + sd.ox;
      m.sp.position.set(
        q.x + fwdX * (-sd.oz) - fwdZ * driftX,
        sd.oy + Math.sin(timeSec * 0.4 + sd.ph) * 0.35,
        q.y + fwdZ * (-sd.oz) + fwdX * driftX
      );
    }

    // Nearest 8 streetlamps for wet-asphalt specular streaks
    const uLamps = wetRoadMat.uniforms.uLamps.value;
    if (lampPositions.length > 0) {
      const scored = lampPositions.map(lp => {
        const dx = lp.x - q.x, dz = lp.z - q.y;
        return { lp, d2: dx * dx + dz * dz };
      });
      scored.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < MAX_SHADER_LAMPS; i++) {
        if (i < scored.length) uLamps[i].copy(scored[i].lp);
        else uLamps[i].set(0, -999, 0);
      }
    }

    wetRoadMat.uniforms.uTime.value = timeSec;
    wetRoadMat.uniforms.uCarPos.value.set(q.x, 0, q.y);
    wetRoadMat.uniforms.uCarFwd.value.set(fwdX, 0, fwdZ);
    wetRoadMat.uniforms.uBrakeAmt.value = clamp(s.brake * 2.5, 0, 1);
    wetRoadMat.uniforms.uRevAmt.value = s.gear === 'R' ? 1.0 : 0.0;

    // Sync volumetric 3D grass wind, headlight beam & brake glow uniforms
    grassBladeMat.uniforms.uTime.value = timeSec;
    grassBladeMat.uniforms.uCarPos.value.set(q.x, 0, q.y);
    grassBladeMat.uniforms.uCarFwd.value.set(fwdX, 0, fwdZ);
    grassBladeMat.uniforms.uBrakeAmt.value = clamp(s.brake * 2.5, 0, 1);

    // PASS 1: Real-time Planar Reflection Pass
    camera.getWorldDirection(tmpDir);
    tmpTarget.copy(camera.position).addScaledVector(tmpDir, 25);
    reflCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
    reflCamera.up.set(0, 1, 0);
    reflCamera.lookAt(tmpTarget.x, -tmpTarget.y, tmpTarget.z);
    reflCamera.updateMatrixWorld();
    reflMatrix.multiplyMatrices(reflCamera.projectionMatrix, reflCamera.matrixWorldInverse);
    wetRoadMat.uniforms.uReflMatrix.value.copy(reflMatrix);

    roadSurfaceGroup.visible = false;
    aoGroup.visible = false;
    grassGroup.visible = false;
    guideGroup.visible = false;
    rainMesh.visible = false;
    mistGroup.visible = false;
    renderer.setRenderTarget(reflRT);
    renderer.render(scene, reflCamera);
    renderer.setRenderTarget(null);
    roadSurfaceGroup.visible = true;
    aoGroup.visible = true;
    grassGroup.visible = true;
    guideGroup.visible = true;
    rainMesh.visible = true;
    mistGroup.visible = true;

    // PASS 2: 4x MSAA HDR Render -> UnrealBloom -> 14-Tap Velocity Speed Blur & Grade!
    cinemaPass.uniforms.uBlurStrength.value = clamp((sp - 3.5) / 25.0, 0, 1.0);
    cinemaPass.uniforms.uTurnVel.value = clamp(yawRate * 0.65, -1.2, 1.2);
    cinemaPass.uniforms.uShock.value = clamp(shakeAmt, 0, 1.0);
    cinemaPass.uniforms.uTime.value = timeSec;
    composer.render();
  }

  return { loadScenario, resize, render, cycleCamera, getCameraMode: () => CAM_MODES[camModeIdx] };
}
