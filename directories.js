import { characterTreeHref, familyHref, houseSlug, renderCharacterTree, renderFamilyPage } from './genealogy.js?v=atlas-house-chart-1';
import { isHouse } from './explorer.js?v=atlas-portraits-1';

const PAGES = {
  places: ['สถานที่', 'สำรวจเมือง ป้อมปราการ และภูมิประเทศตามทวีป', 'ประเภทสถานที่'],
  houses: ['ตระกูล', 'ดูฐานที่มั่น คำขวัญ และบุคคลที่เกี่ยวข้องกับแต่ละตระกูล', 'ทวีป'],
  genealogy: ['สายตระกูล', 'สำรวจความสัมพันธ์ทางครอบครัวที่มีบันทึกในคลังเรื่อง', 'รูปแบบความสัมพันธ์'],
  characters: ['ตัวละคร', 'ค้นหาบุคคลจากชื่อ บทบาท ตระกูล หรือยุคสมัย', 'ยุคสมัย'],
  events: ['เหตุการณ์', 'อ่านเหตุการณ์ตามจันทรศักราช และตามรอยไปยังสถานที่หรือผู้เกี่ยวข้อง', 'ช่วงเวลา'],
};
const SORT = new Intl.Collator('th', { numeric: true });
const PLACE_TYPES = {
  continent: 'ทวีป', capital: 'เมืองหลวง', fortress: 'ป้อมและปราการ', port: 'เมืองท่า',
  city: 'เมืองและชุมชน', region: 'เขตและภูมิภาค', landmark: 'สถานที่สำคัญ',
};
const LINK = /(?<!!)\[\[([^\[\]]+)\]\]/g;
const SEAT = /ฐานที่มั่น|ดินแดนที่ปกครอง|ที่ประทับ|\bseat\b|\bdomain\b/i;
const ALLEGIANCE = /ตระกูลและสังกัด|house & allegiance|สังกัดหลัก/i;
const DATE = /ช่วงเวลา|date \/ duration|timeframe|\bperiod\b/i;
const LOCATION = /สถานที่|ที่ตั้ง|location/i;
const ROLE = /อาชีพหรือบทบาท|occupation or role/i;
const SIGIL = /ตราประจำตระกูล|\bsigil\b/i;
const MOTTO = /คำขวัญ|\bmotto\b/i;
const FAMILY_LABELS = {
  father: 'พ่อ', mother: 'แม่', spouses: 'คู่สมรส', children: 'ลูก', siblings: 'พี่น้อง',
  half_siblings: 'พี่น้องต่างพ่อหรือแม่', other_relatives: 'ญาติและความสัมพันธ์อื่น', houses: 'ตระกูลที่เกี่ยวข้อง',
};
const FAMILY_VIEWS = {
  tree: ['ผังเครือญาติ'],
  parents: ['พ่อแม่ คู่สมรส และลูก', ['father', 'mother', 'spouses', 'children', 'houses']],
  kin: ['พี่น้องและญาติ', ['siblings', 'half_siblings', 'other_relatives', 'houses']],
};

