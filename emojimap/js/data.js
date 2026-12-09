// Real-data quadtree manager:
// - OpenFreeMap OSM Vector Tiles (MVT PBF z=0..14)
// - Live Overpass API deep-zoom POI/cuisine/religion enricher (z>=16)
// - Live Open-Meteo batch weather fetcher
// - Nominatim geocoding search
// - Hierarchical bottom-up averaging & instant zero-blank fallback

import { parseMvt, sampleMvtToGrid } from './mvt.js';
import { fallbackIsLand } from './atlas.js';
import { resolveCellEmoji, averageRawCells } from './emoji.js';

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 20;
const MVT_MAX_ZOOM = 14;
const TILE_GRID_OFFSET = 4; // Each MVT tile at tz covers 2^4 = 16x16 emoji cells at z = tz + 4

// ---- Web Mercator projection helpers ----
export function latLonToWorld(lat, lon) {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const x = (lon + 180) / 360;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return [x, Math.max(0, Math.min(1, y))];
}

export function worldToLatLon(wx, wy) {
  const wrappedX = ((wx % 1) + 1) % 1;
  const lon = wrappedX * 360 - 180;
  const clampedY = Math.max(0, Math.min(1, wy));
  const n = Math.PI - 2 * Math.PI * clampedY;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lon };
}

export function cellToLatLon(z, x, y) {
  const n = Math.pow(2, z);
  const wx = (x + 0.5) / n;
  const wy = (y + 0.5) / n;
  return worldToLatLon(wx, wy);
}

