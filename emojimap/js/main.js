// Main application controller for Emoji Atlas

import { WorldDataManager } from './data.js';
import { EmojiMapRenderer, SPLIT_START } from './renderer.js';
import { BOOKMARKS } from './atlas.js';
import { weatherToEmoji } from './emoji.js';

const canvas = document.getElementById('map');
const inspectorEl = document.getElementById('inspector');
const bookmarksEl = document.getElementById('bookmarks');
const lensBar = document.getElementById('lensBar');
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');

const zoomReadout = document.getElementById('zoomReadout');
const splitStatus = document.getElementById('splitStatus');
const splitFill = document.getElementById('splitFill');
const dataStatus = document.getElementById('dataStatus');
const coordReadout = document.getElementById('coordReadout');

const btnZoomIn = document.getElementById('btnZoomIn');
const btnZoomOut = document.getElementById('btnZoomOut');
const btnGlobe = document.getElementById('btnGlobe');
const btnTint = document.getElementById('btnTint');
const btnLabels = document.getElementById('btnLabels');

let selectedData = null;
let hoveredData = null;

function formatCellScale(zoom, lat) {
  const level = Math.floor(zoom);
  const meters = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, level);
  if (meters >= 1000000) return `${(meters / 1000).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} km`;
  if (meters >= 10000) return `${(meters / 1000).toFixed(0)} km`;
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.max(1, Math.round(meters))} m`;
}

function formatCoord(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

function updateDataStatus() {
  const s = data.stats;
  if (s.mvtPending > 0) {
    dataStatus.innerHTML = `<span class="dot busy"></span>Streaming OSM (${s.mvtLoaded} tiles)`;
  } else if (s.overpassPois > 0) {
    dataStatus.innerHTML = `<span class="dot"></span>OSM + ${s.overpassPois} Street POIs`;
  } else if (s.mvtLoaded > 0) {
    dataStatus.innerHTML = `<span class="dot"></span>Live OSM (${s.mvtLoaded} tiles)`;
  } else {
    dataStatus.innerHTML = `<span class="dot busy"></span>Connecting to OSM…`;
  }
}

const data = new WorldDataManager(() => {
  renderer.markDirty();
  updateDataStatus();
  // Refresh inspector if open
  if (selectedData) {
    const fresh = data.getCell(selectedData.z, selectedData.x, selectedData.y, renderer.lens, false);
    if (fresh) {
      selectedData = fresh;
      renderInspector(fresh, true);
    }
  }
});

const renderer = new EmojiMapRenderer(canvas, data, {
  onCamera: ({ zoom, lat, lon, frac, splitProgress }) => {
    const level = Math.floor(zoom);
    zoomReadout.innerHTML = `Level <b>${level}</b> · ${formatCellScale(zoom, lat)}/cell`;
    coordReadout.textContent = formatCoord(lat, lon);
    splitFill.style.width = `${Math.round(frac * 100)}%`;

    if (level >= 20) {
      splitStatus.textContent = 'Max Detail';
      splitStatus.className = '';
      splitFill.classList.remove('active');
    } else if (frac >= SPLIT_START) {
      splitStatus.textContent = `⚡ Splitting ${Math.round(splitProgress * 100)}%`;
      splitStatus.className = 'splitting';
      splitFill.classList.add('active');
    } else {
      splitStatus.textContent = 'Enlarging';
      splitStatus.className = '';
      splitFill.classList.remove('active');
    }
    updateDataStatus();
  },
  onHover: (cell) => {
    hoveredData = cell;
    if (!selectedData) {
      renderInspector(cell, false);
    }
  },
  onSelect: (cell) => {
    selectedData = cell;
    renderInspector(cell, true);
  },
});

// Expose debug/inspection hook (matching a.gen.toys convention)
window.__emojimap = { data, renderer };

function renderInspector(cell, locked) {
  if (!cell) {
    inspectorEl.className = 'glass inspector empty';
    inspectorEl.innerHTML = '<div class="hint-text">Scroll to enlarge &amp; split emojis · Click any tile to inspect real OSM data</div>';
    return;
  }

  inspectorEl.className = 'glass inspector';
  const raw = cell.raw || {};
  const scaleStr = formatCellScale(cell.z, cell.lat);
  const w = cell.weather ? weatherToEmoji(cell.weather) : null;

  // Compact hover preview vs full locked inspector
  if (!locked) {
    inspectorEl.innerHTML = `
      <div class="insp-head">
        <div class="insp-emoji" style="background:${cell.bg}">${cell.emoji}</div>
        <div class="insp-title">
          <h2>${escapeHtml(cell.label)}</h2>
          <div class="insp-sub">${cell.flag} ${escapeHtml(cell.region)} · ${scaleStr}${w ? ` · ${w.emoji} ${Math.round(w.temp)}°C` : ''}</div>
        </div>
      </div>
      <div class="insp-reason">${escapeHtml(cell.reason)} <span style="opacity:.65">(click to pin &amp; inspect split)</span></div>
    `;
    return;
  }

  // Build real OSM landcover bars
  const metrics = [
    { name: 'Water', val: raw.water || 0, color: '#38bdf8' },
    { name: 'Forest', val: Math.min(1, (raw.wood || 0) + (raw.park || 0)), color: '#4ade80' },
    { name: 'Urban', val: Math.min(1, (raw.building || 0) * 1.6 + (raw.residential || 0) + (raw.commercial || 0)), color: '#c084fc' },
    { name: 'Farmland', val: raw.farmland || 0, color: '#a3e635' },
    { name: 'Desert/Ice', val: Math.min(1, (raw.sand || 0) + (raw.ice || 0)), color: '#fbbf24' },
  ].filter(m => m.val >= 0.03).sort((a, b) => b.val - a.val).slice(0, 4);

  const barsHtml = metrics.length ? `
    <div class="insp-bars">
      ${metrics.map(m => `
        <div class="bar-row">
          <span>${m.name}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round(m.val * 100)}%;background:${m.color}"></div></div>
          <span>${Math.round(m.val * 100)}%</span>
        </div>
      `).join('')}
    </div>
  ` : '';

  // Real named OSM features inside this cell
  const tags = [];
  if (w) tags.push(`${w.emoji} ${Math.round(w.temp)}°C ${w.label}`);
  if (raw.places) {
    for (const p of raw.places.slice(0, 2)) if (p.name) tags.push(`📍 ${p.name}`);
  }
  if (raw.peaks) {
    for (const p of raw.peaks.slice(0, 1)) if (p.name) tags.push(`🏔️ ${p.name}${p.ele ? ` (${p.ele}m)` : ''}`);
  }
  if (raw.airports) {
    for (const a of raw.airports.slice(0, 1)) tags.push(`✈️ ${a.iata || a.name}`);
  }
  const allPois = [...(raw.overpassPois || []), ...(raw.pois || [])];
  const seenPoiNames = new Set();
  for (const p of allPois) {
    const label = p.name || p.cuisine || p.sub || p.cls;
    if (label && !seenPoiNames.has(label) && tags.length < 6) {
      seenPoiNames.add(label);
      tags.push(`• ${label}`);
    }
  }

  const tagsHtml = tags.length ? `
    <div class="insp-tags">
      ${tags.map(t => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}
    </div>
  ` : '';

  // Parent collapse & 4-child break-apart preview!
  const parent = data.getParent(cell.z, cell.x, cell.y, renderer.lens);
  const children = data.getChildren(cell.z, cell.x, cell.y, renderer.lens);

  const hierHtml = `
    <div class="hierarchy">
      <div class="hier-box" id="btnGoParent" title="Zoom out to collapse into parent average emoji">
        <div class="hier-label">Collapses Into ↑</div>
        <div class="hier-parent">${parent ? parent.emoji : '✨'}</div>
      </div>
      <div class="hier-box" id="btnGoSplit" title="Zoom in to break apart into 4 detailed emojis">
        <div class="hier-label">Breaks Into ↓</div>
        <div class="hier-grid">
          ${children.length === 4 ? children.map(c => `<span>${c.emoji}</span>`).join('') : '<span>·</span><span>·</span><span>·</span><span>·</span>'}
        </div>
      </div>
    </div>
  `;

  inspectorEl.innerHTML = `
    <div class="insp-head">
      <div class="insp-emoji" style="background:${cell.bg}">${cell.emoji}</div>
      <div class="insp-title">
        <h2>${escapeHtml(cell.label)}</h2>
        <div class="insp-sub">${cell.flag} ${escapeHtml(cell.region)} · Z${cell.z} (${scaleStr})</div>
        <div class="insp-sub">${formatCoord(cell.lat, cell.lon)}</div>
      </div>
      <button class="insp-close" id="btnCloseInsp" title="Close">✕</button>
    </div>
    <div class="insp-reason">${escapeHtml(cell.reason)}</div>
    ${barsHtml}
    ${tagsHtml}
    ${hierHtml}
  `;

  document.getElementById('btnCloseInsp')?.addEventListener('click', () => {
    selectedData = null;
    renderer.selectedCell = null;
    renderer.markDirty();
    renderInspector(hoveredData, false);
  });

  document.getElementById('btnGoParent')?.addEventListener('click', () => {
    if (!parent) return;
    selectedData = parent;
    renderer.selectedCell = { z: parent.z, x: parent.x, y: parent.y };
    renderer.flyTo(parent.lat, parent.lon, Math.max(0, parent.z + 0.15), 650);
    renderInspector(parent, true);
  });

  document.getElementById('btnGoSplit')?.addEventListener('click', () => {
    if (!children.length) return;
    renderer.flyTo(cell.lat, cell.lon, Math.min(20, cell.z + 1.15), 650);
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- POPULATE QUICK BOOKMARKS ----
for (const bm of BOOKMARKS) {
  const btn = document.createElement('button');
  btn.className = 'chip';
  btn.innerHTML = `<span class="e">${bm.emoji}</span><span>${bm.name}</span>`;
  btn.addEventListener('click', () => {
    selectedData = null;
    renderer.selectedCell = null;
    renderInspector(null, false);
    renderer.flyTo(bm.lat, bm.lon, bm.zoom, 1050);
  });
  bookmarksEl.appendChild(btn);
}

// ---- LENS SWITCHER ----
lensBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.lens-btn');
  if (!btn) return;
  const lens = btn.dataset.lens;
  if (!lens) return;
  for (const el of lensBar.querySelectorAll('.lens-btn')) {
    el.classList.toggle('active', el === btn);
  }
  renderer.setLens(lens);
  if (selectedData) {
    selectedData = data.getCell(selectedData.z, selectedData.x, selectedData.y, lens, false);
    renderInspector(selectedData, true);
  }
});

// ---- ZOOM & DISPLAY TOGGLES ----
btnZoomIn.addEventListener('click', () => renderer.zoomBy(0.65));
btnZoomOut.addEventListener('click', () => renderer.zoomBy(-0.65));
btnGlobe.addEventListener('click', () => {
  selectedData = null;
  renderer.selectedCell = null;
  renderInspector(null, false);
  renderer.flyTo(15, 10, 0.1, 1100);
});

btnTint.addEventListener('click', () => {
  const next = !renderer.showTint;
  renderer.setShowTint(next);
  btnTint.classList.toggle('on', next);
});

btnLabels.addEventListener('click', () => {
  const next = !renderer.showLabels;
  renderer.setShowLabels(next);
  btnLabels.classList.toggle('on', next);
});

// ---- NOMINATIM LIVE SEARCH ----
let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length < 2) {
    searchResults.hidden = true;
    return;
  }
  searchTimer = setTimeout(async () => {
    const items = await data.searchPlace(q);
    if (!items.length) {
      searchResults.innerHTML = '<div class="search-item"><small>No matching places found</small></div>';
      searchResults.hidden = false;
      return;
    }
    searchResults.innerHTML = items.map((it, idx) => `
      <button class="search-item" data-idx="${idx}">
        <b>${escapeHtml(it.shortName)}</b>
        <small>${escapeHtml(it.name)}</small>
      </button>
    `).join('');
    searchResults.hidden = false;

    for (const el of searchResults.querySelectorAll('.search-item[data-idx]')) {
      el.addEventListener('click', () => {
        const it = items[Number(el.dataset.idx)];
        searchResults.hidden = true;
        searchInput.value = it.shortName;
        // Pick an appropriate landing zoom based on Nominatim bbox span
        let targetZ = 14.2;
        if (it.bbox) {
          const span = Math.max(Math.abs(it.bbox[1] - it.bbox[0]), Math.abs(it.bbox[3] - it.bbox[2]));
          if (span > 25) targetZ = 6.2;
          else if (span > 6) targetZ = 8.4;
          else if (span > 1.2) targetZ = 10.6;
          else if (span > 0.25) targetZ = 13.2;
          else if (span > 0.04) targetZ = 15.6;
          else targetZ = 17.2;
        }
        renderer.flyTo(it.lat, it.lon, targetZ, 1100);
      });
    }
  }, 320);
});

searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    searchResults.hidden = true;
    searchInput.blur();
  } else if (e.key === 'Enter') {
    const first = searchResults.querySelector('.search-item[data-idx]');
    if (first) first.click();
  }
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrap')) {
    searchResults.hidden = true;
  }
});

// Trigger initial weather fetch for starting world view shortly after boot
setTimeout(() => {
  const b = renderer.getVisibleBounds();
  data.fetchWeatherForBounds(b.south, b.west, b.north, b.east);
}, 900);
