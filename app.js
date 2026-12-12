import { initAtlasExplorer } from './explorer.js?v=atlas-routes-1';
import { initMapImage } from './map-image.js';
import { atlasHash, parseAtlasHash, initDirectories } from './directories.js?v=atlas-house-chart-1';
import { initRoutes, routeDistanceLabel } from './routes.js?v=atlas-routes-1';

(() => {
  'use strict';

  const CATEGORY_META = {
    continent: { label: 'ทวีป', icon: '✦' },
    capital: { label: 'เมืองหลวง / มหานคร', icon: '♛' },
    fortress: { label: 'ปราการ / กำแพง', icon: '♜' },
    port: { label: 'เมืองท่า', icon: '⚓' },
    landmark: { label: 'สถานที่สำคัญ', icon: '❖' },
    city: { label: 'เมือง / เขต', icon: '◆' },
  };

  const MAP_STYLES = {
    parchment: { asset: 'world_map_parchment.svg', label: 'กระดาษ', button: 'btn-style-parchment' },
    atlas: { asset: 'world_map_atlas.svg', label: 'ภูมิประเทศ', button: 'btn-style-atlas' },
    night: { asset: 'world_map_atlas.svg', label: 'กลางคืน', button: 'btn-night-mode' },
  };

  const state = {
    data: null,
    map: null,
    imageOverlay: null,
    markerLayer: null,
    markersById: new Map(),
    selectedPinId: null,
    showAllZoom: false,
    activeCategories: new Set(['continent', 'capital', 'fortress', 'port', 'city', 'landmark']),
    canonFilter: 'all',
    // Lore Drawer history
    history: [],
    historyIdx: -1,
    // Measure mode
    measureActive: false,
    measurePoints: [],
    measureLine: null,
    measureDots: [],
    // Pin editor mode
    editorActive: false,
    pinOverrides: {},
    explorer: null,
    routes: null,
    directory: null,
    section: 'map',
  };

  function loadStoredOverrides() {
    try {
      const raw = localStorage.getItem('atlas_pin_overrides');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') state.pinOverrides = parsed;
      }
    } catch (_) {}
  }

  function saveStoredOverrides() {
    try {
      localStorage.setItem('atlas_pin_overrides', JSON.stringify(state.pinOverrides));
    } catch (_) {}
  }

  // Convert (x, y) in SVG space (top-left origin, 0..W, 0..H) to Leaflet CRS.Simple LatLng
  function toLatLng(x, y) {
    const h = state.data.meta.height;
    return L.latLng(h - y, x);
  }

  function fromLatLng(latlng) {
    const h = state.data.meta.height;
    return {
      x: Math.round(latlng.lng * 100) / 100,
      y: Math.round((h - latlng.lat) * 100) / 100,
    };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let buf = '';
    let wikiDepth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\' && i + 1 < s.length && s[i + 1] === '|') {
        buf += '|';
        i++;
        continue;
      }
      if (s.slice(i, i + 2) === '[[') {
        wikiDepth++;
        buf += '[[';
        i++;
        continue;
      }
      if (s.slice(i, i + 2) === ']]' && wikiDepth > 0) {
        wikiDepth--;
        buf += ']]';
        i++;
        continue;
      }
      if (s[i] === '|' && wikiDepth === 0) {
        cells.push(buf.trim());
        buf = '';
        continue;
      }
      buf += s[i];
    }
    cells.push(buf.trim());
    return cells;
  }

  function renderInlineMarkdown(raw) {
    let text = escapeHtml(raw);
    // Footnote refs [^1]
    text = text.replace(/\[\^([^\]]+)\]/g, (_, id) =>
      `<a class="fn-ref" data-fn="${escapeHtml(id)}" title="ดูเชิงอรรถ ${escapeHtml(id)}">[${escapeHtml(id)}]</a>`
    );
    // Markdown links [label](url)
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer" class="wikilink">$1 ↗</a>'
    );
    // Wikilinks [[target|alias]] or [[target\|alias]] or [[target]]
    text = text.replace(/\[\[([^\[\]]+)\]\]/g, (_, inner) => {
      const parts = inner.split(/\\?\|/);
      const targetRaw = parts[0]
        .split('#')[0]
        .replace(/\\+$/, '')
        .replace(/&amp;/g, '&')
        .trim();
      const label = (parts.slice(1).join('|') || targetRaw).trim();
      const key = targetRaw.toLowerCase();
      const match = state.data.linkIndex[key];
      if (match && match.loreId) {
        const cls = match.pinId ? 'wikilink has-pin' : 'wikilink';
        const href = `#lore=${encodeURIComponent(match.loreId)}`;
        return `<a href="${href}" class="${cls}" data-lore-id="${escapeHtml(match.loreId)}" data-pin-id="${escapeHtml(match.pinId || '')}">${label}</a>`;
      }
      return `<span class="wikilink-unresolved">${label}</span>`;
    });
    // Bold & Italic & Code
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
    return text;
  }

  function renderMarkdown(md) {
    if (!md) return '';
    const lines = md.split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trimEnd();
      const trimmed = line.trim();

      if (!trimmed || trimmed === '---') {
        i++;
        continue;
      }

      // Headings
      const hm = trimmed.match(/^(#{2,4})\s+(.+)$/);
      if (hm) {
        const level = hm[1].length;
        out.push(`<h${level}>${renderInlineMarkdown(hm[2])}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const buf = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          buf.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${renderInlineMarkdown(buf.join(' '))}</blockquote>`);
        continue;
      }

      // Table
      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|\s*:?-{2,}/.test(lines[i + 1].trim())) {
        const headers = splitTableRow(trimmed);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(splitTableRow(lines[i].trim()));
          i++;
        }
        let html = '<table class="lore-table"><thead><tr>' +
          headers.map(h => `<th>${renderInlineMarkdown(h)}</th>`).join('') +
          '</tr></thead><tbody>';
        for (const r of rows) {
          html += '<tr>' + r.map(c => `<td>${renderInlineMarkdown(c)}</td>`).join('') + '</tr>';
        }
        html += '</tbody></table>';
        out.push(html);
        continue;
      }

      // Unordered list
      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^[-*]\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      // Paragraph
      const pBuf = [trimmed];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{2,4}\s|[-*]\s|\d+\.\s|\||>|---)/.test(lines[i].trim())
      ) {
        pBuf.push(lines[i].trim());
        i++;
      }
      out.push(`<p>${renderInlineMarkdown(pBuf.join(' '))}</p>`);
    }
    return out.join('\n');
  }

  function canonBadgeHtml(status) {
    if (status === 'canon') return '<span class="badge badge-canon">Canon</span>';
    if (status === 'proposal') return '<span class="badge badge-proposal">Proposal</span>';
    return '<span class="badge badge-mixed">Canon + Proposal</span>';
  }

  function openLore(loreId, pushHistory = true, flyToPin = false) {
    const entry = state.data.lore[loreId];
    if (!entry) return;

    if (pushHistory) {
      state.history = state.history.slice(0, state.historyIdx + 1);
      state.history.push(loreId);
      state.historyIdx = state.history.length - 1;
    }

    const pinEntry = state.data.pins.find(p => p.loreId === loreId);
    const related = state.directory?.related(entry);

    const flyBtn = document.getElementById('btn-fly-pin');
    if (pinEntry) {
      flyBtn.classList.remove('hidden');
      flyBtn.dataset.pinId = pinEntry.id;
    } else {
      flyBtn.classList.add('hidden');
    }

    document.getElementById('btn-lore-back').disabled = state.historyIdx <= 0;
    document.getElementById('btn-lore-forward').disabled = state.historyIdx >= state.history.length - 1;

    const infoboxHtml = entry.infobox && entry.infobox.length
      ? `<table class="infobox-card"><tbody>${entry.infobox.map(row =>
          `<tr><th>${renderInlineMarkdown(row.label)}</th><td>${renderInlineMarkdown(row.value)}</td></tr>`
        ).join('')}</tbody></table>`
      : '';

    const footnotesHtml = entry.footnotes && entry.footnotes.length
      ? `<details class="footnotes-box" id="lore-footnotes"><summary>หมายเหตุและเชิงอรรถ (${entry.footnotes.length})</summary><ol>${
          entry.footnotes.map(fn =>
            `<li id="fn-${escapeHtml(fn.id)}"><strong>[^${escapeHtml(fn.id)}]</strong> ${renderInlineMarkdown(fn.text)}</li>`
          ).join('')
        }</ol></details>`
      : '';

    const container = document.getElementById('drawer-content');
    container.innerHTML = `
      <h2 class="lore-title-th" tabindex="-1">${escapeHtml(entry.titleTh || entry.title)}</h2>
      ${entry.titleEn ? `<div class="lore-title-en">${escapeHtml(entry.titleEn)}</div>` : ''}
      <div class="badge-row">
        ${canonBadgeHtml(entry.canonStatus)}
        <span class="badge badge-folder">${escapeHtml(entry.folder)}</span>
      </div>
      ${entry.image ? `<img class="lore-image" src="${escapeHtml(entry.image)}" alt="${escapeHtml(entry.titleTh || entry.title)}" decoding="async">` : ''}
      ${infoboxHtml}
      <div class="lore-body">${renderMarkdown(entry.bodyMarkdown)}</div>
      ${footnotesHtml}
      ${related ? `<section class="lore-relationships"><h3>บทความที่เชื่อมโยง</h3>${related}</section>` : ''}
    `;

    container.scrollTop = 0;
    document.getElementById('lore-drawer').classList.remove('hidden');
    if (flyToPin && pinEntry && state.section === 'map') focusPin(pinEntry.id);

    const route = parseAtlasHash(window.location.hash);
    const nextHash = retainDirectoryOptions(atlasHash(state.section, loreId, route.loreId === loreId ? route.pinId : ''));
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }

  function focusPin(pinId) {
    const pin = state.data.pins.find(p => p.id === pinId);
    if (!pin) return;
    state.selectedPinId = pinId;
    const pos = getPinCoords(pin);
    const targetZoom = Math.max(state.map.getZoom(), pin.minZoom, pin.category === 'continent' ? 0 : 1.2);
    const map = state.map;
    const drawer = document.getElementById('lore-drawer');
    const target = map.project(toLatLng(pos.x, pos.y), targetZoom);
    if (!drawer.classList.contains('hidden')) {
      if (window.matchMedia('(max-width: 830px)').matches) {
        target.y += drawer.offsetHeight / 2;
      } else {
        target.x += drawer.offsetWidth / 2;
      }
    }
    map.flyTo(map.unproject(target, targetZoom), targetZoom, { duration: 0.7 });
    refreshPinsVisibility();
  }

  function getPinCoords(pin) {
    const ov = state.pinOverrides[pin.id];
    if (ov && typeof ov.x === 'number' && typeof ov.y === 'number') {
      return { x: ov.x, y: ov.y };
    }
    return { x: pin.x, y: pin.y };
  }

  function createPinIcon(pin) {
    const meta = CATEGORY_META[pin.category] || CATEGORY_META.city;
    const isCont = pin.category === 'continent';
    const selectedCls = state.selectedPinId === pin.id ? 'selected' : '';
    const iconInner = isCont
      ? `${escapeHtml(pin.nameTh.replace(/^ทวีป/, ''))}<span class="pin-region-name">${escapeHtml(pin.nameEn.replace(/ Continent$/i, ''))}</span>`
      : meta.icon;
    const labelHtml = isCont ? '' : `<div class="atlas-pin-label">${escapeHtml(pin.nameTh)}</div>`;

    return L.divIcon({
      className: 'atlas-pin-wrapper',
      iconSize: [0, 0],
      html: `<div class="atlas-pin cat-${pin.category} ${selectedCls}">
        <div class="atlas-pin-icon">${iconInner}</div>
        ${labelHtml}
      </div>`,
    });
  }

  function shouldShowPin(pin, zoom) {
    if (!state.activeCategories.has(pin.category)) return false;
    if (state.canonFilter !== 'all' && pin.canonStatus !== state.canonFilter) return false;
    if (state.editorActive || state.showAllZoom) return true;
    if (pin.category === 'continent') return zoom < 1.5 || state.selectedPinId === pin.id;
    return zoom >= pin.minZoom || state.selectedPinId === pin.id;
  }

  function refreshPinsVisibility() {
    const zoom = state.map.getZoom();
    for (const pin of state.data.pins) {
      const marker = state.markersById.get(pin.id);
      if (!marker) continue;
      marker.setIcon(createPinIcon(pin));
      const visible = shouldShowPin(pin, zoom);
      if (visible && !state.markerLayer.hasLayer(marker)) {
        state.markerLayer.addLayer(marker);
      } else if (!visible && state.markerLayer.hasLayer(marker)) {
        state.markerLayer.removeLayer(marker);
      }
      if (marker.dragging) {
        if (state.editorActive) marker.dragging.enable();
        else marker.dragging.disable();
      }
    }
    requestAnimationFrame(declutterLabels);
  }

  // Pin labels that would collide with an earlier (higher-priority) label or pin are faded out;
  // the full name stays available in the hover tooltip.
  const LABEL_PRIORITY = { capital: 0, fortress: 1, port: 2, city: 3, landmark: 4 };
  function declutterLabels() {
    const entries = [];
    for (const pin of state.data.pins) {
      const marker = state.markersById.get(pin.id);
      if (!marker || !state.markerLayer.hasLayer(marker)) continue;
      const el = marker.getElement();
      if (!el) continue;
      const label = el.querySelector('.atlas-pin-label');
      const icon = el.querySelector('.atlas-pin-icon');
      if (label) label.classList.remove('label-hidden');
      const rank = state.selectedPinId === pin.id ? -1 : (LABEL_PRIORITY[pin.category] ?? 5);
      entries.push({ pin, label, icon, rank });
    }
    const pad = 2;
    const overlaps = (a, b) => a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top;
    const placed = entries.filter(e => e.icon).map(e => ({ rect: e.icon.getBoundingClientRect(), id: e.pin.id }));
    entries.sort((a, b) => a.rank - b.rank);
    for (const entry of entries) {
      if (!entry.label) continue;
      const rect = entry.label.getBoundingClientRect();
      const blocked = placed.some(other => other.id !== entry.pin.id && overlaps(rect, other.rect));
      if (blocked) entry.label.classList.add('label-hidden');
      else placed.push({ rect, id: `${entry.pin.id}:label` });
    }
  }

  function initMapLabels(labels) {
    state.map.createPane('labelsPane');
    const pane = state.map.getPane('labelsPane');
    pane.style.zIndex = 450;
    pane.style.pointerEvents = 'none';
    state.mapLabels = labels.map(label => {
      const lore = label.lore ? state.data.linkIndex[label.lore.toLowerCase()] : null;
      const loreId = lore?.loreId || '';
      const title = label.nameEn ? `${label.nameTh} (${label.nameEn})` : label.nameTh;
      const marker = L.marker(toLatLng(label.x, label.y), {
        pane: 'labelsPane',
        interactive: Boolean(loreId),
        keyboard: false,
        icon: L.divIcon({
          className: 'map-label-wrapper',
          iconSize: [0, 0],
          html: `<div class="map-label kind-${escapeHtml(label.kind)}${loreId ? ' is-link' : ''}" style="--rotate:${Number(label.rotate) || 0}deg"`
            + `${loreId ? ` title="${escapeHtml(title)} — เปิดบทความ"` : ''}>`
            + `<span class="map-label-th">${escapeHtml(label.nameTh)}</span>`
            + `<span class="map-label-en">${escapeHtml(label.nameEn || '')}</span></div>`,
        }),
      });
      if (loreId) marker.on('click', () => openLore(loreId));
      return { label, marker };
    });
    refreshMapLabels();
  }

  // Named rivers, ranges, forests, lakes and landforms from data/map-features.json.
  const FEATURE_LABEL_KIND = {
    river: 'river', wadi: 'river', canal: 'river', lake: 'lake',
    range: 'range', peak: 'range', volcano: 'range',
    forest: 'forest', marsh: 'forest', landform: 'landform',
  };
  function featureLabels(features) {
    const upright = angle => {
      let a = ((angle + 180) % 360 + 360) % 360 - 180;
      if (a > 90) a -= 180;
      if (a < -90) a += 180;
      return Math.round(a);
    };
    const alongLine = points => {
      const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
      let remaining = lengths.reduce((sum, len) => sum + len, 0) / 2;
      for (let i = 0; i < lengths.length; i++) {
        if (remaining <= lengths[i]) {
          const [x1, y1] = points[i];
          const [x2, y2] = points[i + 1];
          const t = remaining / lengths[i];
          return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, rotate: upright(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI) };
        }
        remaining -= lengths[i];
      }
      return { x: points[0][0], y: points[0][1], rotate: 0 };
    };
    return features.filter(f => f.nameTh).map(f => {
      let place = { x: f.x, y: f.y, rotate: 0 };
      if (f.points && f.kind !== 'lake') place = alongLine(f.points);
      else if (f.blobs) place = { x: f.blobs[0][0], y: f.blobs[0][1], rotate: 0 };
      else if (f.points) {
        const n = f.points.length;
        place = { x: f.points.reduce((s, p) => s + p[0], 0) / n, y: f.points.reduce((s, p) => s + p[1], 0) / n, rotate: 0 };
      }
      return {
        kind: FEATURE_LABEL_KIND[f.kind] || 'landform',
        nameTh: f.nameTh,
        nameEn: f.nameEn,
        lore: f.lore,
        x: f.label?.x ?? place.x,
        y: f.label?.y ?? place.y,
        rotate: f.label?.rotate ?? place.rotate,
        minZoom: f.label?.minZoom ?? f.minZoom,
      };
    });
  }

  function refreshMapLabels() {
    if (!state.mapLabels) return;
    const zoom = state.map.getZoom();
    // Labels grow gently with zoom, like lettering printed on the sheet.
    state.map.getContainer().style.setProperty('--label-scale', Math.min(2.4, Math.max(.7, 2 ** (zoom * .45))).toFixed(3));
    for (const { label, marker } of state.mapLabels) {
      const show = zoom >= (label.minZoom ?? -10) && zoom <= (label.maxZoom ?? 10);
      if (show && !state.map.hasLayer(marker)) marker.addTo(state.map);
      else if (!show && state.map.hasLayer(marker)) marker.remove();
    }
  }

  function initMarkers() {
    state.markerLayer = L.layerGroup().addTo(state.map);
    for (const pin of state.data.pins) {
      const pos = getPinCoords(pin);
      const marker = L.marker(toLatLng(pos.x, pos.y), {
        icon: createPinIcon(pin),
        draggable: state.editorActive,
        alt: pin.nameTh,
        title: pin.nameTh,
      });

      const title = pin.nameEn ? `${pin.nameTh} (${pin.nameEn})` : pin.nameTh;
      const tip = pin.tooltip && pin.tooltip !== title ? `<br><span style="color:#9fa6b2">${escapeHtml(pin.tooltip)}</span>` : '';
      marker.bindTooltip(`<strong>${escapeHtml(title)}</strong>${tip}`, {
        className: 'atlas-tooltip',
        direction: 'top',
        offset: [0, -14],
      });

      marker.on('click', () => {
        if (state.measureActive) {
          addMeasurePoint(marker.getLatLng());
          return;
        }
        state.selectedPinId = pin.id;
        refreshPinsVisibility();
        if (pin.loreId) {
          openLore(pin.loreId, true, false);
        }
      });

      marker.on('dragend', () => {
        const coords = fromLatLng(marker.getLatLng());
        state.pinOverrides[pin.id] = coords;
        saveStoredOverrides();
        state.explorer?.refresh();
        document.getElementById('editor-coords').textContent = `${pin.id}: x=${coords.x}, y=${coords.y}`;
      });

      state.markersById.set(pin.id, marker);
    }
    refreshPinsVisibility();
  }

  function initMap() {
    const { width, height } = state.data.meta;
    const bounds = [[0, 0], [height, width]];

    state.map = L.map('map', {
      crs: L.CRS.Simple,
      minZoom: -3.6,
      maxZoom: 4,
      zoomSnap: 0.1,
      zoomDelta: 0.5,
      maxBounds: [[-200, -300], [height + 200, width + 300]],
      maxBoundsViscosity: 0.7,
      attributionControl: false,
      zoomControl: false,
    });

    state.imageOverlay = L.imageOverlay('assets/world_map_parchment.svg?v=atlas-relief-2', bounds).addTo(state.map);
    fitWorld();

    state.map.on('dragstart', () => {
      const active = document.querySelector('.continent-pill.active');
      if (active) {
        active.classList.remove('active');
        active.setAttribute('aria-pressed', 'false');
      }
    });
    state.map.on('zoomend', () => {
      refreshPinsVisibility();
      refreshMapLabels();
      updateCamera();
    });
    state.map.on('resize', () => {
      if (document.querySelector('.continent-pill.active')?.dataset.region === 'world'
        && document.getElementById('lore-drawer').classList.contains('hidden')) fitWorld();
      updateCamera();
    });
    updateCamera();
    state.map.on('click', (e) => {
      if (state.measureActive) {
        addMeasurePoint(e.latlng);
      }
    });
  }

  function fitWorld() {
    const { width, height } = state.data.meta;
    state.map.fitBounds([[35, 55], [height - 30, width - 45]], {
      paddingTopLeft: [0, 0],
      paddingBottomRight: [0, 100],
    });
  }

  function updateCamera() {
    const zoom = state.map.getZoom();
    document.getElementById('btn-zoom-in').disabled = zoom >= state.map.getMaxZoom();
    document.getElementById('btn-zoom-out').disabled = zoom <= state.map.getMinZoom();
    const kmPerScreenPixel = state.data.meta.kmPerPx / state.map.getZoomScale(zoom, 0);
    const maxKm = 115 * kmPerScreenPixel;
    const step = 10 ** Math.floor(Math.log10(maxKm));
    const scaleKm = [5, 2, 1].map(n => n * step).find(n => n <= maxKm);
    const scale = document.getElementById('map-scale-value');
    scale.textContent = `${scaleKm.toLocaleString('th-TH')} กม.`;
    scale.style.width = `${scaleKm / kmPerScreenPixel}px`;
  }

  function setMapStyle(style) {
    const appearance = MAP_STYLES[style];
    state.imageOverlay.setUrl(`assets/${appearance.asset}?v=atlas-relief-2`);
    const map = document.getElementById('map');
    map.classList.toggle('terrain', style !== 'parchment');
    map.classList.toggle('night-filter', style === 'night');
    document.getElementById('current-style').textContent = appearance.label;
    const swatch = document.getElementById('style-swatch');
    swatch.classList.toggle('terrain', style === 'atlas');
    swatch.classList.toggle('night', style === 'night');
    for (const { button } of Object.values(MAP_STYLES)) {
      const control = document.getElementById(button);
      control.classList.toggle('active', button === appearance.button);
      control.setAttribute('aria-pressed', String(button === appearance.button));
    }
  }

  function initContinentBar() {
    const bar = document.getElementById('continent-bar');
    for (const c of state.data.continents) {
      const btn = document.createElement('button');
      btn.className = 'continent-pill';
      btn.textContent = c.nameTh;
      btn.dataset.region = c.id;
      btn.setAttribute('aria-pressed', String(c.id === 'world'));
      btn.title = c.nameEn;
      btn.addEventListener('click', () => {
        closeLore();
        if (c.id === 'world') {
          fitWorld();
        } else {
          state.map.flyTo(toLatLng(c.x, c.y), c.zoom, { duration: 0.75 });
        }
        bar.querySelectorAll('.continent-pill').forEach(b => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
      });
      bar.appendChild(btn);
    }
    if (bar.firstChild) bar.firstChild.classList.add('active');
  }

  // Measure Distance Tool
  function updateMeasureUI() {
    let pxTotal = 0;
    for (let i = 1; i < state.measurePoints.length; i++) {
      const a = state.measurePoints[i - 1];
      const b = state.measurePoints[i];
      pxTotal += Math.hypot(b.lng - a.lng, b.lat - a.lat);
    }
    const km = Math.round(pxTotal * state.data.meta.kmPerPx);
    const from = document.getElementById('measure-from').value;
    const to = document.getElementById('measure-to').value;
    const namedPair = Boolean(from && to && from !== to);
    const canon = document.getElementById('measure-canon');
    canon.textContent = routeDistanceLabel(state.data.routes ?? [], from, to);
    canon.classList.toggle('hidden', !canon.textContent);
    document.getElementById('measure-same-place').classList.toggle('hidden', !from || from !== to);
    document.getElementById('measure-distance-label').textContent = namedPair ? 'ระยะเส้นตรงบนแผนที่' : 'ระยะตามจุดที่ปัก';
    document.getElementById('measure-km').textContent = km.toLocaleString('th-TH');
    document.getElementById('travel-foot').textContent = `${Math.max(0, Math.round(km / 30))} วัน`;
    document.getElementById('travel-army').textContent = `${Math.max(0, Math.round(km / 20))} วัน`;
    document.getElementById('travel-horse').textContent = `${Math.max(0, Math.round(km / 60))} วัน`;
    document.getElementById('travel-ship').textContent = `${Math.max(0, Math.round(km / 150))} วัน`;
  }

  function redrawMeasure() {
    if (state.measureLine) state.map.removeLayer(state.measureLine);
    state.measureLine = null;
    for (const dot of state.measureDots) state.map.removeLayer(dot);
    state.measureDots = [];

    if (!state.measureActive) return;

    if (state.measurePoints.length > 1) {
      state.measureLine = L.polyline(state.measurePoints, {
        color: '#f5cd62',
        weight: 3,
        dashArray: '8, 6',
        interactive: false,
      }).addTo(state.map);
    }
    for (const pt of state.measurePoints) {
      const dot = L.circleMarker(pt, {
        radius: 5,
        color: '#f5cd62',
        fillColor: '#161b22',
        fillOpacity: 1,
        weight: 2,
        interactive: false,
      }).addTo(state.map);
      state.measureDots.push(dot);
    }
    updateMeasureUI();
  }

  function addMeasurePoint(latlng) {
    clearMeasureEndpoints();
    state.measurePoints.push(latlng);
    redrawMeasure();
  }

  function clearMeasureEndpoints() {
    document.getElementById('measure-from').value = '';
    document.getElementById('measure-to').value = '';
  }

  function initMeasureEndpoints() {
    const from = document.getElementById('measure-from');
    const to = document.getElementById('measure-to');
    const places = state.data.pins.filter(pin => pin.category !== 'continent')
      .sort((a, b) => a.nameTh.localeCompare(b.nameTh, 'th'));
    for (const select of [from, to]) {
      select.add(new Option('เลือกสถานที่', ''));
      for (const pin of places) {
        const label = pin.nameEn ? `${pin.nameTh} (${pin.nameEn})` : pin.nameTh;
        select.add(new Option(label, pin.id));
      }
      select.addEventListener('change', () => {
        const ids = new Set([from.value, to.value]);
        ids.delete('');
        state.measurePoints = [...ids].map(id => state.markersById.get(id).getLatLng());
        redrawMeasure();
        if (state.measurePoints.length === 2) {
          const panel = document.getElementById('measure-hud');
          const leftPadding = window.matchMedia('(max-width: 620px)').matches ? 30 : panel.offsetWidth + 35;
          state.map.fitBounds(L.latLngBounds(state.measurePoints), {
            paddingTopLeft: [leftPadding, 70],
            paddingBottomRight: [30, 100],
            maxZoom: 3.5,
          });
        }
      });
    }
  }

  function toggleMeasure(forceState) {
    state.measureActive = typeof forceState === 'boolean' ? forceState : !state.measureActive;
    document.getElementById('btn-measure').classList.toggle('active', state.measureActive);
    document.getElementById('btn-measure').setAttribute('aria-pressed', String(state.measureActive));
    document.getElementById('measure-hud').classList.toggle('hidden', !state.measureActive);
    document.getElementById('map').style.cursor = state.measureActive ? 'crosshair' : '';
    if (state.measureActive && state.editorActive) toggleEditor(false);
    if (state.measureActive) state.routes?.close();
    redrawMeasure();
  }

  function toggleEditor(forceState) {
    state.editorActive = typeof forceState === 'boolean' ? forceState : !state.editorActive;
    document.getElementById('btn-edit-pins').classList.toggle('active', state.editorActive);
    document.getElementById('btn-edit-pins').setAttribute('aria-pressed', String(state.editorActive));
    document.getElementById('editor-hud').classList.toggle('hidden', !state.editorActive);
    if (state.editorActive && state.measureActive) toggleMeasure(false);
    if (state.editorActive) state.routes?.close();
    refreshPinsVisibility();
  }

  function initSearch() {
    const input = document.getElementById('search-input');
    const dropdown = document.getElementById('search-results');

    function renderResults(query) {
      const q = query.trim().toLowerCase();
      if (!q) {
        dropdown.classList.add('hidden');
        dropdown.innerHTML = '';
        return;
      }

      const pinMatches = state.data.pins.filter(p =>
        p.nameTh.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        (p.tooltip && p.tooltip.toLowerCase().includes(q))
      ).slice(0, 8);

      const pinnedLoreIds = new Set(pinMatches.map(p => p.loreId).filter(Boolean));
      const loreMatches = Object.values(state.data.lore).filter(l =>
        !pinnedLoreIds.has(l.id) && (
          l.title.toLowerCase().includes(q) ||
          l.titleTh.toLowerCase().includes(q) ||
          l.titleEn.toLowerCase().includes(q) ||
          l.tags.some(t => t.toLowerCase().includes(q))
        )
      ).slice(0, 10);

      if (!pinMatches.length && !loreMatches.length) {
        dropdown.innerHTML = '<div class="search-item"><span class="search-item-sub">ไม่พบข้อมูลที่ตรงกัน</span></div>';
        dropdown.classList.remove('hidden');
        return;
      }

      let html = '';
      if (pinMatches.length) {
        html += '<div class="search-group-label">สถานที่บนแผนที่</div>';
        for (const p of pinMatches) {
          const meta = CATEGORY_META[p.category] || CATEGORY_META.city;
          html += `<button type="button" class="search-item" data-pin-id="${escapeHtml(p.id)}" data-lore-id="${escapeHtml(p.loreId || '')}">
            <div>
              <div class="search-item-title">${meta.icon} ${escapeHtml(p.nameTh)}</div>
              <div class="search-item-sub">${escapeHtml(p.nameEn || meta.label)}</div>
            </div>
            ${canonBadgeHtml(p.canonStatus)}
          </button>`;
        }
      }
      if (loreMatches.length) {
        html += '<div class="search-group-label">คลังข้อมูล Lore (ตัวตน / ตระกูล / ศาสนา / ยุคสมัย)</div>';
        for (const l of loreMatches) {
          html += `<button type="button" class="search-item" data-lore-id="${escapeHtml(l.id)}">
            <div>
              <div class="search-item-title">${escapeHtml(l.titleTh || l.title)}</div>
              <div class="search-item-sub">${escapeHtml(l.folder)} ${l.titleEn ? '• ' + escapeHtml(l.titleEn) : ''}</div>
            </div>
            ${canonBadgeHtml(l.canonStatus)}
          </button>`;
        }
      }

      dropdown.innerHTML = html;
      dropdown.classList.remove('hidden');
    }

    input.addEventListener('input', () => renderResults(input.value));
    input.addEventListener('keydown', (e) => {
      if (dropdown.classList.contains('hidden')) return;
      const first = dropdown.querySelector('button');
      if (first && ['Enter', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        if (e.key === 'Enter') first.click();
        else first.focus();
      }
    });
    input.addEventListener('focus', () => { if (input.value.trim()) renderResults(input.value); });

    dropdown.addEventListener('click', (e) => {
      const item = e.target.closest('.search-item');
      if (!item) return;
      const pinId = item.dataset.pinId;
      const loreId = item.dataset.loreId;
      dropdown.classList.add('hidden');
      if (loreId) openLore(loreId, true, Boolean(pinId));
      else if (pinId) focusPin(pinId);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap')) dropdown.classList.add('hidden');
    });

    document.addEventListener('keydown', (e) => {
      if ((e.key === '/' && !e.target.matches?.('input, textarea, [contenteditable]')) ||
          ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        input.focus();
      } else if (e.key === 'Escape') {
        dropdown.classList.add('hidden');
        if (!document.querySelector('.popover:not(.hidden)')) closeLore();
      }
    });
  }

  function retainDirectoryOptions(hash) {
    if (state.section === 'map') return hash;
    const options = new URLSearchParams(window.location.hash.slice(1));
    const next = new URLSearchParams(hash.slice(1));
    for (const key of ['q', 'house', 'era', 'image']) {
      if (options.has(key)) next.set(key, options.get(key));
    }
    return `#${next}`;
  }

  function closeLore() {
    document.getElementById('lore-drawer').classList.add('hidden');
    if (parseAtlasHash(window.location.hash).loreId) {
      window.history.replaceState(null, '', retainDirectoryOptions(atlasHash(state.section)));
    }
    if (state.selectedPinId) {
      state.selectedPinId = null;
      refreshPinsVisibility();
    }
  }

  function bindPopover(buttonId, panelId) {
    const button = document.getElementById(buttonId);
    const panel = document.getElementById(panelId);
    const show = (open) => {
      panel.classList.toggle('hidden', !open);
      button.setAttribute('aria-expanded', String(open));
    };
    button.addEventListener('click', () => show(panel.classList.contains('hidden')));
    document.addEventListener('click', (e) => {
      if (!button.contains(e.target) && !panel.contains(e.target)) show(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel.classList.contains('hidden')) {
        show(false);
        button.focus();
      }
    });
    return () => show(false);
  }

  function bindUIEvents() {
    const hideStyles = bindPopover('btn-map-style', 'style-popover');
    for (const [style, { button }] of Object.entries(MAP_STYLES)) {
      document.getElementById(button).addEventListener('click', () => {
        setMapStyle(style);
        hideStyles();
        document.getElementById('btn-map-style').focus();
      });
    }
    document.getElementById('btn-zoom-in').addEventListener('click', () => state.map.zoomIn());
    document.getElementById('btn-zoom-out').addEventListener('click', () => state.map.zoomOut());

    bindPopover('btn-filter', 'filter-popover');
    const popover = document.getElementById('filter-popover');
    popover.querySelectorAll('input[data-cat]').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) state.activeCategories.add(cb.dataset.cat);
        else state.activeCategories.delete(cb.dataset.cat);
        refreshPinsVisibility();
      });
    });
    document.getElementById('canon-filter').addEventListener('change', (e) => {
      state.canonFilter = e.target.value;
      refreshPinsVisibility();
    });
    document.getElementById('toggle-all-zoom').addEventListener('change', (e) => {
      state.showAllZoom = e.target.checked;
      refreshPinsVisibility();
    });

    // Measure
    initMeasureEndpoints();
    document.getElementById('btn-measure').addEventListener('click', () => toggleMeasure());
    document.getElementById('btn-measure-close').addEventListener('click', () => toggleMeasure(false));
    document.getElementById('btn-measure-undo').addEventListener('click', () => {
      clearMeasureEndpoints();
      state.measurePoints.pop();
      redrawMeasure();
    });
    document.getElementById('btn-measure-clear').addEventListener('click', () => {
      clearMeasureEndpoints();
      state.measurePoints = [];
      redrawMeasure();
    });

    // Pin Editor
    document.getElementById('btn-edit-pins').addEventListener('click', () => toggleEditor());
    document.getElementById('btn-editor-close').addEventListener('click', () => toggleEditor(false));
    document.getElementById('btn-export-pins').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.pinOverrides, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pin_overrides.json';
      a.click();
      URL.revokeObjectURL(url);
    });
    document.getElementById('btn-copy-pins').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(state.pinOverrides, null, 2));
        document.getElementById('editor-coords').textContent = 'คัดลอก JSON ลงคลิปบอร์ดแล้ว!';
      } catch (_) {}
    });
    document.getElementById('btn-reset-pins').addEventListener('click', () => {
      state.pinOverrides = {};
      saveStoredOverrides();
      for (const pin of state.data.pins) {
        const m = state.markersById.get(pin.id);
        if (m) m.setLatLng(toLatLng(pin.x, pin.y));
      }
      state.explorer?.refresh();
      document.getElementById('editor-coords').textContent = 'รีเซ็ตพิกัดกลับเป็นค่าเริ่มต้นแล้ว';
    });

    // Lore Drawer navigation & wikilinks
    document.getElementById('btn-drawer-close').addEventListener('click', closeLore);
    document.getElementById('btn-lore-back').addEventListener('click', () => {
      if (state.historyIdx > 0) {
        state.historyIdx--;
        openLore(state.history[state.historyIdx], false, false);
      }
    });
    document.getElementById('btn-lore-forward').addEventListener('click', () => {
      if (state.historyIdx < state.history.length - 1) {
        state.historyIdx++;
        openLore(state.history[state.historyIdx], false, false);
      }
    });
    document.getElementById('btn-fly-pin').addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.pinId;
      if (!pid) return;
      if (state.section === 'map') focusPin(pid);
      else window.location.hash = atlasHash('map', state.history[state.historyIdx], pid);
    });

    document.getElementById('drawer-content').addEventListener('click', (e) => {
      const wl = e.target.closest('a.wikilink[data-lore-id]');
      if (wl) {
        e.preventDefault();
        const lid = wl.dataset.loreId;
        const pid = wl.dataset.pinId;
        openLore(lid, true, Boolean(pid));
        return;
      }
      const fn = e.target.closest('a.fn-ref[data-fn]');
      if (fn) {
        e.preventDefault();
        const details = document.getElementById('lore-footnotes');
        if (details) {
          details.open = true;
          const target = document.getElementById(`fn-${fn.dataset.fn}`);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    });
  }

  async function boot() {
    const incoming = parseAtlasHash(window.location.hash).section;
    if (incoming !== 'map') {
      document.getElementById('map-view').classList.add('offstage');
      document.getElementById('atlas-pages').classList.remove('hidden');
      document.getElementById('atlas-pages').setAttribute('aria-busy', 'true');
      document.getElementById('directory-count').textContent = 'กำลังโหลดข้อมูล…';
    }
    loadStoredOverrides();
    const familyRequest = fetch('data/character-family-tree.json?v=atlas-family-base-1')
      .then(response => response.ok ? response.json() : []).catch(() => []);
    const labelsRequest = fetch('data/map-labels.json?v=atlas-labels-3')
      .then(response => response.ok ? response.json() : { labels: [] }).catch(() => ({ labels: [] }));
    const featuresRequest = fetch('data/map-features.json?v=atlas-features-1')
      .then(response => response.ok ? response.json() : { features: [] }).catch(() => ({ features: [] }));
    const res = await fetch('data/atlas-data.json?v=atlas-routes-1');
    if (!res.ok) throw new Error(`Atlas data: ${res.status}`);
    state.data = await res.json();
    document.getElementById('atlas-stats').textContent =
      `${state.data.meta.pinCount} หมุดสถานที่ • ${state.data.meta.loreCount} บทความ Lore`;

    initMap();
    initMapLabels([...((await labelsRequest).labels ?? []), ...featureLabels((await featuresRequest).features ?? [])]);
    initMarkers();
    initContinentBar();
    initSearch();
    bindUIEvents();
    const locatePin = pin => {
      const { x, y } = getPinCoords(pin);
      return toLatLng(x, y);
    };
    state.routes = initRoutes({
      map: state.map, routes: state.data.routes ?? [], pins: state.data.pins, locatePin, openLore, escapeHtml,
      onOpen: () => {
        closeLore();
        if (state.measureActive) toggleMeasure(false);
        if (state.editorActive) toggleEditor(false);
      },
    });
    state.explorer = initAtlasExplorer({
      data: state.data,
      map: state.map,
      openLore,
      focusPin,
      locatePin,
      escapeHtml,
      badge: canonBadgeHtml,
    });
    state.directory = initDirectories({ data: state.data, familyPeople: await familyRequest, escapeHtml, badge: canonBadgeHtml });
    initMapImage(world => {
      const { width, height } = state.data.meta;
      const mapElement = state.map.getContainer();
      const image = state.imageOverlay.getElement();
      const pins = state.data.pins.filter(pin => world
        ? shouldShowPin(pin, 0)
        : state.markerLayer.hasLayer(state.markersById.get(pin.id)));
      return {
        map: state.map,
        width,
        height,
        toLatLng,
        asset: {
          url: image.src,
          filter: getComputedStyle(image).filter,
          background: getComputedStyle(mapElement).backgroundColor,
          dark: mapElement.classList.contains('terrain'),
        },
        pins: pins.map(pin => ({
          name: pin.nameTh,
          position: locatePin(pin),
          region: pin.category === 'continent',
          symbol: (CATEGORY_META[pin.category] || CATEGORY_META.city).icon,
        })),
        layers: state.explorer.getImageMarkers(),
        route: state.measureActive ? state.measurePoints : [],
      };
    });

    function handleHashRoute(event) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const { section, loreId, pinId } = parseAtlasHash(window.location.hash);
      const changed = state.section !== section;
      state.section = section;
      const mapView = document.getElementById('map-view');
      mapView.classList.toggle('offstage', section !== 'map');
      mapView.inert = section !== 'map';
      state.directory.show(section, {
        focus: Boolean(event && !loreId),
        query: params.get('q'),
        house: params.get('house') || '',
        era: params.get('era') || '',
        image: params.get('image') || '',
        view: params.get('view') || '',
        person: params.get('person') || '',
      });
      document.getElementById('atlas-pages').removeAttribute('aria-busy');
      if (changed && section === 'map') state.map.invalidateSize({ pan: false });
      if (Object.hasOwn(state.data.lore, loreId)) {
        openLore(loreId, true, section === 'map' && !pinId);
        if (event) document.querySelector('.lore-title-th')?.focus({ preventScroll: true });
      } else {
        closeLore();
      }
      if (section === 'map' && state.markersById.has(pinId)) focusPin(pinId);
    }
    window.addEventListener('hashchange', handleHashRoute);
    handleHashRoute();
  }

  boot().catch(err => {
    console.error(err);
    document.getElementById('atlas-stats').textContent = 'โหลดข้อมูลไม่สำเร็จ (เปิดผ่าน HTTP Server)';
    document.getElementById('atlas-pages').removeAttribute('aria-busy');
    document.getElementById('directory-count').textContent = 'โหลดสารบัญไม่สำเร็จ กรุณาโหลดหน้าใหม่';
  });
})();
