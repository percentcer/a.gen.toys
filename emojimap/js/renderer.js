// High-DPI 60fps Canvas2D renderer with:
// - Pre-rendered color emoji bitmap sprite cache
// - Continuous float zoom with smooth Enlarge -> Threshold Break-Apart (1->4) & Collapse (4->1)
// - Inertia panning, cursor-anchored wheel zoom, pinch-to-zoom, smooth flyTo animations
// - Subtle cartographic biome tints, floating OSM place labels, and hover/selection reticles

import { MIN_ZOOM, MAX_ZOOM, latLonToWorld, worldToLatLon, wrapX } from './data.js';

export const BASE_CELL_PX = 38;
export const SPLIT_START = 0.64; // Enlarge smoothly from 0..0.64, then break apart / collapse over 0.64..1.0

const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

class EmojiSpriteCache {
  constructor(spriteSize = 96) {
    this.size = spriteSize;
    this.cache = new Map();
  }

  get(emoji) {
    let bmp = this.cache.get(emoji);
    if (bmp) return bmp;
    if (this.cache.size > 600) {
      this.cache.clear();
    }
    const c = document.createElement('canvas');
    c.width = this.size;
    c.height = this.size;
    const ctx = c.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.floor(this.size * 0.76)}px ${EMOJI_FONT}`;
    ctx.fillText(emoji, this.size * 0.5, this.size * 0.54);
    this.cache.set(emoji, c);
    return c;
  }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export class EmojiMapRenderer {
  constructor(canvas, dataManager, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.data = dataManager;
    this.cb = callbacks;
    this.sprites = new EmojiSpriteCache(96);

    // Camera state in normalized Web Mercator [0..1]
    const [initX, initY] = latLonToWorld(20, 12);
    this.cx = initX;
    this.cy = initY;
    this.zoom = 5.15;

    // Smooth animation targets
    this.targetCx = this.cx;
    this.targetCy = this.cy;
    this.targetZoom = this.zoom;
    this.velX = 0;
    this.velY = 0;
    this.flyAnim = null;

    // Options
    this.lens = 'blend';
    this.showTint = true;
    this.showLabels = true;

    // Hover & selection
    this.hoverCell = null;     // { z, x, y }
    this.selectedCell = null;  // { z, x, y }

    // Pointer / touch tracking
    this.isDragging = false;
    this.dragMoved = false;
    this.lastPointer = null;
    this.activePointers = new Map();
    this.lastPinchDist = null;
    this.lastPinchMid = null;

    // Viewport settle debounce (for Overpass & Open-Meteo background fetches)
    this._settleTimer = null;
    this._lastBoundsReport = 0;

    // Sizing
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();

    this._bindEvents();
    this._dirty = true;
    this._raf = requestAnimationFrame(() => this._loop());
  }

  markDirty() {
    this._dirty = true;
  }

  setLens(lens) {
    this.lens = lens;
    this.markDirty();
    if (lens === 'weather') {
      this._triggerSettleFetch(true);
    }
  }

  setShowTint(v) {
    this.showTint = v;
    this.markDirty();
  }

  setShowLabels(v) {
    this.showLabels = v;
    this.markDirty();
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.markDirty();
  }

  worldPxSize(z = this.zoom) {
    return BASE_CELL_PX * Math.pow(2, z);
  }

  screenToWorld(sx, sy, z = this.zoom, cx = this.cx, cy = this.cy) {
    const ws = this.worldPxSize(z);
    const wx = cx + (sx - this.width * 0.5) / ws;
    const wy = cy + (sy - this.height * 0.5) / ws;
    return [wx, wy];
  }

  worldToScreen(wx, wy, z = this.zoom, cx = this.cx, cy = this.cy) {
    const ws = this.worldPxSize(z);
    let dx = wx - cx;
    // Shortest horizontal wrap distance
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;
    return [
      this.width * 0.5 + dx * ws,
      this.height * 0.5 + (wy - cy) * ws,
    ];
  }

  getVisibleBounds() {
    const [wx0, wy0] = this.screenToWorld(0, 0);
    const [wx1, wy1] = this.screenToWorld(this.width, this.height);
    const nw = worldToLatLon(wx0, Math.max(0.001, wy0));
    const se = worldToLatLon(wx1, Math.min(0.999, wy1));
    let west = nw.lon;
    let east = se.lon;
    if (wx1 - wx0 >= 0.99) {
      west = -180;
      east = 180;
    } else if (east < west) {
      east += 360;
    }
    return { south: se.lat, north: nw.lat, west, east };
  }

  flyTo(lat, lon, zoom = 12, durationMs = 950) {
    const [tx, ty] = latLonToWorld(lat, lon);
    const tz = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    let startX = this.cx;
    // Shortest wrap path across antimeridian
    let dx = tx - startX;
    if (dx > 0.5) startX += 1;
    if (dx < -0.5) startX -= 1;

    this.flyAnim = {
      startT: performance.now(),
      duration: durationMs,
      sx: startX,
      sy: this.cy,
      sz: this.zoom,
      tx,
      ty,
      tz,
    };
    this.velX = 0;
    this.velY = 0;
    this.markDirty();
  }

  zoomBy(delta, anchorX = this.width * 0.5, anchorY = this.height * 0.5) {
    this.flyAnim = null;
    const oldTarget = this.targetZoom;
    const nextZoom = clamp(oldTarget + delta, MIN_ZOOM, MAX_ZOOM);
    if (nextZoom === oldTarget) return;

    // Anchor zoom around cursor position
    const [wx, wy] = this.screenToWorld(anchorX, anchorY, oldTarget, this.targetCx, this.targetCy);
    const newWs = this.worldPxSize(nextZoom);
    this.targetZoom = nextZoom;
    this.targetCx = (((wx - (anchorX - this.width * 0.5) / newWs) % 1) + 1) % 1;
    this.targetCy = clamp(wy - (anchorY - this.height * 0.5) / newWs, 0.02, 0.98);
    this.markDirty();
    this._scheduleSettle();
  }

  _scheduleSettle() {
    if (this._settleTimer) clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(() => this._triggerSettleFetch(false), 420);
  }

  _triggerSettleFetch(forceWeather = false) {
    const b = this.getVisibleBounds();
    if (this.zoom >= 15.5) {
      this.data.fetchOverpassForBounds(b.south, b.west, b.north, b.east, this.zoom);
    }
    if (forceWeather || this.lens === 'weather' || this.zoom >= 4) {
      this.data.fetchWeatherForBounds(b.south, b.west, b.north, b.east);
    }
  }

  _cellAtScreen(sx, sy) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    if (wy < 0 || wy >= 1) return null;
    const L = Math.floor(this.zoom);
    const frac = this.zoom - L;
    // Past midpoint of split transition, pick the finer child cell!
    const pickZ = (frac > 0.82 && L < MAX_ZOOM) ? L + 1 : L;
    const n = Math.pow(2, pickZ);
    const cx = wrapX(Math.floor(wx * n), pickZ);
    const cy = Math.floor(wy * n);
    if (cy < 0 || cy >= n) return null;
    return { z: pickZ, x: cx, y: cy };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      // Normalize trackpad pinch / wheel deltas smoothly
      const modeScale = e.deltaMode === 1 ? 26 : e.deltaMode === 2 ? 320 : 1;
      const dy = clamp(e.deltaY * modeScale, -220, 220);
      const zoomDelta = -dy * 0.0028;
      this.zoomBy(zoomDelta, e.clientX, e.clientY);
    }, { passive: false });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.flyAnim = null;
      this.velX = 0;
      this.velY = 0;

      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.dragMoved = false;
        this.lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() };
      } else if (this.activePointers.size === 2) {
        this.isDragging = false;
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.lastPinchMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Two-finger pinch zoom
      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        if (this.lastPinchDist && dist > 10) {
          const ratio = dist / this.lastPinchDist;
          this.zoomBy(Math.log2(ratio), mid.x, mid.y);
          const ws = this.worldPxSize(this.targetZoom);
          this.targetCx = (((this.targetCx - (mid.x - this.lastPinchMid.x) / ws) % 1) + 1) % 1;
          this.targetCy = clamp(this.targetCy - (mid.y - this.lastPinchMid.y) / ws, 0.02, 0.98);
        }
        this.lastPinchDist = dist;
        this.lastPinchMid = mid;
        return;
      }

      if (this.isDragging && this.lastPointer) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;

        const ws = this.worldPxSize(this.zoom);
        const dwx = -dx / ws;
        const dwy = -dy / ws;
        this.cx = (((this.cx + dwx) % 1) + 1) % 1;
        this.cy = clamp(this.cy + dwy, 0.02, 0.98);
        this.targetCx = this.cx;
        this.targetCy = this.cy;

        const now = performance.now();
        const dt = Math.max(8, now - this.lastPointer.t);
        this.velX = (dwx / dt) * 16.67;
        this.velY = (dwy / dt) * 16.67;
        this.lastPointer = { x: e.clientX, y: e.clientY, t: now };
        this.markDirty();
      } else {
        // Hover tracking
        const cell = this._cellAtScreen(e.clientX, e.clientY);
        const changed = !cell !== !this.hoverCell ||
          (cell && this.hoverCell && (cell.z !== this.hoverCell.z || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y));
        if (changed) {
          this.hoverCell = cell;
          this.markDirty();
          if (this.cb.onHover) {
            const data = cell ? this.data.getCell(cell.z, cell.x, cell.y, this.lens, false) : null;
            this.cb.onHover(data);
          }
        }
      }
    });

    const endPointer = (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = null;
        this.lastPinchMid = null;
      }
      if (this.isDragging && this.activePointers.size === 0) {
        this.isDragging = false;
        if (!this.dragMoved) {
          const cell = this._cellAtScreen(e.clientX, e.clientY);
          this.selectedCell = cell;
          this.markDirty();
          if (this.cb.onSelect) {
            const data = cell ? this.data.getCell(cell.z, cell.x, cell.y, this.lens, false) : null;
            this.cb.onSelect(data);
          }
        } else {
          this._scheduleSettle();
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.isDragging && this.hoverCell) {
        this.hoverCell = null;
        this.markDirty();
        if (this.cb.onHover) this.cb.onHover(null);
      }
    });

    this.canvas.addEventListener('dblclick', (e) => {
      e.preventDefault();
      this.zoomBy(1.0, e.clientX, e.clientY);
    });

    // Keyboard navigation
    window.addEventListener('keydown', (e) => {
      if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
      const panStep = 140 / this.worldPxSize(this.zoom);
      if (e.key === '+' || e.key === '=') { this.zoomBy(0.55); e.preventDefault(); }
      else if (e.key === '-' || e.key === '_') { this.zoomBy(-0.55); e.preventDefault(); }
      else if (e.key === 'ArrowLeft' || e.key === 'a') { this.targetCx = (((this.targetCx - panStep) % 1) + 1) % 1; this.flyAnim = null; this.markDirty(); this._scheduleSettle(); }
      else if (e.key === 'ArrowRight' || e.key === 'd') { this.targetCx = (((this.targetCx + panStep) % 1) + 1) % 1; this.flyAnim = null; this.markDirty(); this._scheduleSettle(); }
      else if (e.key === 'ArrowUp' || e.key === 'w') { this.targetCy = clamp(this.targetCy - panStep, 0.02, 0.98); this.flyAnim = null; this.markDirty(); this._scheduleSettle(); }
      else if (e.key === 'ArrowDown' || e.key === 's') { this.targetCy = clamp(this.targetCy + panStep, 0.02, 0.98); this.flyAnim = null; this.markDirty(); this._scheduleSettle(); }
    });
  }

  _stepCamera(now) {
    let moved = false;

    if (this.flyAnim) {
      const a = this.flyAnim;
      const t = Math.min(1, (now - a.startT) / a.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.cx = (((lerp(a.sx, a.tx, ease)) % 1) + 1) % 1;
      this.cy = clamp(lerp(a.sy, a.ty, ease), 0.02, 0.98);
      this.zoom = lerp(a.sz, a.tz, ease);
      this.targetCx = this.cx;
      this.targetCy = this.cy;
      this.targetZoom = this.zoom;
      moved = true;
      if (t >= 1) {
        this.flyAnim = null;
        this._scheduleSettle();
      }
      return moved;
    }

    if (!this.isDragging) {
      // Inertia glide
      if (Math.hypot(this.velX, this.velY) > 1e-7) {
        this.cx = (((this.cx + this.velX) % 1) + 1) % 1;
        this.cy = clamp(this.cy + this.velY, 0.02, 0.98);
        this.targetCx = this.cx;
        this.targetCy = this.cy;
        this.velX *= 0.89;
        this.velY *= 0.89;
        if (Math.hypot(this.velX, this.velY) < 1e-6) {
          this.velX = 0;
          this.velY = 0;
          this._scheduleSettle();
        }
        moved = true;
      }

      // Smooth zoom & target interpolation
      const dz = this.targetZoom - this.zoom;
      let dx = this.targetCx - this.cx;
      if (dx > 0.5) dx -= 1;
      if (dx < -0.5) dx += 1;
      const dy = this.targetCy - this.cy;

      if (Math.abs(dz) > 0.0008 || Math.abs(dx) > 1e-7 || Math.abs(dy) > 1e-7) {
        this.zoom += dz * 0.22;
        this.cx = (((this.cx + dx * 0.22) % 1) + 1) % 1;
        this.cy = clamp(this.cy + dy * 0.22, 0.02, 0.98);
        moved = true;
      } else {
        this.zoom = this.targetZoom;
        this.cx = this.targetCx;
        this.cy = this.targetCy;
      }
    }

    return moved;
  }

  _loop() {
    const now = performance.now();
    const moved = this._stepCamera(now);
    if (moved || this._dirty) {
      this._dirty = false;
      this._render();
      if (this.cb.onCamera && now - this._lastBoundsReport > 60) {
        this._lastBoundsReport = now;
        const center = worldToLatLon(this.cx, this.cy);
        this.cb.onCamera({
          zoom: this.zoom,
          lat: center.lat,
          lon: center.lon,
          frac: this.zoom - Math.floor(this.zoom),
          splitProgress: Math.max(0, (this.zoom - Math.floor(this.zoom) - SPLIT_START) / (1 - SPLIT_START)),
        });
      }
    }
    this._raf = requestAnimationFrame(() => this._loop());
  }

  _drawEmoji(emoji, cx, cy, sizePx, alpha = 1) {
    if (alpha <= 0.01 || sizePx < 4) return;
    const sprite = this.sprites.get(emoji);
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    const half = sizePx * 0.5;
    ctx.drawImage(sprite, cx - half, cy - half, sizePx, sizePx);
  }

  _drawRoundedTile(x, y, w, h, r, fillStyle, alpha = 1) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fillStyle;
    if (r <= 1.5 || w < 14) {
      ctx.fillRect(x, y, w, h);
      return;
    }
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  _render() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Deep atmospheric backdrop
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#071320';
    ctx.fillRect(0, 0, W, H);

    const L = clamp(Math.floor(this.zoom), MIN_ZOOM, MAX_ZOOM);
    const frac = this.zoom - L;
    const canSplit = L < MAX_ZOOM;
    const cellW = BASE_CELL_PX * Math.pow(2, frac);
    const n = Math.pow(2, L);
    const worldPx = n * cellW;

    // Split / collapse progress u in [0, 1]
    const rawU = canSplit ? clamp((frac - SPLIT_START) / (1 - SPLIT_START), 0, 1) : 0;
    const t = rawU * rawU * (3 - 2 * rawU);       // smoothstep for opacity
    const tPos = 1 - Math.pow(1 - rawU, 3);       // easeOutCubic for outward budding

    const parentAlpha = rawU > 0 ? Math.pow(1 - t, 1.35) : 1;
    const childAlpha = rawU > 0 ? Math.pow(t, 0.82) : 0;

    // Visible cell range in level L coordinates (allowing infinite horizontal wrap)
    const originX = W * 0.5 - this.cx * worldPx;
    const originY = H * 0.5 - this.cy * worldPx;

    const minCol = Math.floor(-originX / cellW) - 1;
    const maxCol = Math.ceil((W - originX) / cellW) + 1;
    const minRow = Math.max(0, Math.floor(-originY / cellW) - 1);
    const maxRow = Math.min(n - 1, Math.ceil((H - originY) / cellW) + 1);

    // Avoid queuing intermediate zoom-level tiles while mid-flight during flyTo
    const allowFetch = !this.flyAnim || Math.abs(this.zoom - this.flyAnim.tz) < 1.1;
    // Pre-fetch child level tiles slightly before split threshold so break-apart is instant!
    const prefetchChildren = allowFetch && canSplit && frac >= 0.42;

    // Collect floating OSM place labels to draw cleanly on top
    const labels = [];
    const seenLabels = new Set();

    const childFinalW = cellW * 0.5;
    const pad = Math.max(1, cellW * 0.045);

    for (let row = minRow; row <= maxRow; row++) {
      const cellTop = originY + row * cellW;
      const cellCy = cellTop + cellW * 0.5;

      for (let col = minCol; col <= maxCol; col++) {
        // Avoid duplicating single globe horizontally when zoomed all the way out (L <= 2)
        if (L <= 2 && (col < 0 || col >= n)) continue;

        const cellLeft = originX + col * cellW;
        const cellCx = cellLeft + cellW * 0.5;
        const wrappedX = wrapX(col, L);

        const cell = this.data.getCell(L, wrappedX, row, this.lens, allowFetch);
        if (!cell) continue;

        // Collect notable OSM place names for optional overlay
        if (this.showLabels && L >= 5 && cell.raw && cell.raw.places && cell.raw.places.length) {
          const p = cell.raw.places[0];
          if (p.name && !seenLabels.has(p.name) && labels.length < 22) {
            const minRank = L <= 6 ? 3 : L <= 10 ? 6 : 12;
            if ((p.rank ?? 10) <= minRank || p.capital) {
              seenLabels.add(p.name);
              labels.push({ name: p.name, x: cellCx, y: cellCy + cellW * 0.42, rank: p.rank ?? 10 });
            }
          }
        }

        // Prefetch child MVT tiles when approaching split threshold
        let children = null;
        if (rawU > 0 || prefetchChildren) {
          const z1 = L + 1;
          const x0 = wrappedX * 2;
          const y0 = row * 2;
          if (rawU > 0) {
            children = [
              this.data.getCell(z1, x0, y0, this.lens, allowFetch),
              this.data.getCell(z1, x0 + 1, y0, this.lens, allowFetch),
              this.data.getCell(z1, x0, y0 + 1, this.lens, allowFetch),
              this.data.getCell(z1, x0 + 1, y0 + 1, this.lens, allowFetch),
            ];
          } else {
            // Silent tile warmup (only touches top-left child's tile)
            this.data.getRawCell(z1, x0, y0, true);
          }
        }

        // 1. Subtle cartographic biome / ocean backdrop tint
        if (this.showTint) {
          if (rawU > 0 && children) {
            // Blend from parent tile tint to 4 child tile tints
            if (parentAlpha > 0.04) {
              this._drawRoundedTile(
                cellLeft + pad, cellTop + pad,
                cellW - pad * 2, cellW - pad * 2,
                Math.min(10, cellW * 0.16), cell.bg, 0.82 * parentAlpha
              );
            }
            if (childAlpha > 0.04) {
              const cPad = Math.max(1, childFinalW * 0.05);
              for (let i = 0; i < 4; i++) {
                const ch = children[i];
                if (!ch) continue;
                const dx = (i & 1) ? 1 : -1;
                const dy = (i & 2) ? 1 : -1;
                const off = lerp(0.14, 0.25, tPos) * cellW;
                const cw = lerp(0.65, 1, tPos) * (childFinalW - cPad * 2);
                this._drawRoundedTile(
                  cellCx + dx * off - cw * 0.5,
                  cellCy + dy * off - cw * 0.5,
                  cw, cw,
                  Math.min(8, cw * 0.18), ch.bg, 0.82 * childAlpha
                );
              }
            }
          } else {
            this._drawRoundedTile(
              cellLeft + pad, cellTop + pad,
              cellW - pad * 2, cellW - pad * 2,
              Math.min(10, cellW * 0.16), cell.bg, 0.82
            );
          }
        }

        // 2. Render Enlarging Parent Emoji (fades out as it breaks apart)
        if (parentAlpha > 0.015) {
          const parentDrawSize = cellW * (0.80 + 0.10 * t);
          this._drawEmoji(cell.emoji, cellCx, cellCy, parentDrawSize, parentAlpha);
        }

        // 3. Render 4 Budding / Collapsing Child Emojis during split threshold
        if (childAlpha > 0.015 && children) {
          const off = lerp(0.13, 0.25, tPos) * cellW;
          const childDrawSize = childFinalW * 0.80 * lerp(0.56, 1.0, tPos);
          for (let i = 0; i < 4; i++) {
            const ch = children[i];
            if (!ch) continue;
            const dx = (i & 1) ? 1 : -1;
            const dy = (i & 2) ? 1 : -1;
            this._drawEmoji(ch.emoji, cellCx + dx * off, cellCy + dy * off, childDrawSize, childAlpha);
          }
        }
      }
    }

    // 4. Hover & Selection Reticles
    const drawReticle = (target, stroke, lineWidth, fill) => {
      if (!target) return;
      const tN = Math.pow(2, target.z);
      const tCellW = worldPx / tN;
      const [sx, sy] = this.worldToScreen((target.x + 0.5) / tN, (target.y + 0.5) / tN);
      if (sx < -tCellW || sx > W + tCellW || sy < -tCellW || sy > H + tCellW) return;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.roundRect(sx - tCellW * 0.48, sy - tCellW * 0.48, tCellW * 0.96, tCellW * 0.96, Math.min(12, tCellW * 0.2));
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.stroke();
    };

    if (this.hoverCell) {
      drawReticle(this.hoverCell, 'rgba(255, 255, 255, 0.48)', 1.75, 'rgba(255, 255, 255, 0.06)');
    }
    if (this.selectedCell) {
      drawReticle(this.selectedCell, '#64d2ff', 2.4, 'rgba(100, 210, 255, 0.10)');
    }

    // 5. Floating OSM Place Labels (subtle, non-intrusive cartographic pills)
    if (this.showLabels && labels.length > 0) {
      ctx.globalAlpha = 1;
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const lb of labels) {
        const tw = ctx.measureText(lb.name).width;
        const pw = tw + 12;
        const ph = 18;
        ctx.fillStyle = 'rgba(7, 17, 29, 0.72)';
        ctx.beginPath();
        ctx.roundRect(lb.x - pw * 0.5, lb.y - ph * 0.5, pw, ph, 9);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = 'rgba(232, 243, 255, 0.92)';
        ctx.fillText(lb.name, lb.x, lb.y + 0.5);
      }
    }

    ctx.restore();
  }
}
