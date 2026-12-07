const ROUTE_STYLES = {
  land: { color: '#9b441d' },
  water: { color: '#23766d', dashArray: '6 4' },
  sea: { color: '#276c91', dashArray: '2 6' },
};

const NORTH_SPINE = ['w-riverland', 'w-lumentia', 'w-wintergate', 'w-blackfort'];

function directRoute(routes, from, to) {
  return routes.find(route =>
    (route.from.includes(from) && route.to.includes(to)) ||
    (route.from.includes(to) && route.to.includes(from)));
}

export function routeDistanceLabel(routes, from, to) {
  if (!from || !to || from === to) return '';
  const direct = directRoute(routes, from, to);
  if (direct) {
    const corridor = direct.region === 'trade' ? 'ระยะสายค้า (Canon)' : 'ระยะเดินทาง (Canon)';
    return `${corridor} ${direct.distance.replaceAll('~', '≈ ')}`;
  }
  const start = NORTH_SPINE.indexOf(from);
  const end = NORTH_SPINE.indexOf(to);
  if (start < 0 || end < 0) return '';
  const stops = NORTH_SPINE.slice(Math.min(start, end), Math.max(start, end) + 1);
  const legs = stops.slice(1).map((stop, index) => {
    const distance = directRoute(routes, stops[index], stop)?.distance.match(/^~?([\d,]+) กม\./);
    return distance ? Number(distance[1].replaceAll(',', '')) : NaN;
  });
  const total = legs.reduce((sum, km) => sum + km, 0);
  return Number.isFinite(total) ? `ระยะรวมถนนหลวงสายกระดูกสันหลัง (Canon) ≈ ${total.toLocaleString('th-TH')} กม.` : '';
}

function routePoints(a, b, curved) {
  if (!curved) return [a, b];
  const dy = b.lat - a.lat;
  const dx = b.lng - a.lng;
  return Array.from({ length: 17 }, (_, index) => {
    const t = index / 16;
    const bow = Math.sin(t * Math.PI) * 0.16;
    return [a.lat + dy * t - dx * bow, a.lng + dx * t + dy * bow];
  });
}

export function initRoutes({ map, routes, pins, locatePin, openLore, onOpen, escapeHtml }) {
  const toggle = document.getElementById('btn-routes');
  const panel = document.getElementById('route-hud');
  const region = document.getElementById('route-region');
  const list = document.getElementById('route-list');
  const source = document.getElementById('btn-route-source');
  const byId = new Map(pins.map(pin => [pin.id, pin]));
  const overlay = L.layerGroup().addTo(map);
  let shown = [];

  function drawRoutes(selected) {
    overlay.clearLayers();
    for (const route of shown) {
      if (selected && selected !== route) continue;
      for (const from of route.from) {
        for (const to of route.to) {
          const a = locatePin(byId.get(from));
          const b = locatePin(byId.get(to));
          const points = routePoints(a, b, route.type !== 'land');
          const weight = selected ? 4 : 2.5;
          L.polyline(points, { color: '#fff5df', weight: weight + 2, opacity: 0.65, interactive: false }).addTo(overlay);
          L.polyline(points, { ...ROUTE_STYLES[route.type], weight, opacity: 0.95 }).addTo(overlay)
            .bindTooltip(escapeHtml(route.distance), { className: 'atlas-tooltip', sticky: true });
        }
      }
    }
  }

  function fitRoutes(records) {
    const mapped = records.filter(route => route.from.length && route.to.length);
    const points = mapped.flatMap(route => [...route.from, ...route.to].map(id => locatePin(byId.get(id))));
    if (!points.length) return;
    const mobile = window.matchMedia('(max-width: 830px)').matches;
    const padding = mobile ? 32 : panel.offsetWidth + 52;
    const below = mobile ? panel.offsetHeight + 135 : 150;
    map.fitBounds(points, {
      paddingTopLeft: [padding, 40], paddingBottomRight: [38, below], maxZoom: 3.5,
    });
  }

  function showRegion() {
    shown = routes.filter(route => route.region === region.value);
    list.innerHTML = shown.map((route, index) => `
      <details>
        <summary class="route-${route.type}"><span>${escapeHtml(route.title)}</span>
          <small>${escapeHtml(route.distance)}</small></summary>
        <div class="route-detail">
          ${route.description ? `<p>${escapeHtml(route.description)}</p>` : ''}
          <ul>${route.details.map(detail => `<li>${escapeHtml(detail)}</li>`).join('')}</ul>
          ${route.from.length && route.to.length
            ? `<button class="tool-btn route-locate" type="button" data-route="${index}">ดูบนแผนที่</button>`
            : '<p class="hud-hint">มีข้อมูลระยะทางในตาราง รอหมุดต้นทางหรือปลายทาง</p>'}
        </div>
      </details>`).join('');
    drawRoutes();
    fitRoutes(shown);
  }

  function setOpen(open) {
    panel.classList.toggle('hidden', !open);
    toggle.setAttribute('aria-pressed', String(open));
    if (open) {
      onOpen();
      showRegion();
    } else {
      overlay.clearLayers();
    }
  }

  toggle.disabled = routes.length === 0;
  toggle.addEventListener('click', () => setOpen(panel.classList.contains('hidden')));
  document.getElementById('btn-routes-close').addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  region.addEventListener('change', showRegion);
  list.addEventListener('click', event => {
    const button = event.target.closest('.route-locate');
    if (!button) return;
    const selected = shown[Number(button.dataset.route)];
    drawRoutes(selected);
    fitRoutes([selected]);
  });
  source.addEventListener('click', () => {
    if (shown[0]) {
      setOpen(false);
      openLore(shown[0].source);
    }
  });
  return { close: () => setOpen(false) };
}
