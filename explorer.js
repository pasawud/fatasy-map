const CATALOGS = {
  houses: 'ตระกูล',
  events: 'เหตุการณ์',
  realms: 'อาณาจักรและอารยธรรม',
  dragons: 'มังกร',
};

const LENSES = { realms: '◇', houses: '♜', events: '◷', dragons: '♞' };

// Dates, names and associations come from World Historical Timeline.
// Approximate dates stay approximate, and events without a mapped location remain in the timeline.
const MILESTONES = [
  [-2500, 'ราว 2,500 B.L.E.', 'กำเนิดเผ่าพันธุ์บรรพกาลและมังกรโบราณ', 'Ancient Dragon'],
  [-2180, 'ราว 2,180 B.L.E.', 'แมดมูนเกิดรอยร้าว', 'Mad Moon'],
  [-2020, 'ราว 2,020–2,000 B.L.E.', 'ศึกแห่งการแตกสลาย', 'Age of the Dragon King'],
  [-1100, 'ราว 1,100 B.L.E.', 'กำเนิดอารยธรรมริเวอร์แลนด์', 'Riverland Civilizations', 'w-riverland'],
  [-850, 'ราว 850 B.L.E.', 'สงครามเจ็ดลุ่มน้ำ', 'Age of Bronze, the Great Wall, and the Five Mages', 'w-riverland'],
  [-700, 'ราว 700–650 B.L.E.', 'การก่อสร้างเดอะเกรทวอลล์', 'The Great Wall', 'w-greatwall'],
  [-500, 'ราว 500 B.L.E.', 'ผนึกผู้วิเศษทั้งห้าในมหาพฤกษา', 'The Great Tree / The Sacred Tree', 'w-greattree'],
  [-100, 'ราว 100–78 B.L.E.', 'สถาปนาบัญญัติศักดิ์สิทธิ์และลูเมนเทีย', 'The Sacred Order', 'w-lumentia'],
  [1, '1 L.E.', 'ลูเซียเป็นร่างทรงของเซเลเมเน่', 'Lucia'],
  [410, 'ราว 410 L.E.', 'โศกนาฏกรรมหอคอยทมิฬ', 'Archmage Vestaria of the Obsidian Spire'],
  [520, 'ราว 520 L.E.', 'ภัยพิบัติที่ราบสูงสีม่วง', 'Keen / Keen Folk'],
  [780, 'ราว 780 L.E.', 'กบฏสายหมอก', 'House Morrigan', 'w-sunkenlakes'],
  [830, 'ราว 830 L.E.', 'กำแพงเหลือป้อมประจำการสามแห่ง', 'The Great Wall', 'w-greatwall'],
  [840, '840 L.E.', 'จุดเปิดเรื่องและผนึกมหาพฤกษาที่เริ่มสั่นคลอน', 'Era of Fractures', 'w-lumentia'],
];

const locationLabel = /ที่ตั้ง|ถิ่นฐาน|ฐานที่มั่น|ที่ประทับ|แหล่งกบดาน|ศูนย์กลาง|ปกครอง|อาณาเขต|location|seat|capital|territory|domain/i;
export const isHouse = entry => entry.tags.some(tag => ['noble-house', 'dynasty'].includes(tag))
  || entry.tags.includes('noble-houses') && /^ตระกูลสุรวาล/.test(entry.titleTh);

