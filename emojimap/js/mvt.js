// Zero-dependency Mapbox Vector Tile (MVT v2.1) Protobuf parser
// + high-speed Canvas2D additive-channel spatial sampler for OpenMapTiles / OpenFreeMap

const WANTED_LAYERS = new Set([
  'water',
  'waterway',
  'landcover',
  'landuse',
  'park',
  'building',
  'transportation',
  'aeroway',
  'mountain_peak',
  'aerodrome_label',
  'place',
  'poi',
  'water_name',
]);

class PbfReader {
  constructor(buf) {
    this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.view = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
    this.pos = 0;
    this.length = this.buf.byteLength;
    this._decoder = new TextDecoder('utf-8');
  }

  readVarint() {
    let val = 0;
    let shift = 0;
    while (this.pos < this.length) {
      const b = this.buf[this.pos++];
      if (shift < 28) {
        val |= (b & 0x7f) << shift;
      } else {
        val += (b & 0x7f) * Math.pow(2, shift);
      }
      if ((b & 0x80) === 0) return val >>> 0;
      shift += 7;
    }
    return val >>> 0;
  }

  readVarint64() {
    let val = 0;
    let mul = 1;
    while (this.pos < this.length) {
      const b = this.buf[this.pos++];
      val += (b & 0x7f) * mul;
      if ((b & 0x80) === 0) return val;
      mul *= 128;
    }
    return val;
  }

  readSVarint() {
    const n = this.readVarint();
    return (n >>> 1) ^ -(n & 1);
  }

  readString() {
    const len = this.readVarint();
    const start = this.pos;
    this.pos += len;
    return this._decoder.decode(this.buf.subarray(start, this.pos));
  }

  readFloat() {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readDouble() {
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  skip(wireType) {
    if (wireType === 0) {
      while (this.pos < this.length && (this.buf[this.pos++] & 0x80) !== 0) {}
    } else if (wireType === 1) {
      this.pos += 8;
    } else if (wireType === 2) {
      const len = this.readVarint();
      this.pos += len;
    } else if (wireType === 5) {
      this.pos += 4;
    } else {
      // Unknown wire type — bail to end
      this.pos = this.length;
    }
  }
}

function readValue(pbf, end) {
  let val = null;
  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) val = pbf.readString();
    else if (field === 2 && wire === 5) val = pbf.readFloat();
    else if (field === 3 && wire === 1) val = pbf.readDouble();
    else if (field === 4 && wire === 0) val = pbf.readVarint64();
    else if (field === 5 && wire === 0) val = pbf.readVarint64();
    else if (field === 6 && wire === 0) val = pbf.readSVarint();
    else if (field === 7 && wire === 0) val = pbf.readVarint() !== 0;
    else pbf.skip(wire);
  }
  return val;
}

function readPackedUint32(pbf, end) {
  const out = [];
  while (pbf.pos < end) {
    out.push(pbf.readVarint());
  }
  return out;
}

function decodeGeometry(rawGeom, type) {
  const rings = [];
  let ring = null;
  let x = 0;
  let y = 0;
  let i = 0;
  const len = rawGeom.length;

  while (i < len) {
    const cmdInt = rawGeom[i++];
    const cmd = cmdInt & 0x7;
    const count = cmdInt >>> 3;
    if (cmd === 1) {
      // MoveTo
      for (let c = 0; c < count; c++) {
        const dx = rawGeom[i++];
        const dy = rawGeom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        if (type === 1) {
          rings.push([x, y]);
        } else {
          if (ring && ring.length) rings.push(ring);
          ring = [x, y];
        }
      }
    } else if (cmd === 2) {
      // LineTo
      if (!ring) ring = [x, y];
      for (let c = 0; c < count; c++) {
        const dx = rawGeom[i++];
        const dy = rawGeom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        ring.push(x, y);
      }
    } else if (cmd === 7) {
      // ClosePath
      if (ring && ring.length) {
        rings.push(ring);
        ring = null;
      }
    } else {
      break;
    }
  }
  if (ring && ring.length) rings.push(ring);
  return rings;
}

function readFeature(pbf, end, keys, values) {
  let type = 0;
  let tagsRaw = null;
  let geomRaw = null;

  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 2 && wire === 2) {
      const len = pbf.readVarint();
      tagsRaw = readPackedUint32(pbf, pbf.pos + len);
    } else if (field === 3 && wire === 0) {
      type = pbf.readVarint();
    } else if (field === 4 && wire === 2) {
      const len = pbf.readVarint();
      geomRaw = readPackedUint32(pbf, pbf.pos + len);
    } else {
      pbf.skip(wire);
    }
  }

  if (!geomRaw || !geomRaw.length) return null;

  const props = {};
  if (tagsRaw) {
    for (let i = 0; i + 1 < tagsRaw.length; i += 2) {
      const k = keys[tagsRaw[i]];
      if (k !== undefined) props[k] = values[tagsRaw[i + 1]];
    }
  }

  return {
    type, // 1=point, 2=line, 3=polygon
    props,
    geom: decodeGeometry(geomRaw, type),
  };
}