export function wrapX(x, z) {
  const n = Math.pow(2, z);
  return ((x % n) + n) % n;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export class WorldDataManager {
  constructor(onDataUpdated) {
    this.onDataUpdated = onDataUpdated || (() => {});

    // OpenFreeMap tile URL template (auto-discovered via TileJSON 3.0)
    this.tileTemplate = 'https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf';
    this.tileJsonReady = false;

    // Parsed MVT tile cache: key `${tz}/${tx}/${ty}` -> { status, layers, grids: Map<S, CellRaw[]> }
    this.mvtCache = new Map();
    this.inFlightMvt = 0;
    this.mvtQueue = [];
    this.maxConcurrentMvt = 8;

    // Low-zoom averaged pyramid derived from 0/0/0.pbf (z=0..3)
    this.lowZoomGrids = new Map();

    // Resolved emoji cell cache: key `${lens}|${z}|${x}|${y}` -> ResolvedCell
    this.emojiCache = new Map();

    // Overpass POI cache: cellKey `${z}|${x}|${y}` -> Poi[]
    this.overpassByCell = new Map();
    this.overpassFetchedBoxes = [];
    this.overpassInFlight = false;
    this.overpassEndpointIdx = 0;
    this.overpassCount = 0;

    // Live Open-Meteo weather cache: key `${latBucket},${lonBucket}` -> { tempC, code, windKmh, isDay, ts }
    this.weatherCache = new Map();
    this.weatherInFlight = false;
    this.weatherCount = 0;

    // Telemetry for HUD status pill
    this.stats = {
      mvtLoaded: 0,
      mvtPending: 0,
      overpassPois: 0,
      weatherSamples: 0,
      online: true,
    };

    this._initTileJson();
  }

  async _initTileJson() {
    try {
      const res = await fetch('https://tiles.openfreemap.org/planet', { mode: 'cors' });
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.tiles) && json.tiles[0]) {
          this.tileTemplate = json.tiles[0];
        }
      }
    } catch {
      // Fallback to default template
    } finally {
      this.tileJsonReady = true;
      // Always preload z=0 globe tile immediately for instant exact coastlines!
      this.requestMvtTile(0, 0, 0, true);
      // Preload z=1 (4 tiles) so world view is super crisp immediately
      for (let x = 0; x < 2; x++) {
        for (let y = 0; y < 2; y++) {
          this.requestMvtTile(1, x, y, false);
        }
      }
    }
  }

  _mvtKey(tz, tx, ty) {
    return `${tz}/${tx}/${ty}`;
  }

  requestMvtTile(tz, tx, ty, priority = false) {
    const n = 1 << tz;
    if (ty < 0 || ty >= n) return;
    tx = ((tx % n) + n) % n;
    const key = this._mvtKey(tz, tx, ty);
    if (this.mvtCache.has(key)) return;

    // Evict oldest tiles if cache grows large
    if (this.mvtCache.size > 260) {
      const iter = this.mvtCache.keys();
      for (let i = 0; i < 40; i++) {
        const k = iter.next().value;
        if (k && !k.startsWith('0/') && !k.startsWith('1/')) {
          this.mvtCache.delete(k);
        }
      }
    }

    const entry = { status: 'queued', tz, tx, ty, layers: null, grids: new Map(), empty: false };
    this.mvtCache.set(key, entry);
    if (priority) this.mvtQueue.unshift(entry);
    else this.mvtQueue.push(entry);
    this.stats.mvtPending = this.mvtQueue.length + this.inFlightMvt;
    this._pumpMvtQueue();
  }

  _pumpMvtQueue() {
    while (this.inFlightMvt < this.maxConcurrentMvt && this.mvtQueue.length > 0) {
      const entry = this.mvtQueue.shift();
      if (!entry || entry.status !== 'queued') continue;
      entry.status = 'loading';
      this.inFlightMvt++;
      this._fetchMvtEntry(entry);
    }
    this.stats.mvtPending = this.mvtQueue.length + this.inFlightMvt;
  }

  async _fetchMvtEntry(entry) {
    const { tz, tx, ty } = entry;
    const url = this.tileTemplate
      .replace('{z}', String(tz))
      .replace('{x}', String(tx))
      .replace('{y}', String(ty));

    try {
      const res = await fetch(url, { mode: 'cors' });
      if (res.status === 204 || res.status === 404) {
        entry.layers = {};
        entry.empty = true;
        entry.status = 'ready';
      } else if (res.ok) {
        const buf = await res.arrayBuffer();
        entry.layers = await parseMvt(buf);
        entry.empty = Object.keys(entry.layers).length === 0;
        entry.status = 'ready';
        this.stats.mvtLoaded++;
        this.stats.online = true;
      } else {
        entry.status = 'error';
      }
    } catch {
      entry.status = 'error';
      this.stats.online = false;
    } finally {
      this.inFlightMvt--;
      if (entry.status === 'ready') {
        if (tz === 0 && tx === 0 && ty === 0) {
          this._buildLowZoomPyramid(entry);
        }
        // Clear emoji cache so cells refresh with newly loaded real OSM geometry
        this.emojiCache.clear();
        this.onDataUpdated('mvt');
      }
      this._pumpMvtQueue();
    }
  }

  _buildLowZoomPyramid(z0Entry) {
    const g4 = this._getOrSampleGrid(z0Entry, 16);
    if (!g4) return;
    this.lowZoomGrids.set(4, g4);
    let prev = g4;
    let prevS = 16;
    for (let z = 3; z >= 0; z--) {
      const S = 1 << z;
      const grid = new Array(S * S);
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const c0 = prev[(y * 2) * prevS + (x * 2)];
          const c1 = prev[(y * 2) * prevS + (x * 2 + 1)];
          const c2 = prev[(y * 2 + 1) * prevS + (x * 2)];
          const c3 = prev[(y * 2 + 1) * prevS + (x * 2 + 1)];
          grid[y * S + x] = averageRawCells([c0, c1, c2, c3]);
        }
      }
      this.lowZoomGrids.set(z, grid);
      prev = grid;
      prevS = S;
    }
  }

  _isOceanByParent(tz, tx, ty) {
    // Walk up loaded parent tiles to determine if an empty/404 tile is open ocean
    for (let pTz = tz - 1; pTz >= 0; pTz--) {
      const shift = tz - pTz;
      const pTx = tx >> shift;
      const pTy = ty >> shift;
      const pEntry = this.mvtCache.get(this._mvtKey(pTz, pTx, pTy));
      if (pEntry && pEntry.status === 'ready' && !pEntry.empty) {
        const g = this._getOrSampleGrid(pEntry, 16);
        if (g) {
          // Find sub-cell inside parent 16x16 grid
          const fracX = ((tx + 0.5) / (1 << shift)) - pTx;
          const fracY = ((ty + 0.5) / (1 << shift)) - pTy;
          const lx = Math.max(0, Math.min(15, Math.floor(fracX * 16)));
          const ly = Math.max(0, Math.min(15, Math.floor(fracY * 16)));
          return g[ly * 16 + lx].water >= 0.72;
        }
      }
    }
    const { lat, lon } = cellToLatLon(tz, tx, ty);
    return !fallbackIsLand(lat, lon);
  }

  _getOrSampleGrid(entry, S) {
    if (!entry || entry.status !== 'ready') return null;
    if (entry.grids.has(S)) return entry.grids.get(S);
    const defaultOcean = entry.empty ? this._isOceanByParent(entry.tz, entry.tx, entry.ty) : false;
    const grid = sampleMvtToGrid(entry.layers, S, defaultOcean);
    entry.grids.set(S, grid);
    return grid;
  }

  /**
   * Returns raw spatial OSM/MVT data for emoji cell (z, x, y).
   * Always returns synchronously (using parent tile or fallback mask while tile streams in).
   */
  getRawCell(z, x, y, triggerFetch = true) {
    const n = Math.pow(2, z);
    if (y < 0 || y >= n) return null;
    x = wrapX(x, z);

    let raw = null;

    if (z <= 3) {
      const low = this.lowZoomGrids.get(z);
      if (low) {
        raw = low[y * (1 << z) + x];
      }
    } else {
      const tz = Math.max(0, Math.min(MVT_MAX_ZOOM, z - TILE_GRID_OFFSET));
      const shift = z - tz; // usually 4 (S=16), or 5/6 at z=19/20 (S=32/64)
      const S = 1 << shift;
      const tx = Math.floor(x / S);
      const ty = Math.floor(y / S);
      const lx = x - tx * S;
      const ly = y - ty * S;

      const key = this._mvtKey(tz, tx, ty);
      const entry = this.mvtCache.get(key);
      if (entry && entry.status === 'ready') {
        const grid = this._getOrSampleGrid(entry, S);
        if (grid) raw = grid[ly * S + lx];
      } else {
        if (triggerFetch && !entry && this.tileJsonReady) {
          this.requestMvtTile(tz, tx, ty);
        }
        // Seamless ancestor fallback while tile loads: check shallower loaded MVT tiles
        for (let pTz = tz - 1; pTz >= 0; pTz--) {
          const pShift = z - pTz;
          const pTx = Math.floor(x / Math.pow(2, pShift));
          const pTy = Math.floor(y / Math.pow(2, pShift));
          const pEntry = this.mvtCache.get(this._mvtKey(pTz, pTx, pTy));
          if (pEntry && pEntry.status === 'ready') {
            const pGrid = this._getOrSampleGrid(pEntry, 16);
            if (pGrid) {
              const pN = Math.pow(2, pTz + 4);
              const px = Math.floor(((x + 0.5) / n) * pN) - pTx * 16;
              const py = Math.floor(((y + 0.5) / n) * pN) - pTy * 16;
              const clx = Math.max(0, Math.min(15, px));
              const cly = Math.max(0, Math.min(15, py));
              raw = pGrid[cly * 16 + clx];
              break;
            }
          }
        }
      }
    }

    // Ultra-fast frame-0 fallback before 0/0/0.pbf arrives
    if (!raw) {
      const { lat, lon } = cellToLatLon(z, x, y);
      const land = fallbackIsLand(lat, lon);
      raw = {
        water: land ? 0 : 1,
        park: 0, building: 0, wood: 0, grass: 0, farmland: 0,
        sand: 0, ice: Math.abs(lat) > 70 ? 0.9 : 0, wetland: 0,
        residential: 0, commercial: 0, transit: 0,
        fromMvt: false,
      };
    }

    // Attach Overpass street-level POIs if loaded for this cell
    if (z >= 15) {
      const op = this.overpassByCell.get(`${z}|${x}|${y}`);
      if (op && op.length) {
        return { ...raw, overpassPois: op };
      }
    }
    return raw;
  }

  /**
   * Returns the fully resolved emoji cell object for (z, x, y) under the active lens.
   */
  getCell(z, x, y, lens = 'blend', triggerFetch = true) {
    const n = Math.pow(2, z);
    if (y < 0 || y >= n) return null;
    const wx = wrapX(x, z);
    const cacheKey = `${lens}|${z}|${wx}|${y}`;
    const cached = this.emojiCache.get(cacheKey);
    if (cached) return cached;

    if (this.emojiCache.size > 16000) {
      this.emojiCache.clear();
    }

    const raw = this.getRawCell(z, wx, y, triggerFetch);
    const { lat, lon } = cellToLatLon(z, wx, y);
    const weather = this.getWeatherAt(lat, lon);
    const resolved = resolveCellEmoji(raw, lat, lon, z, wx, y, lens, weather);
    resolved.lat = lat;
    resolved.lon = lon;
    resolved.z = z;
    resolved.x = wx;
    resolved.y = y;
    resolved.raw = raw;
    resolved.weather = weather;

    this.emojiCache.set(cacheKey, resolved);
    return resolved;
  }

  /**
   * Returns the 4 children of cell (z, x, y) at level z+1 (for inspector breakdown & split preview).
   */
  getChildren(z, x, y, lens = 'blend') {
    if (z >= MAX_ZOOM) return [];
    const wx = wrapX(x, z);
    return [
      this.getCell(z + 1, wx * 2, y * 2, lens, false),
      this.getCell(z + 1, wx * 2 + 1, y * 2, lens, false),
      this.getCell(z + 1, wx * 2, y * 2 + 1, lens, false),
      this.getCell(z + 1, wx * 2 + 1, y * 2 + 1, lens, false),
    ].filter(Boolean);
  }

  /**
   * Returns the parent "average emoji" cell of (z, x, y) at level z-1.
   */
  getParent(z, x, y, lens = 'blend') {
    if (z <= MIN_ZOOM) return null;
    const wx = wrapX(x, z);
    return this.getCell(z - 1, Math.floor(wx / 2), Math.floor(y / 2), lens, false);
  }

  // ---- LIVE OVERPASS API DEEP-ZOOM ENRICHMENT (z >= 16) ----
  async fetchOverpassForBounds(south, west, north, east, zoomLevel) {
    if (this.overpassInFlight || zoomLevel < 15.5) return;
    // Clamp bbox size to keep Overpass queries super fast (< 0.045 deg)
    const spanLat = Math.abs(north - south);
    const spanLon = Math.abs(east - west);
    if (spanLat > 0.055 || spanLon > 0.075) return;

    // Skip if already covered by a previously fetched box
    for (const b of this.overpassFetchedBoxes) {
      if (south >= b.s && north <= b.n && west >= b.w && east <= b.e) return;
    }

    // Pad slightly so minor pans stay cached
    const s = south - spanLat * 0.25;
    const n = north + spanLat * 0.25;
    const w = west - spanLon * 0.25;
    const e = east + spanLon * 0.25;
    const bbox = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;

    const query = `[out:json][timeout:8];(` +
      `node["amenity"~"restaurant|cafe|fast_food|bar|pub|bakery|ice_cream|place_of_worship|hospital|school|university|library|theatre|cinema|marketplace|fountain|biergarten"](${bbox});` +
      `node["tourism"~"museum|gallery|attraction|zoo|aquarium|theme_park|hotel|artwork"](${bbox});` +
      `node["historic"~"castle|monument|memorial|ruins"](${bbox});` +
      `node["leisure"~"park|garden|playground|stadium|sports_centre|marina|swimming_pool"](${bbox});` +
      `node["shop"~"bakery|books|florist|coffee|tea|pastry|seafood|cheese|wine|bicycle|supermarket"](${bbox});` +
      `way["amenity"~"restaurant|cafe|place_of_worship|hospital|university|school|stadium"](${bbox});` +
      `way["tourism"~"museum|zoo|theme_park|castle"](${bbox});` +
      `);out center 220;`;

    this.overpassInFlight = true;
    try {
      const endpoint = OVERPASS_ENDPOINTS[this.overpassEndpointIdx % OVERPASS_ENDPOINTS.length];
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!res.ok) {
        this.overpassEndpointIdx++;
        return;
      }
      const data = await res.json();
      if (!data || !Array.isArray(data.elements)) return;

      this.overpassFetchedBoxes.push({ s, w, n, e });
      if (this.overpassFetchedBoxes.length > 30) this.overpassFetchedBoxes.shift();

      let added = 0;
      for (const el of data.elements) {
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        const t = el.tags;
        if (lat === undefined || lon === undefined || !t) continue;

        const poi = {
          name: t['name:en'] || t.name || '',
          cls: t.amenity || t.tourism || t.leisure || t.shop || t.historic || '',
          sub: t.amenity || t.shop || t.tourism || t.leisure || t.historic || '',
          cuisine: t.cuisine || '',
          religion: t.religion || '',
          rank: t.cuisine || t.religion || t.tourism ? 2 : 8,
        };

        const [worldX, worldY] = latLonToWorld(lat, lon);
        // Bin into zoom levels 15..20 so zooming in/out smoothly sees them!
        for (let z = 15; z <= 20; z++) {
          const dim = Math.pow(2, z);
          const cx = Math.floor(worldX * dim);
          const cy = Math.floor(worldY * dim);
          const key = `${z}|${wrapX(cx, z)}|${cy}`;
          let arr = this.overpassByCell.get(key);
          if (!arr) {
            arr = [];
            this.overpassByCell.set(key, arr);
          }
          if (arr.length < 10) arr.push(poi);
        }
        added++;
      }

      if (added > 0) {
        this.overpassCount += added;
        this.stats.overpassPois = this.overpassCount;
        this.emojiCache.clear();
        this.onDataUpdated('overpass');
      }
    } catch {
      this.overpassEndpointIdx++;
    } finally {
      this.overpassInFlight = false;
    }
  }

  // ---- LIVE OPEN-METEO BATCH WEATHER FETCHER ----
  _weatherBucket(lat, lon) {
    const bLat = Math.round(lat / 2) * 2;
    const bLon = Math.round(lon / 2) * 2;
    return `${bLat},${bLon}`;
  }

  getWeatherAt(lat, lon) {
    const now = Date.now();
    // Direct bucket check, then nearest within 6 deg
    const direct = this.weatherCache.get(this._weatherBucket(lat, lon));
    if (direct && now - direct.ts < 900_000) return direct;

    let best = null;
    let bestD = 7.5;
    for (const entry of this.weatherCache.values()) {
      if (now - entry.ts > 900_000) continue;
      const d = Math.hypot(lat - entry.lat, lon - entry.lon);
      if (d < bestD) {
        bestD = d;
        best = entry;
      }
    }
    return best;
  }

  async fetchWeatherForBounds(south, west, north, east) {
    if (this.weatherInFlight) return;
    const lats = [];
    const lons = [];
    const cols = 5;
    const rows = 3;
    const now = Date.now();

    const s = Math.max(-80, south);
    const n = Math.min(80, north);
    const spanLon = Math.min(340, east - west);

    for (let r = 0; r < rows; r++) {
      const lat = s + ((r + 0.5) / rows) * (n - s);
      for (let c = 0; c < cols; c++) {
        let lon = west + ((c + 0.5) / cols) * spanLon;
        lon = ((((lon + 180) % 360) + 360) % 360) - 180;
        const bKey = this._weatherBucket(lat, lon);
        const existing = this.weatherCache.get(bKey);
        if (existing && now - existing.ts < 900_000) continue;
        lats.push(Number(lat.toFixed(2)));
        lons.push(Number(lon.toFixed(2)));
      }
    }

    if (!lats.length) return;
    this.weatherInFlight = true;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats.join(',')}&longitude=${lons.join(',')}&current=temperature_2m,weather_code,wind_speed_10m,is_day`;
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      const list = Array.isArray(json) ? json : [json];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.current) continue;
        const lat = lats[i];
        const lon = lons[i];
        const entry = {
          lat,
          lon,
          tempC: item.current.temperature_2m,
          code: item.current.weather_code,
          windKmh: item.current.wind_speed_10m,
          isDay: item.current.is_day,
          ts: Date.now(),
        };
        this.weatherCache.set(this._weatherBucket(lat, lon), entry);
      }
      this.stats.weatherSamples = this.weatherCache.size;
      this.emojiCache.clear();
      this.onDataUpdated('weather');
    } catch {
      // Non-fatal; climate baseline remains active
    } finally {
      this.weatherInFlight = false;
    }
  }

  // ---- NOMINATIM PLACE SEARCH ----
  async searchPlace(query) {
    const q = (query || '').trim();
    if (!q) return [];
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
      if (!res.ok) return [];
      const arr = await res.json();
      return (arr || []).map(item => ({
        name: item.display_name,
        shortName: item.name || item.display_name.split(',')[0],
        lat: parseFloat(item.lat),
        lon: parseFloat(item.lon),
        type: item.type || item.class || 'place',
        bbox: item.boundingbox ? item.boundingbox.map(Number) : null,
      }));
    } catch {
      return [];
    }
  }
}