export function initAtlasExplorer({ data, map, openLore, focusPin, locatePin, escapeHtml, badge }) {
  const byId = id => document.getElementById(id);
  const range = byId('timeline-range');
  const play = byId('timeline-play');
  const timelineButton = byId('btn-timeline');
  const timelinePanel = byId('timeline-panel');
  const lensControls = byId('atlas-lenses');
  const leafletLayer = L.layerGroup().addTo(map);
  const lore = Object.values(data.lore);
  const pinsById = new Map(data.pins.map(pin => [pin.id, pin]));
  const pinsByLore = new Map(data.pins.filter(pin => pin.loreId).map(pin => [pin.loreId, pin]));
  const loreByEnglish = new Map(lore.filter(entry => entry.titleEn).map(entry => [entry.titleEn.toLowerCase(), entry]));
  const timelineSource = loreByEnglish.get('world historical timeline');
  const activeLenses = new Set();
  let timer = null;
  let markerGroups = [];

  function linkedLore(value) {
    return Array.from(value.matchAll(/\[\[([^\[\]]+)\]\]/g), match => {
      const link = match[1].split(/\\?\|/)[0].split('#')[0].trim().toLowerCase();
      return data.lore[data.linkIndex[link]?.loreId];
    }).filter(Boolean);
  }

  const linkTo = (entry, pin, extra = {}) => ({
    title: entry.titleTh || entry.title,
    detail: entry.titleEn,
    loreId: entry.id,
    status: entry.canonStatus,
    pin,
    ...extra,
  });

  function locateEntry(entry) {
    if (pinsByLore.has(entry.id)) return pinsByLore.get(entry.id);
    const locations = entry.infobox.filter(row => locationLabel.test(row.label))
      .flatMap(row => linkedLore(row.value)).map(location => pinsByLore.get(location.id)).filter(Boolean);
    return locations.find(pin => pin.category !== 'continent') || locations[0];
  }

  const dragon = entry => entry.tags.includes('dragon') && (
    entry.tags.includes('species') || (entry.tags.includes('entity') && entry.tags.includes('character'))
  );
  const catalogs = {
    houses: lore.filter(isHouse),
    realms: lore.filter(entry => entry.tags.includes('civilization') && !isHouse(entry)),
    dragons: lore.filter(dragon),
  };

  const milestones = (timelineSource ? MILESTONES : []).map(([year, date, title, english, pinId]) => {
    const entry = loreByEnglish.get(english.toLowerCase()) || timelineSource;
    return linkTo(entry, pinsById.get(pinId), { title, year, date, detail: date, status: '' });
  });

  const lists = Object.fromEntries(Object.entries(catalogs).map(([key, entries]) => [
    key, entries.map(entry => linkTo(entry, locateEntry(entry))).sort((a, b) => a.title.localeCompare(b.title, 'th')),
  ]));
  function recordButton(record) {
    return `<button class="catalog-record" type="button" data-lore-id="${escapeHtml(record.loreId)}"${
      record.pin ? ` data-pin-id="${escapeHtml(record.pin.id)}"` : ''
    }><span><strong>${escapeHtml(record.title)}</strong>${
      record.detail ? `<small>${escapeHtml(record.detail)}</small>` : ''
    }</span>${record.status ? badge(record.status) : ''}</button>`;
  }

  function selectedMilestone() {
    return milestones[Number(range.value)];
  }

  function renderLayers() {
    leafletLayer.clearLayers();
    const grouped = new Map();
    function add(record, layer) {
      if (!record.pin) return;
      const group = grouped.get(record.pin.id) || [];
      if (group.some(item => item.layer === layer && item.title === record.title)) return;
      group.push({ ...record, layer });
      grouped.set(record.pin.id, group);
    }
    for (const layer of activeLenses) {
      const records = layer === 'events' ? milestones : lists[layer];
      for (const record of records) add(record, layer);
    }
    const selected = selectedMilestone();
    if (selected && !timelinePanel.classList.contains('hidden')) add(selected, 'events');

    markerGroups = [];
    for (const records of grouped.values()) {
      const location = records[0].pin;
      const emphasized = records.some(record => record.year === selected?.year && !timelinePanel.classList.contains('hidden'));
      const symbol = LENSES[emphasized ? 'events' : records[0].layer];
      const caption = records.length > 1 ? String(records.length) : '';
      const marker = L.marker(locatePin(location), {
        title: records.map(record => record.title).join(' · '),
        zIndexOffset: emphasized ? 300 : 180,
        icon: L.divIcon({
          className: 'lens-marker-wrapper',
          iconSize: [28, 28],
          iconAnchor: [5, 34],
          html: `<span class="lens-marker${emphasized ? ' highlighted' : ''}">${symbol}${caption ? `<b>${caption}</b>` : ''}</span>`,
        }),
      }).addTo(leafletLayer);
      const popup = document.createElement('div');
      popup.className = 'lens-popup';
      popup.innerHTML = `<strong>${escapeHtml(location.nameTh)}</strong>${records.map(recordButton).join('')}`;
      popup.addEventListener('click', openRecord);
      marker.bindPopup(popup, { maxWidth: 300 });
      markerGroups.push({ position: marker.getLatLng(), name: location.nameTh, symbol, emphasized, count: records.length });
    }
  }

  function openRecord(event) {
    const record = event.target.closest('[data-lore-id]');
    if (!record) return;
    event.preventDefault();
    const pinId = record.dataset.pinId;
    const entry = data.lore[record.dataset.loreId];
    if (!entry) return;
    map.closePopup();
    openLore(entry.id, true, Boolean(pinId && pinsByLore.has(entry.id)));
    if (pinId && !pinsByLore.has(entry.id)) focusPin(pinId);
  }

  function renderTime() {
    const current = selectedMilestone();
    const index = Number(range.value);
    byId('timeline-prev').disabled = index <= 0;
    byId('timeline-next').disabled = index >= milestones.length - 1;
    if (!current) return;
    range.setAttribute('aria-valuetext', `${current.date} — ${current.title}`);
    byId('timeline-year').textContent = current.date;
    byId('timeline-event').innerHTML = recordButton(current);
    renderLayers();
  }

  function stopPlayback() {
    clearInterval(timer);
    timer = null;
    play.textContent = '▶';
    play.setAttribute('aria-label', 'เล่นเส้นเวลา');
    play.setAttribute('aria-pressed', 'false');
  }

  function setTimeline(open) {
    timelinePanel.classList.toggle('hidden', !open);
    timelineButton.setAttribute('aria-expanded', String(open));
    if (!open) stopPlayback();
    renderLayers();
  }

  function changeTime(index) {
    range.value = Math.max(0, Math.min(index, milestones.length - 1));
    renderTime();
  }

  byId('timeline-event').addEventListener('click', openRecord);
  for (const button of lensControls.querySelectorAll('button[data-layer]')) {
    const key = button.dataset.layer;
    const count = (key === 'events' ? milestones : lists[key]).filter(record => record.pin).length;
    button.querySelector('small').textContent = count;
    button.title = `${CATALOGS[key]}บนแผนที่ ${count} รายการ`;
    button.addEventListener('click', () => {
      if (activeLenses.has(key)) activeLenses.delete(key);
      else activeLenses.add(key);
      button.setAttribute('aria-pressed', String(activeLenses.has(key)));
      renderLayers();
    });
  }

  timelineButton.disabled = !milestones.length;
  if (milestones.length) {
    range.max = milestones.length - 1;
    range.value = range.max;
    byId('timeline-start').textContent = milestones[0].date;
    byId('timeline-end').textContent = milestones.at(-1).date;
    timelineButton.addEventListener('click', () => setTimeline(timelinePanel.classList.contains('hidden')));
    range.addEventListener('input', () => { stopPlayback(); renderTime(); });
    byId('timeline-prev').addEventListener('click', () => { stopPlayback(); changeTime(Number(range.value) - 1); });
    byId('timeline-next').addEventListener('click', () => { stopPlayback(); changeTime(Number(range.value) + 1); });
    play.addEventListener('click', () => {
      if (timer !== null) {
        stopPlayback();
        return;
      }
      if (range.value === range.max) changeTime(0);
      play.textContent = 'Ⅱ';
      play.setAttribute('aria-label', 'หยุดเส้นเวลา');
      play.setAttribute('aria-pressed', 'true');
      timer = setInterval(() => {
        changeTime(Number(range.value) + 1);
        if (range.value === range.max) stopPlayback();
      }, 1350);
    });
    renderTime();
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!timelinePanel.classList.contains('hidden') && timelinePanel.contains(document.activeElement)) {
      setTimeline(false);
      timelineButton.focus();

    }
  });
  return { getImageMarkers: () => markerGroups, refresh: renderLayers };
}