function readLayer(pbf, end) {
  let name = '';
  let extent = 4096;
  const keys = [];
  const values = [];
  const featureRanges = [];

  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      name = pbf.readString();
    } else if (field === 2 && wire === 2) {
      const len = pbf.readVarint();
      featureRanges.push([pbf.pos, pbf.pos + len]);
      pbf.pos += len;
    } else if (field === 3 && wire === 2) {
      keys.push(pbf.readString());
    } else if (field === 4 && wire === 2) {
      const len = pbf.readVarint();
      values.push(readValue(pbf, pbf.pos + len));
    } else if (field === 5 && wire === 0) {
      extent = pbf.readVarint();
    } else {
      pbf.skip(wire);
    }
  }

  if (!WANTED_LAYERS.has(name)) return null;

  const features = [];
  for (let i = 0; i < featureRanges.length; i++) {
    pbf.pos = featureRanges[i][0];
    const f = readFeature(pbf, featureRanges[i][1], keys, values);
    if (f) features.push(f);
  }
  return { name, extent, features };
}

export async function parseMvt(arrayBuffer) {
  let bytes = new Uint8Array(arrayBuffer);
  if (bytes.byteLength === 0) return {};

  // Handle raw gzip-compressed PBF if server didn't set Content-Encoding
  if (bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const decompressed = await new Response(stream).arrayBuffer();
      bytes = new Uint8Array(decompressed);
    } catch {
      // Fallback: treat as raw
    }
  }

  const pbf = new PbfReader(bytes);
  const layers = {};
  while (pbf.pos < pbf.length) {
    const tag = pbf.readVarint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 3 && wire === 2) {
      const len = pbf.readVarint();
      const layerEnd = pbf.pos + len;
      const layer = readLayer(pbf, layerEnd);
      if (layer) layers[layer.name] = layer;
      pbf.pos = layerEnd;
    } else {
      pbf.skip(wire);
    }
  }
  return layers;
}

// Reusable offscreen raster canvas for ultra-fast polygon coverage extraction
let _rasterCanvas = null;
let _rasterCtx = null;

function getRasterCtx(size) {
  if (!_rasterCanvas) {
    _rasterCanvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(size, size)
      : document.createElement('canvas');
    _rasterCanvas.width = size;
    _rasterCanvas.height = size;
    _rasterCtx = _rasterCanvas.getContext('2d', { willReadFrequently: true });
  } else if (_rasterCanvas.width !== size) {
    _rasterCanvas.width = size;
    _rasterCanvas.height = size;
  }
  return _rasterCtx;
}

function drawPolygons(ctx, features, extent, size, color, predicate) {
  const scale = size / extent;
  ctx.fillStyle = color;
  let count = 0;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.type !== 3) continue;
    if (predicate && !predicate(f.props)) continue;
    ctx.beginPath();
    const rings = f.geom;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (ring.length < 4) continue;
      ctx.moveTo(ring[0] * scale, ring[1] * scale);
      for (let k = 2; k < ring.length; k += 2) {
        ctx.lineTo(ring[k] * scale, ring[k + 1] * scale);
      }
      ctx.closePath();
    }
    ctx.fill('nonzero');
    count++;
  }
  return count;
}

function drawLines(ctx, features, extent, size, color, lineWidth, predicate) {
  const scale = size / extent;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let count = 0;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.type !== 2) continue;
    if (predicate && !predicate(f.props)) continue;
    ctx.beginPath();
    const lines = f.geom;
    for (let l = 0; l < lines.length; l++) {
      const line = lines[l];
      if (line.length < 4) continue;
      ctx.moveTo(line[0] * scale, line[1] * scale);
      for (let k = 2; k < line.length; k += 2) {
        ctx.lineTo(line[k] * scale, line[k + 1] * scale);
      }
    }
    ctx.stroke();
    count++;
  }
  return count;
}

function polygonCenter(rings) {
  if (!rings || !rings.length) return null;
  const ring = rings[0];
  if (!ring || ring.length < 2) return null;
  let sx = 0, sy = 0, n = ring.length >> 1;
  for (let i = 0; i < ring.length; i += 2) {
    sx += ring[i];
    sy += ring[i + 1];
  }
  return [sx / n, sy / n];
}