const name = entry => entry.titleTh || entry.title;
const field = (entry, pattern) => entry.infobox.find(row => pattern.test(row.label))?.value || '';
const isIndividualHouse = entry => !entry.tags.includes('faction') || entry.tags.includes('noble-house');
const byName = (a, b) => SORT.compare(name(a), name(b));
const isIndex = entry => entry.tags.some(tag => tag === 'moc' || tag === 'index') || /^\d+\s*-\s*สารบัญ/.test(entry.stem);
const stripMarkdown = value => value.replace(LINK, (_, link) => link.split(/\\?\|/).at(-1))
  .replace(/\[\^[^\]]+\]/g, '').replace(/[*`]/g, '').trim();
const shorten = (text, size = 155) => text.length <= size ? text : `${text.slice(0, size).trimEnd()}…`;

export function atlasHash(section, lore = '', pin = '') {
  const params = new URLSearchParams();
  if (section && section !== 'map') params.set('section', section);
  if (lore) params.set('lore', lore);
  if (pin) params.set('pin', pin);
  return params.size ? `#${params}` : '#map';
}

export function parseAtlasHash(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const loreId = params.get('lore') || '';
  const section = params.get('section');
  // The old combined index was replaced by separate vault indexes.
  if (loreId === '00-สารบัญตัวตนและตัวละครทั้งหมด-entity-character-index' && !section) {
    return { section: 'characters', loreId: '', pinId: '' };
  }
  return {
    section: Object.hasOwn(PAGES, section) ? section : 'map',
    loreId,
    pinId: params.get('pin') || '',
  };
}

// Only an absolute year at the start of the date field can determine ordering.
function eventYear(value) {
  const clean = stripMarkdown(value).split('(')[0]
    .replace(/^(?:ต้น|กลาง|ปลาย)?เดือน\s+[A-Za-z]+\s*/i, '')
    .replace(/^(?:ระหว่าง|สิ้นสุด)\s*/, '');
  const date = clean.match(/^(?:ราว\s*|ประมาณ\s*|ปี\s*|~\s*)*(\d[\d,]*)(?:\s*[–—-]\s*[~ ]*\d[\d,]*)?\s*(B\.L\.E\.|L\.E\.)/i);
  if (!date) return null;
  return Number(date[1].replaceAll(',', '')) * (date[2].toUpperCase() === 'B.L.E.' ? -1 : 1);
}

export function buildDirectories(data, familyPeople = []) {
  const entries = Object.values(data.lore);
  const lookup = target => data.lore[data.linkIndex[target.split(/\\?\|/)[0].split('#')[0].trim().toLowerCase()]?.loreId];
  const byStem = new Map(entries.map(entry => [entry.stem, entry]));
  const baseEntries = new Map(familyPeople.map(person => [person.stem, byStem.get(person.stem) || {
    ...person, id: `family:${person.stem}`, title: person.titleTh, infobox: [], baseOnly: true,
  }]));
  const familyTarget = target => byStem.get(target) || lookup(target) || baseEntries.get(target);
  const byPerson = new Map(familyPeople.map(person => [baseEntries.get(person.stem).id, person]));
  const linked = value => [...new Set(Array.from(value.matchAll(LINK), match => lookup(match[1])).filter(Boolean))];
  const pins = new Map(data.pins.filter(pin => pin.loreId).map(pin => [pin.loreId, pin]));
  const continents = data.continents.filter(continent => continent.id !== 'world');
  const continentOf = entry => {
    const pin = pins.get(entry.id);
    const path = entry.path.split('/');
    return continents.find(item => item.id === pin?.continent) ||
      continents.find(item => path.includes(`ทวีป${item.nameTh}`)) ||
      continents.find(item => entry.tags.includes(item.id));
  };
  const ordinary = entries.filter(entry => !isIndex(entry));
  const houses = ordinary.filter(isHouse).sort(byName);
  const houseIds = new Set(houses.map(entry => entry.id));
  const characters = ordinary.filter(entry => entry.folder === 'ตัวละคร' || entry.tags.includes('character')).sort(byName);
  const affiliation = new Map(characters.map(entry => [
    entry.id, [...new Set([
      ...linked(field(entry, ALLEGIANCE)),
      ...(byPerson.get(entry.id)?.family.houses || []).map(link => familyTarget(link.target)),
    ].filter(target => target && houseIds.has(target.id)))],
  ]));
  const members = new Map(houses.map(house => [house.id, characters.filter(person => affiliation.get(person.id).includes(house))]));
  const backward = new Map();
  const outgoing = new Map();
  for (const entry of ordinary) {
    const targets = [...new Set(entry.links.map(lookup).filter(target => target && target !== entry && !isIndex(target)))];
    outgoing.set(entry.id, targets);
    for (const target of targets) {
      if (!backward.has(target.id)) backward.set(target.id, []);
      backward.get(target.id).push(entry);
    }
  }
  const placeRecords = ordinary.filter(entry => ['สถานที่', 'ทวีป'].includes(entry.folder)).sort(byName).map(entry => {
    const region = continentOf(entry)?.nameTh || 'ทวีปไม่ระบุ';
    const type = PLACE_TYPES[pins.get(entry.id)?.category]
      || PLACE_TYPES[Object.keys(PLACE_TYPES).find(tag => entry.tags.includes(tag))] || 'ประเภทอื่น';
    return { entry, group: region, facet: type, pin: pins.get(entry.id) };
  });
  const houseRecords = houses.map(entry => ({
    entry, facet: continentOf(entry)?.nameTh || 'ทวีปไม่ระบุ',
    seatPins: linked(field(entry, SEAT)).map(target => pins.get(target.id)).filter(Boolean),
    members: members.get(entry.id),
  }));
  const characterRecords = characters.map(entry => ({
    entry, facet: entry.path.split('/').find(part => /^\d+ - /.test(part))?.replace(/^\d+ - /, '') || 'ยุคสมัยไม่ระบุ',
    affiliations: affiliation.get(entry.id),
  }));
  const familyRecords = familyPeople.map(person => ({
    entry: baseEntries.get(person.stem), family: person.family,
    facet: Object.keys(person.family).filter(key => person.family[key].length),
  }));

  const relations = [];
  const relationTypes = [
    [/^(?:พระราช|พระ|ราช)?(?:บิดา|มารดา)/, 'parents'],
    [/^(?:พระราช|พระ|ราช)?(?:โอรส|ธิดา|บุตร(?:ชาย|สาว)?)/, 'children'],
    [/^(?:พระราช|พระ|ราช)?(?:คู่สมรส|พระสวามี|สวามี|ชายา|มเหสี|สามี|ภรรยา)/, 'partners'],
    [/^(?:พระราช|พระ|ราช)?(?:ฝาแฝด|พี่(?:ชาย|สาว|น้อง)|น้อง(?:ชาย|สาว)|ลูกพี่ลูกน้อง|พระนัดดา|นัดดา|อนุชา|เชษฐา)/, 'kin'],
  ];
  const familyOnly = familyRecords.filter(({ entry }) => entry.baseOnly).map(({ entry, family }) => ({
    entry, facet: entry.era || 'ยุคสมัยไม่ระบุ',
    affiliations: [...new Set(family.houses.map(link => familyTarget(link.target)).filter(target => target && houseIds.has(target.id)))],
  }));
  for (const { entry, affiliations } of [...characterRecords, ...familyOnly]) {
    const groups = new Map();
    function add(type, target) {
      if (target && target !== entry) {
        const links = groups.get(type) || new Set();
        links.add(target);
        groups.set(type, links);
      }
    }
    const record = byPerson.get(entry.id);
    if (record) {
      for (const [key, targets] of Object.entries(record.family)) {
        if (key === 'houses') continue;
        for (const link of targets) add(key === 'spouses' ? 'partners' : key, familyTarget(link.target));
      }
      if (groups.size) relations.push({ entry, groups, affiliations, facet: [...groups.keys()] });
      continue;
    }
    let inRelationships = false;
    for (const line of entry.bodyMarkdown.split('\n')) {
      if (/^##\s/.test(line)) inRelationships = /ความสัมพันธ์|relationships/i.test(line);
      if (!inRelationships) continue;
      const item = line.match(/^\s*[-*]\s+\*\*\[\[([^\]]+)\]\]\s*:?\*\*\s*:?\s*([^\n]+)/);
      if (!item) continue;
      const type = relationTypes.find(([matcher]) => matcher.test(item[2]))?.[1];
      if (type) add(type, lookup(item[1]));
    }
    for (const row of entry.infobox) {
      if (/^(?:พระ)?บิดา|^(?:พระ)?มารดา|^parents?\b/i.test(row.label)) {
        for (const target of linked(row.value)) add('parents', target);
      }
    }
    if (groups.size) relations.push({ entry, groups, affiliations, facet: [...groups.keys()] });
  }

  const eventRecords = ordinary.filter(entry => entry.folder === 'เหตุการณ์' || entry.tags.includes('event')).map(entry => {
    const date = field(entry, DATE);
    const year = eventYear(date);
    const era = linked(field(entry, /ยุคสมัย|\(era\)/i)).find(target => target.folder === 'ยุคสมัย');
    const locations = linked(field(entry, LOCATION)).filter(target => ['สถานที่', 'ทวีป'].includes(target.folder));
    const participants = linked(field(entry, /ฝ่ายที่เกี่ยวข้อง|บุคคลสำคัญ|factions|figures/i));
    const pin = locations.map(target => pins.get(target.id)).find(item => item && item.category !== 'continent');
    return { entry, date, year, era, locations, participants, pin, facet: year === null ? 'relative' : year < 0 ? 'before' : 'after' };
  }).sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || byName(a.entry, b.entry));
  const chronicles = ordinary.filter(entry => entry.folder === 'ยุคสมัย').sort(byName);
  return { data, placeRecords, houseRecords, characterRecords, familyRecords, familyOnly, familyTarget,
    relations, eventRecords, chronicles, backward, outgoing };
}

