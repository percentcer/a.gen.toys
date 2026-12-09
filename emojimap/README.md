# emoji atlas

A scrollable, zoomable world map rendered entirely through emoji — powered by real OpenStreetMap vector data, Overpass street-level POIs, and live Open-Meteo weather.

## How it works

- **Enlarge → Break Apart / Collapse into Average Emoji:** As you zoom smoothly in, each emoji enlarges up to a threshold (`64%` toward the next zoom octave) before smoothly splitting into 4 quadrant emojis revealing finer real-world geography. Zooming back out reverses the motion, pulling the 4 child emojis together until they collapse into a single "average emoji" — all the way out to one planet Earth (`🌍`) at Level 0.
- **Real OpenStreetMap Data:** Streams real Mapbox Vector Tiles (`.pbf`) directly from [OpenFreeMap](https://openfreemap.org) (`z=0` to `z=14`, overzoomable to `z=20`) using a zero-dependency pure-JS Protobuf/MVT parser and Canvas2D additive-channel spatial rasterizer.
- **Deep Street-Level Overpass Enrichment:** Zooming into a neighborhood (`Level 16+`) automatically queries the Overpass API for real OSM tags (`cuisine`, `religion`, `amenity`, `shop`, `tourism`, `historic`, `leisure`) so individual sushi bars (`🍣`), cafes (`☕`), shrines (`⛩️`), mosques (`🕌`), parks (`🌳`), museums (`🏛️`), and bakeries (`🥐`) appear in place.
- **Live Global Weather:** Batches coordinates to [Open-Meteo](https://open-meteo.com) for real-time temperatures and weather conditions across the visible viewport.
- **Multi-Facet Regional Atlas & Lenses:** Switch between **Blend**, **Nature**, **Wildlife**, **Food**, **Culture**, and **Weather** lenses, search any place on Earth via Nominatim, or click any tile to inspect its real OSM landcover breakdown, live weather, parent average emoji, and 2×2 child breakdown.

## Tech

Zero build step. Static `index.html` + ES modules (`js/mvt.js`, `js/atlas.js`, `js/emoji.js`, `js/data.js`, `js/renderer.js`, `js/main.js`) + `css/style.css`. Pre-rendered emoji bitmap sprite cache for silky 60fps panning and zooming.