function downsampleChannels(imgData, R, S, cells, keyR, keyG, keyB) {
  const data = imgData.data;
  const block = R / S;
  const invCount = 1 / (block * block * 255);
  for (let cy = 0; cy < S; cy++) {
    const py0 = Math.floor(cy * block);
    const py1 = Math.floor((cy + 1) * block);
    for (let cx = 0; cx < S; cx++) {
      const px0 = Math.floor(cx * block);
      const px1 = Math.floor((cx + 1) * block);
      let sr = 0, sg = 0, sb = 0;
      for (let py = py0; py < py1; py++) {
        let idx = (py * R + px0) * 4;
        for (let px = px0; px < px1; px++, idx += 4) {
          sr += data[idx];
          sg += data[idx + 1];
          sb += data[idx + 2];
        }
      }
      const cell = cells[cy * S + cx];
      cell[keyR] = sr * invCount;
      cell[keyG] = sg * invCount;
      cell[keyB] = sb * invCount;
    }
  }
}

/**
 * Rasterizes an MVT tile into an S×S grid of rich spatial cell summaries.
 * S must be a power of 2 (e.g. 8, 16, 32, 64).
 */
export function sampleMvtToGrid(layers, S, defaultOcean = false) {
  const total = S * S;
  const cells = new Array(total);
  for (let i = 0; i < total; i++) {
    cells[i] = {
      water: defaultOcean ? 1 : 0,
      park: 0,
      building: 0,
      wood: 0,
      grass: 0,
      farmland: 0,
      sand: 0,
      ice: 0,
      wetland: 0,
      residential: 0,
      commercial: 0,
      transit: 0,
      waterClasses: null,
      subclasses: null,
      pois: null,
      places: null,
      peaks: null,
      airports: null,
      waterNames: null,
      fromMvt: true,
    };
  }

  const hasAnyLayer = layers && Object.keys(layers).length > 0;
  if (!hasAnyLayer) {
    return cells;
  }

  const R = Math.min(128, Math.max(64, S * 4));
  const ctx = getRasterCtx(R);

  // Pass 1: water (R), park (G), building (B)
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, R, R);
  ctx.globalCompositeOperation = 'lighter';

  if (layers.water) {
    drawPolygons(ctx, layers.water.features, layers.water.extent, R, '#ff0000');
  }
  if (layers.waterway) {
    drawLines(ctx, layers.waterway.features, layers.waterway.extent, R, '#b40000', Math.max(1.2, R / 48));
  }
  if (layers.park) {
    drawPolygons(ctx, layers.park.features, layers.park.extent, R, '#00ff00');
  }
  if (layers.building) {
    drawPolygons(ctx, layers.building.features, layers.building.extent, R, '#0000ff');
  }
  downsampleChannels(ctx.getImageData(0, 0, R, R), R, S, cells, 'water', 'park', 'building');

  // Pass 2: landcover wood (R), grass (G), farmland (B)
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, R, R);
  ctx.globalCompositeOperation = 'lighter';

  if (layers.landcover) {
    const ext = layers.landcover.extent;
    const feats = layers.landcover.features;
    drawPolygons(ctx, feats, ext, R, '#ff0000', p => p.class === 'wood');
    drawPolygons(ctx, feats, ext, R, '#00ff00', p => p.class === 'grass');
    drawPolygons(ctx, feats, ext, R, '#0000ff', p => p.class === 'farmland');
  }
  if (layers.landuse) {
    const ext = layers.landuse.extent;
    const feats = layers.landuse.features;
    drawPolygons(ctx, feats, ext, R, '#0000ff', p => p.class === 'farmland' || p.class === 'orchard' || p.class === 'vineyard');
  }
  downsampleChannels(ctx.getImageData(0, 0, R, R), R, S, cells, 'wood', 'grass', 'farmland');

  // Pass 3: landcover sand/rock (R), ice (G), wetland (B)
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, R, R);
  ctx.globalCompositeOperation = 'lighter';

  if (layers.landcover) {
    const ext = layers.landcover.extent;
    const feats = layers.landcover.features;
    drawPolygons(ctx, feats, ext, R, '#ff0000', p => p.class === 'sand' || p.class === 'rock');
    drawPolygons(ctx, feats, ext, R, '#00ff00', p => p.class === 'ice');
    drawPolygons(ctx, feats, ext, R, '#0000ff', p => p.class === 'wetland');
  }
  downsampleChannels(ctx.getImageData(0, 0, R, R), R, S, cells, 'sand', 'ice', 'wetland');

  // Pass 4: landuse residential (R), commercial/industrial (G), transportation/aeroway (B)
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, R, R);
  ctx.globalCompositeOperation = 'lighter';

  if (layers.landuse) {
    const ext = layers.landuse.extent;
    const feats = layers.landuse.features;
    drawPolygons(ctx, feats, ext, R, '#ff0000', p =>
      p.class === 'residential' || p.class === 'suburb' || p.class === 'neighbourhood'
    );
    drawPolygons(ctx, feats, ext, R, '#00ff00', p =>
      p.class === 'commercial' || p.class === 'retail' || p.class === 'industrial' || p.class === 'quarry'
    );
  }
  if (layers.transportation) {
    const ext = layers.transportation.extent;
    const feats = layers.transportation.features;
    drawLines(ctx, feats, ext, R, '#0000c8', Math.max(1.1, R / 56), p =>
      p.class === 'motorway' || p.class === 'trunk' || p.class === 'primary' || p.class === 'rail' || p.class === 'transit'
    );
  }
  if (layers.aeroway) {
    const ext = layers.aeroway.extent;
    drawPolygons(ctx, layers.aeroway.features, ext, R, '#0000ff');
    drawLines(ctx, layers.aeroway.features, ext, R, '#0000ff', Math.max(1.5, R / 40));
  }
  downsampleChannels(ctx.getImageData(0, 0, R, R), R, S, cells, 'residential', 'commercial', 'transit');

  // Helper to bin a coordinate [x, y] in [0, extent] to cell index
  const cellAt = (x, y, ext) => {
    const cx = Math.floor((x / ext) * S);
    const cy = Math.floor((y / ext) * S);
    if (cx < 0 || cx >= S || cy < 0 || cy >= S) return null;
    return cells[cy * S + cx];
  };

  // Capture special polygon subclasses (vineyard, orchard, beach, stadium, hospital, school, cemetery, zoo, lake, river)
  const tagPolygonSubclasses = (layer, fieldKey, interestingSet) => {
    if (!layer) return;
    const ext = layer.extent;
    for (const f of layer.features) {
      const val = f.props[fieldKey] || f.props.class;
      if (!val || !interestingSet.has(val)) continue;
      const pt = polygonCenter(f.geom);
      if (!pt) continue;
      const cell = cellAt(pt[0], pt[1], ext);
      if (!cell) continue;
      if (!cell.subclasses) cell.subclasses = new Set();
      cell.subclasses.add(val);
    }
  };

  tagPolygonSubclasses(layers.landcover, 'subclass', new Set([
    'vineyard', 'orchard', 'beach', 'glacier', 'mangrove', 'scrub', 'desert', 'tundra', 'cliff', 'volcano', 'sand',
  ]));
  tagPolygonSubclasses(layers.landuse, 'class', new Set([
    'hospital', 'school', 'university', 'stadium', 'cemetery', 'military', 'railway',
    'theme_park', 'zoo', 'golf_course', 'pitch', 'quarry', 'industrial', 'commercial', 'retail',
  ]));

  // Track water class (ocean vs lake vs river)
  if (layers.water) {
    const ext = layers.water.extent;
    for (const f of layers.water.features) {
      const cls = f.props.class;
      if (!cls) continue;
      const pt = polygonCenter(f.geom);
      if (!pt) continue;
      const cell = cellAt(pt[0], pt[1], ext);
      if (!cell) continue;
      if (!cell.waterClasses) cell.waterClasses = new Set();
      cell.waterClasses.add(cls);
    }
  }

  // Point layers: place, poi, mountain_peak, aerodrome_label, water_name
  const binPoints = (layer, targetKey, mapper) => {
    if (!layer) return;
    const ext = layer.extent;
    for (const f of layer.features) {
      if (f.type !== 1) continue;
      for (const pt of f.geom) {
        const cell = cellAt(pt[0], pt[1], ext);
        if (!cell) continue;
        const item = mapper(f.props);
        if (!item) continue;
        if (!cell[targetKey]) cell[targetKey] = [];
        if (cell[targetKey].length < 16) cell[targetKey].push(item);
      }
    }
  };

  binPoints(layers.place, 'places', p => ({
    name: p['name:en'] || p.name_en || p.name || '',
    cls: p.class || '',
    rank: p.rank ?? 10,
    capital: p.capital || 0,
    iso: p.iso_a2 || '',
  }));

  binPoints(layers.poi, 'pois', p => ({
    name: p['name:en'] || p.name_en || p.name || '',
    cls: p.class || '',
    sub: p.subclass || '',
    rank: p.rank ?? 50,
  }));

  binPoints(layers.mountain_peak, 'peaks', p => ({
    name: p['name:en'] || p.name_en || p.name || '',
    ele: p.ele || 0,
    cls: p.class || 'peak',
  }));

  binPoints(layers.aerodrome_label, 'airports', p => ({
    name: p['name:en'] || p.name_en || p.name || '',
    iata: p.iata || '',
    cls: p.class || 'international',
  }));

  binPoints(layers.water_name, 'waterNames', p => ({
    name: p['name:en'] || p.name_en || p.name || '',
    cls: p.class || 'ocean',
  }));

  return cells;
}