export function initDirectories({ data, familyPeople, escapeHtml, badge }) {
  const model = buildDirectories(data, familyPeople);
  const recordsFor = { places: model.placeRecords, houses: model.houseRecords,
    genealogy: model.familyRecords.length ? model.familyRecords : model.relations,
    characters: model.characterRecords, events: model.eventRecords };
  const sectionFor = new Map();
  for (const section of ['places', 'houses', 'characters', 'events']) {
    for (const record of recordsFor[section]) sectionFor.set(record.entry.id, section);
  }
  const relatedKinds = ['places', 'houses', 'characters', 'events'];
  const relationshipLabels = { parents: 'บิดา / มารดา', partners: 'คู่สมรส', kin: 'เครือญาติ', ...FAMILY_LABELS };
  const dateLabels = { before: 'ก่อนจันทรศักราช (B.L.E.)', after: 'จันทรศักราช (L.E.)', relative: 'วันเวลาอื่น' };
  const labelFacet = key => relationshipLabels[key] || dateLabels[key] || key;
  const el = id => document.getElementById(id);
  const page = el('atlas-pages');
  const title = el('atlas-page-title');
  const form = el('directory-filters');
  const search = el('directory-search');
  const facet = el('directory-facet');
  const status = el('directory-status');
  const imageFilter = el('directory-image');
  const results = el('directory-results');
  const saved = new Map();
  let current = 'map';
  let routeSignature = '';
  let selectedHouse = null;
  let familyView = 'tree';
  let familyPersonId = '';
  const familyById = new Map(model.familyRecords.map(record => [record.entry.id, record]));
  const chartHouses = model.houseRecords.map(record => record.entry).filter(isIndividualHouse);
  const chartHouseIds = new Set(chartHouses.map(entry => entry.id));

  const anchor = (href, text, cls = '') =>
    `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
  const detail = (entry, label = name(entry)) => entry.baseOnly ? escapeHtml(label) : anchor(atlasHash(sectionFor.get(entry.id) || current, entry.id), label, 'directory-link');
  const mapLink = (entry, pin, label = 'ดูบนแผนที่') =>
    pin ? anchor(atlasHash('map', entry.id, pin.id), label, 'directory-action') : '';
  const crumbs = entries => [...new Set(entries)].map(entry => detail(entry)).join(' · ');
  const fact = (label, value) => value ? `<div><dt>${label}</dt><dd>${escapeHtml(shorten(stripMarkdown(value)))}</dd></div>` : '';
  const subname = entry => entry.titleEn ? `<span class="directory-english">${escapeHtml(entry.titleEn)}</span>` : '';
  const headers = entry => `<h3>${detail(entry)}</h3>${subname(entry)}`;
  const houseLink = entry => anchor(familyHref(entry), 'ดูผังสายตระกูล', 'directory-action');
  const familyHousePicker = currentHouse => `<label class="family-house-picker">ผังตามตระกูล
    <select id="family-house-select"><option value="#section=genealogy">เลือกตระกูล</option>${chartHouses.map(house =>
      `<option value="${escapeHtml(familyHref(house))}"${house === currentHouse ? ' selected' : ''}>${escapeHtml(name(house))}</option>`).join('')}</select></label>`;
  const portrait = (entry, cls, fallback = '') => entry.image
    ? `<img class="${cls}" src="${escapeHtml(entry.image)}" alt="" loading="lazy" decoding="async">`
    : `<span class="${cls} portrait-fallback" aria-hidden="true">${escapeHtml(fallback || (entry.titleEn || name(entry)).charAt(0))}</span>`;

  function groupList(records, key, layout, renderCard) {
    const groups = new Map();
    for (const record of records) {
      const group = record[key];
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(record);
    }
    return Array.from(groups, ([group, items]) => `<section class="directory-group">
      <h2>${escapeHtml(labelFacet(group))} <small>${items.length}</small></h2>
      <div class="${layout}">${items.map(renderCard).join('')}</div></section>`).join('');
  }

  const views = {
    places(records) {
      return groupList(records, 'group', 'place-grid', ({ entry, facet: type, pin }) => `<article class="place-row">
        <span class="directory-type">${escapeHtml(type)}</span>${headers(entry)}
        <div class="directory-actions">${mapLink(entry, pin)}${badge(entry.canonStatus)}</div></article>`);
    },
    houses(records) {
      return `<div class="house-grid">${records.map(({ entry, seatPins, members, facet: region }) => {
        const pin = seatPins.find(item => item.category !== 'continent') || seatPins[0];
        return `<article class="house-card">
        <div class="house-banner">${portrait(entry, 'house-sigil', '♜')}<span>${escapeHtml(region)}</span></div>
        <div class="house-body">${headers(entry)}${badge(entry.canonStatus)}
        <dl>${fact('ตราประจำตระกูล', field(entry, SIGIL))}${fact('คำขวัญ', field(entry, MOTTO))}${fact('ฐานที่มั่น', field(entry, SEAT))}</dl>
        ${members.length ? `<p class="directory-affiliations">บุคคลที่เกี่ยวข้อง ${crumbs(members.slice(0, 4))}</p>` : ''}
        <div class="directory-actions">${mapLink(entry, pin, pin?.category === 'continent' ? 'ดูทวีปบนแผนที่' : 'ดูฐานที่มั่น')}${isIndividualHouse(entry) ? houseLink(entry) : ''}</div></div></article>`;
      }).join('')}</div>`;
    },
    genealogy(records) {
      const houseIndex = `<div class="family-index-toolbar">${familyHousePicker()}<a class="directory-action" href="#section=houses">ดูตระกูลทั้งหมด</a></div>`;
      if (model.familyRecords.length) {
        const [caption, columns] = FAMILY_VIEWS[familyView];
        const familyUrl = `#section=genealogy&view=${familyView}`;
        const recordLink = (entry, label) => !entry || entry.baseOnly ? escapeHtml(label) :
          anchor(`${familyUrl}&lore=${encodeURIComponent(entry.id)}`, label, 'directory-link');
        const nav = `<div class="base-family-actions"><nav aria-label="มุมมองผังเครือญาติ">${Object.entries(FAMILY_VIEWS).map(([key, [label]]) =>
          `<a class="directory-action" href="#section=genealogy&view=${key}"${key === familyView ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
          <a class="directory-action" download="Character Family Tree.base" href="data/character-family-tree.base">ดาวน์โหลดไฟล์ .base</a></div>`;
        if (familyView === 'tree') {
          const people = [...records].sort((a, b) => byName(a.entry, b.entry));
          const selected = people.find(record => record.entry.id === familyPersonId) || people.reduce((best, record) => {
            const filled = item => Object.values(item.family).filter(links => links.length).length;
            return !best || filled(record) > filled(best) ? record : best;
          }, null);
          if (!selected) return nav + houseIndex + '<p class="directory-empty">ไม่พบตัวละครที่ตรงกับการค้นหา</p>';
          const renderRelative = ({ target, label }, key) => {
            const entry = model.familyTarget(target);
            if (key === 'houses' && entry && chartHouseIds.has(entry.id)) return `<span>${anchor(familyHref(entry), label, 'directory-link')}</span>`;
            return `<span>${entry && familyById.has(entry.id) ?
              anchor(characterTreeHref(entry.id, true), label, 'directory-link') : recordLink(entry, label)}</span>`;
          };
          const renderSubject = entry => `<span class="person-tree-role">ตัวละคร</span>${portrait(entry, 'tree-portrait')}
            <strong>${entry.baseOnly ? escapeHtml(name(entry)) : anchor(`${characterTreeHref(entry.id)}&lore=${encodeURIComponent(entry.id)}`, name(entry), 'directory-link')}</strong>${subname(entry)}`;
          return `${nav}${houseIndex}<div class="person-tree-controls">
            <label for="family-person-select">เลือกตัวละคร</label>
            <select id="family-person-select">${people.map(({ entry }) => `<option value="${escapeHtml(entry.id)}"${entry === selected.entry ? ' selected' : ''}>${escapeHtml(name(entry))}</option>`).join('')}</select>
            <p><strong>?</strong> ยังไม่มีข้อมูลในช่องนี้</p></div>` +
            renderCharacterTree({ record: selected, labels: FAMILY_LABELS, renderRelative, renderSubject, escapeHtml });
        }
        const rows = [...records].sort((a, b) => (familyView === 'parents' ?
          b.family.children.length - a.family.children.length || SORT.compare(a.family.mother[0]?.label || '', b.family.mother[0]?.label || '') : 0)
          || byName(a.entry, b.entry));
        return `${nav}${houseIndex}
          <div class="base-family-scroll" tabindex="0" role="region" aria-label="${caption}">
          <table class="base-family-table"><thead><tr><th scope="col">ตัวละคร</th>${columns.map(key => `<th scope="col">${FAMILY_LABELS[key]}</th>`).join('')}</tr></thead>
          <tbody>${rows.map(({ entry, family }) => `<tr><th scope="row">${anchor(characterTreeHref(entry.id, true), name(entry), 'directory-link')}${subname(entry)}</th>${columns.map(key =>
            `<td>${family[key].map(({ target, label }) => recordLink(model.familyTarget(target), label)).join('<br>') || '<span aria-label="ยังไม่มีข้อมูล">?</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table>
          ${rows.length ? '' : '<p class="directory-empty">ไม่พบรายการที่ตรงกับการค้นหา</p>'}</div>`;
      }
      return houseIndex + `<div class="family-grid">${records.map(({ entry, groups, affiliations }) => `<article class="family-card">
        ${groups.has('parents') ? `<div class="family-level"><span>${relationshipLabels.parents}</span><div>${crumbs(groups.get('parents'))}</div></div><div class="family-stem" aria-hidden="true"></div>` : ''}
        <div class="family-subject">${headers(entry)}${badge(entry.canonStatus)}${affiliations.length ? `<p>${crumbs(affiliations)}</p>` : ''}</div>
        ${[...groups].filter(([type]) => type !== 'parents').map(([type, targets]) =>
          `<div class="family-stem" aria-hidden="true"></div><div class="family-level"><span>${relationshipLabels[type]}</span><div>${crumbs(targets)}</div></div>`).join('')}</article>`).join('')}</div>`;
    },
    characters(records) {
      return groupList(records, 'facet', 'character-list', ({ entry, affiliations }) => `<article class="character-row">
        ${portrait(entry, 'character-initial')}
        <div>${headers(entry)}${field(entry, ROLE) ? `<p>${escapeHtml(shorten(stripMarkdown(field(entry, ROLE))))}</p>` : ''}
        ${affiliations.length ? `<div class="directory-affiliations">${crumbs(affiliations)}</div>` : ''}</div>${badge(entry.canonStatus)}</article>`);
    },
    events(records) {
      return groupList(records, 'facet', 'event-rail', ({ entry, date, era, locations, participants, pin }) => `<article class="event-row">
        <div class="event-date">${escapeHtml(stripMarkdown(date) || 'วันเวลาไม่ระบุ')}</div><div>${headers(entry)}
        ${era ? `<div class="directory-affiliations">${detail(era)}</div>` : ''}
        ${locations.length ? `<div class="directory-affiliations">${crumbs(locations)}</div>` : ''}
        ${participants.length ? `<div class="directory-affiliations">${crumbs(participants.slice(0, 4))}</div>` : ''}
        <div class="directory-actions">${mapLink(entry, pin)}${badge(entry.canonStatus)}</div></div></article>`);
    },
  };

  function matches(record, query) {
    const { entry } = record;
    const related = [...(record.affiliations || []), ...(record.members || []), ...(record.locations || []),
      ...(record.participants || []), ...[...(record.groups?.values() || [])].flatMap(group => [...group])];
    const keywords = [name(entry), entry.titleEn, entry.stem, record.group, record.date, name(record.era || { title: '' }),
      ...entry.infobox.map(row => stripMarkdown(row.value)), ...related.flatMap(item => [name(item), item.titleEn]),
      ...Object.values(record.family || {}).flatMap(links => links.flatMap(link => [link.label, link.target]))].join(' ').toLocaleLowerCase();
    return query.split(/\s+/).every(term => keywords.includes(term));
  }

  function render() {
    if (selectedHouse) return;
    const query = search.value.trim().toLocaleLowerCase();
    const all = recordsFor[current];
    const filtered = all.filter(record => (
      (!facet.value || [record.facet].flat().includes(facet.value)) &&
      (!status.value || record.entry.canonStatus === status.value) &&
      (!imageFilter.value || (current !== 'houses' || isIndividualHouse(record.entry)) && entryImageMatches(record.entry, imageFilter.value)) &&
      (!query || matches(record, query))
    ));
    el('directory-count').textContent = `${filtered.length} จาก ${all.length} รายการ`;
    results.innerHTML = filtered.length || (current === 'genealogy' && model.familyRecords.length)
      ? views[current](filtered) : '<p class="directory-empty">ไม่พบรายการที่ตรงกับการค้นหา</p>';
    if (current === 'events' && !query && !facet.value && !status.value && model.chronicles.length) {
      results.insertAdjacentHTML('beforeend', `<details class="directory-chronicles"><summary>ยุคสมัยและพงศาวดาร</summary>
        <ul>${model.chronicles.map(entry => `<li>${detail(entry)}</li>`).join('')}</ul></details>`);
    }
  }

  function entryImageMatches(entry, mode) {
    return mode === 'missing' ? !entry.image : Boolean(entry.image);
  }

  function show(section, { focus = false, query = null, house = '', era = '', image = '', view = '', person = '' } = {}) {
    const signature = JSON.stringify([section, query, house, era, image, view, person]);
    if (signature === routeSignature) return false;
    routeSignature = signature;
    if (current !== 'map' && !selectedHouse) saved.set(current, {
      query: search.value, facet: facet.value, status: status.value, image: imageFilter.value, top: page.scrollTop,
    });
    selectedHouse = section === 'genealogy' && model.houseRecords.find(record => houseSlug(record.entry) === house);
    familyView = Object.hasOwn(FAMILY_VIEWS, view) ? view : 'tree';
    familyPersonId = person;

    current = section;
    page.classList.toggle('hidden', section === 'map');
    for (const link of document.querySelectorAll('#atlas-navigation [data-section]')) {
      if (link.dataset.section === section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (section === 'map') return true;
    const [heading, description, facetName] = PAGES[section];
    const familyRoute = section === 'genealogy' && Boolean(house);
    form.classList.toggle('hidden', familyRoute);
    el('directory-image-label').classList.toggle('hidden', !['houses', 'characters'].includes(section));
    el('directory-count').classList.toggle('hidden', familyRoute);
    if (familyRoute) {
      title.textContent = selectedHouse ? name(selectedHouse.entry) : heading;
      el('atlas-page-description').textContent = selectedHouse ? selectedHouse.entry.titleEn : '';
      if (selectedHouse) {
        const family = selectedHouse.entry;
        results.innerHTML = renderFamilyPage({
          house: family,
          houses: familyHousePicker(family),
          era,
          people: [...model.characterRecords, ...model.familyOnly].filter(person => person.affiliations.includes(family)),
          relations: model.relations,
          portrait,
          escapeHtml,
          profile: entry => {
            const record = familyById.get(entry.id);
            const character = record ? anchor(characterTreeHref(entry.id, true), name(entry), 'directory-link')
              : entry.baseOnly ? escapeHtml(name(entry)) : anchor(`${familyHref(family, era)}&lore=${encodeURIComponent(entry.id)}`, name(entry), 'directory-link');
            const gaps = record ? ['father', 'mother'].filter(role => !record.family[role].length) : [];
            return `<div>${character}${gaps.length ? `<small class="house-profile-unknown">${gaps.map(role =>
              `<span title="family_${role}">${FAMILY_LABELS[role]} ?</span>`).join(' · ')}</small>` : ''}</div>`;
          },
          detail: (entry, label = name(entry)) => entry.baseOnly ? escapeHtml(label) : anchor(
            `${familyHref(family, era)}&lore=${encodeURIComponent(entry.id)}`, label, 'directory-link'
          ),
        });
      } else {
        results.innerHTML = '<p class="directory-empty">ไม่พบตระกูลจากลิงก์นี้</p>';
      }
      if (focus) title.focus({ preventScroll: true });
      page.scrollTop = 0;
      return true;
    }
    title.textContent = heading;
    el('atlas-page-description').textContent = description;
    el('directory-facet-name').textContent = facetName;
    facet.innerHTML = '<option value="">ทั้งหมด</option>';
    const facets = [...new Set(recordsFor[section].flatMap(record => record.facet))];
    for (const value of facets.sort((a, b) => SORT.compare(labelFacet(a), labelFacet(b)))) {
      facet.add(new Option(labelFacet(value), value));
    }
    const previous = saved.get(section);
    search.value = query ?? (image ? '' : previous?.query ?? '');
    facet.value = query !== null || image ? '' : previous?.facet ?? '';
    status.value = query !== null || image ? '' : previous?.status ?? '';
    imageFilter.value = ['houses', 'characters'].includes(section) ? image || previous?.image || '' : '';
    render();
    if (focus) title.focus({ preventScroll: true });
    page.scrollTop = query === null ? previous?.top || 0 : 0;
    return true;
  }

  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', () => { if (current !== 'map') render(); });
  form.addEventListener('reset', () => queueMicrotask(render));
  results.addEventListener('change', event => {
    if (event.target.id === 'family-person-select') window.location.hash = characterTreeHref(event.target.value);
    if (event.target.id === 'family-house-select') window.location.hash = event.target.value;
  });
  function related(entry) {
    const linked = [...new Set([...(model.outgoing.get(entry.id) || []), ...(model.backward.get(entry.id) || [])])];
    return relatedKinds.map(kind => {
      const items = linked.filter(target => sectionFor.get(target.id) === kind).slice(0, 8);
      return items.length ? `<div><h4>${PAGES[kind][0]}</h4><p>${crumbs(items)}</p></div>` : '';
    }).join('');
  }
  return { show, related };
}
