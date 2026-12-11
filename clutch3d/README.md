# Clutch 3D

A high-octane, photorealistic midnight arcade racer follow-up to [clutch](../clutch/) that retains 100% of its sober manual-transmission simulation and everyday driving scenarios.

## Sober Gameplay Retained

- **Drivetrain:** Exact 2008–12 US Honda Accord 2.4 (`K24Z2` engine, `88E5` 5-speed transaxle) simulation at 500 Hz — torque curve, flywheel inertia, idle anti-stall controller, stalling below 380 rpm, auto-crank starter & bump-starting, progressive clutch bite zone with stick–slip friction & heat glow, two-shaft gearbox with synchromesh or crash-box double-declutching, rev-matched clutchless shifts, and jerk/lurch detection.
- **Scenarios:** Launch, Parallel, 3-Point, Merge, Exit, and Free — steering on rails, fault counters (`Stall`, `Jerk`, `Grind`, `Bump`, `Slow`, `Fast`, `Line`), and clean-run tracking.
- **Controls:**
  - `Q` Clutch, `W` Brake, `E` Gas (or drag pedals with mouse / multi-touch; clutch bite-zone wedge drawn beside the pedal)
  - Arrow keys `↑ ↓ ← →` for the H-pattern shifter (hold `↑`/`↓` to carry through neutral; or drag knob / click a gear directly)
  - `1`–`6` Scenarios · `S` Synchro / Crash Box · `C` Drivetrain Cutaway X-Ray · `V` Camera (`CHASE` / `LOW` / `OVERHEAD`) · `R` Restart · `M` Audio

## Photorealistic Midnight Presentation

- **Open-Licensed 3D Models & Scanned PBR Packs** (see [`assets/ATTRIBUTION.md`](assets/ATTRIBUTION.md)): Draco-compressed Ferrari 458 Italia hero car in glossy Pearl White clearcoat (Three.js), rigged traffic sedans/SUVs/hatchbacks, arched European colonnade buildings, suburban houses, oak & Riviera palm trees, bollards & urns (3DStreet), plus Poly Haven CC0 cast-iron streetlamps, 7 scanned 1K PBR material sets (`asphalt_04`, `cobblestone_02`, `large_sandstone_blocks_01`, `clay_plaster`, `grey_roof_tiles`, `green_metal_rust`, `forest_leaves_02`), and a 360° European night street HDRI (`cobblestone_street_night_1k.hdr`)
- Real-time planar wet-asphalt reflections modulated by scanned asphalt roughness/normals, macro rain puddles, and Schlick Fresnel
- Volumetric streetlamp light cones, drifting coastal night mist, falling rain streaks, instanced volumetric 3D grass tufts with wind sway, and ground-contact / vertical base AO shadows
- Hardware 4× MSAA HDR post-processing pipeline with `UnrealBloomPass`, 14-tap velocity-directional motion blur, car-frame chase camera, and fade-to-black stage transitions
- Midnight Collective arcade HUD: condensed amber telemetry, dual-needle tachometer with neutral rev-match ghost windows, night minimap, composure arc, toggleable 88E5 cutaway X-ray, and live sober spectator chat
