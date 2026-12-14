# 1850s Maritime Dockyard Props & Harbor Scene

Ten stylized chunky hand-painted (*Sea of Thieves* style) 3D assets for an 1850s maritime harbor scene—including dockside props, a jib crane, Victorian waterfront warehouses, and coastal sailing vessels—built with a **quota-safe Nano Banana atlas pipeline** and exported as self-contained binary `.glb` (glTF 2.0) files.

## Included Assets (`assets/models/`)

| Asset | File | Key Features |
|---|---|---|
| **Wooden Cargo Crate** | `cargo_crate.glb` | Chunky beveled oak frame, recessed distressed anchor-stenciled panels, diagonal cross-braces, 8 riveted wrought-iron corner brackets |
| **Iron-Banded Oak Barrel** | `oak_barrel.glb` | Bulged oak staves (seam-aligned cylindrical wrap), recessed branded-anchor lid, 4 tapered riveted iron hoops, side bung |
| **Cast-Iron Mooring Bollard** | `mooring_bollard.glb` | Mushroom-capped cast-iron bollard, bolted square base plate, 4 chunky dock timber planks, coiled & trailing braided hemp rope |
| **Brass & Iron Oil Lantern** | `oil_lantern.glb` | Tarnished brass reservoir & vented cap, wrought-iron protective cage & wavy bail handle, glowing painterly rippled glass globe & inner flame |
| **Wooden Dock Sack Barrow** | `sack_barrow.glb` | Curved oak side handles, 4 arched cross-slats, forged iron shovel toe-plate, iron-rimmed spoked wooden wheels |
| **Timber Pulley & Cargo Hook** | `pulley_hook.glb` | Double-cheeked oval oak rigging block, grooved wooden sheave on brass axle pin, riveted iron strap, braided hemp hoist rope, forged iron hook |
| **Stacked Burlap Grain Sacks** | `grain_sacks.glb` | Three plump hand-tied woven burlap grain sacks cinched with braided hemp twine |
| **Dockside Timber Jib Crane** | `jib_crane.glb` | Tarred creosote-oak crane post & boom, bolted iron base collar, knee brace, riveted boom straps, coiled rope winch drum & brass-pinned crank |
| **1850s Harbor Warehouse** | `harbor_warehouse.glb` | Granite seawall plinth, weathered Victorian brick walls, overhanging blue-slate shingle roof, upper loft hoist beam, brick chimney, glowing windows |
| **1850s Merchant Sailing Ship** | `sailing_vessel.glb` | Sculpted Prussian-navy planked hull, timber deck & aft cabin with glowing stern windows, bowsprit, crow's nest, hemp rigging, billowing canvas sails |

## Pipeline

1. **Concept Art Style Bible**: `assets/concepts/dock_props_concept.jpg` generated via Nano Banana (`image-generator`) to establish unified chunky silhouettes, exaggerated bevels, brushwork weight, and maritime palette.
2. **Real Asset Textures**: 16 flat orthographic painterly PBR material sets (`weathered_timber`, `crate_panel`, `anchor_wood`, `barrel_staves`, `wrought_iron`, `hemp_rope`, `aged_brass`, `lantern_glass`, `pier_planks`, `crane_timber`, `burlap_sack`, `harbor_stone`, `victorian_brick`, `slate_roof`, `ship_hull`, `sail_cloth`) plus a 360° painterly sky & coastline horizon panorama (`harbor_sky_panorama.jpg`) — packed into 2×2 / 2-panel atlases to stay quota-friendly, sliced with derived Sobel normal & metallic-roughness maps via `tools/process_textures.ps1`.
3. **3D Mesh & GLB Export**: `tools/build_props.py` (pure Python 3 stdlib) constructs chunky chamfered 3D geometry with stylized vertex-color AO and edge highlights, and writes spec-compliant `.glb` binaries with embedded PBR textures.
4. **Interactive Showcase**: Open `index.html` over a local static server to inspect the full wharfside diorama, isolate any prop on the turntable, toggle wireframes/lighting presets, view the concept & texture sheets, or download any `.glb`.

## Regenerating Assets

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File dock1850s\tools\process_textures.ps1
python dock1850s\tools\build_props.py
```
