export const houseSlug = entry => (entry.titleEn || entry.id).toLowerCase()
  .replace(/[^\p{Letter}\p{Number}]+/gu, '-').replace(/^-|-$/g, '');

export const familyHref = (house, era = '') =>
  `#section=genealogy&house=${encodeURIComponent(houseSlug(house))}${era ? `&era=${encodeURIComponent(era)}` : ''}`;

const RELATION_NAMES = { parents: 'บิดา / มารดา', father: 'พ่อ', mother: 'แม่', children: 'บุตร', partners: 'คู่สมรส',
  siblings: 'พี่น้อง', half_siblings: 'พี่น้องต่างพ่อหรือแม่', other_relatives: 'ญาติและความสัมพันธ์อื่น', kin: 'เครือญาติ' };
const PARENT_ROLES = new Set(['parents', 'father', 'mother']);

export function characterTreeHref(id, clearFilters = false) {
  const params = new URLSearchParams({ section: 'genealogy', view: 'tree', person: id });
  if (clearFilters) params.set('q', '');
  return `#${params}`;
}

export function renderCharacterTree({ record, labels, renderRelative, renderSubject, escapeHtml }) {
  const { entry, family } = record;
  function branch(key) {
    const empty = family[key].length === 0;
    return `<div class="person-tree-branch${empty ? ' person-tree-missing' : ''}">
      <dt>${escapeHtml(labels[key])}</dt>
      <dd>${empty ? `<span aria-label="ยังไม่มีข้อมูล" title="family_${key}">?</span>` : family[key].map(renderRelative).join('')}</dd>
    </div>`;
  }
  return `<section class="person-tree" aria-label="ผังเครือญาติของ ${escapeHtml(entry.titleTh)}">
    <dl class="person-tree-parents">${branch('father')}${branch('mother')}</dl>
    <div class="person-tree-arrow person-tree-parent-arrow" aria-hidden="true"></div>
    <div class="person-tree-middle">
      <div class="person-tree-subject">${renderSubject(entry)}</div>
      <dl class="person-tree-partners">${branch('spouses')}</dl>
    </div>
    <div class="person-tree-arrow" aria-hidden="true"></div>
    <dl class="person-tree-children">${branch('children')}</dl>
    <dl class="person-tree-kin">${branch('siblings')}${branch('half_siblings')}${branch('other_relatives')}${branch('houses')}</dl>
  </section>`;
}
const NODE_WIDTH = 156;
const NODE_HEIGHT = 126;
const COLUMN_GAP = 24;
const ROW_GAP = 46;
const BORDER = 18;

export function makeFamilyTree(roots, relations) {
  const rootIds = new Set(roots.map(entry => entry.id));
  const people = new Map(roots.map(entry => [entry.id, entry]));
  const connections = new Map();
  const statements = [];

  for (const { entry, groups } of relations) {
    for (const [kind, targets] of groups) {
      const relevant = [...targets].filter(target => rootIds.has(entry.id) || rootIds.has(target.id));
      if (!relevant.length) continue;
      people.set(entry.id, entry);
      statements.push({ entry, kind, targets: relevant });
      for (const target of relevant) {
        people.set(target.id, target);
        if (!PARENT_ROLES.has(kind) && kind !== 'children' && kind !== 'partners') continue;
        const edge = PARENT_ROLES.has(kind) ? [target.id, entry.id] : [entry.id, target.id];
        if (kind === 'partners') edge.sort();
        const type = kind === 'partners' ? 'partners' : 'descent';
        connections.set(JSON.stringify([type, ...edge]), { from: edge[0], to: edge[1], type });
      }
    }
  }
  const edges = [...connections.values()];
  const descent = edges.filter(edge => edge.type === 'descent');
  const ranks = new Map([...people.keys()].map(id => [id, 0]));
  // Longest documented parent path, bounded so inconsistent source cycles cannot hang rendering.
  for (let i = 0; i < people.size - 1; i++) {
    let changed = false;
    for (const { from, to } of descent) {
      if (ranks.get(to) <= ranks.get(from)) {
        ranks.set(to, Math.min(people.size - 1, ranks.get(from) + 1));
        changed = true;
      }
    }
    if (!changed) break;
  }
  const neighbors = new Map();
  for (const { from, to } of edges) {
    if (!neighbors.has(from)) neighbors.set(from, []);
    if (!neighbors.has(to)) neighbors.set(to, []);
    neighbors.get(from).push(to);
    neighbors.get(to).push(from);
  }
  const remaining = new Set(neighbors.keys());
  const branches = [];
  while (remaining.size) {
    const branch = new Map();
    const pending = [remaining.values().next().value];
    while (pending.length) {
      const id = pending.pop();
      if (!remaining.delete(id)) continue;
      const rank = ranks.get(id);
      if (!branch.has(rank)) branch.set(rank, []);
      branch.get(rank).push(id);
      pending.push(...neighbors.get(id));
    }
    branches.push([...branch].sort(([a], [b]) => a - b).map(([, ids]) => ids));
  }
  const columns = Math.max(1, ...branches.flatMap(branch => branch.map(row => row.length)));
  const width = columns * (NODE_WIDTH + COLUMN_GAP) - COLUMN_GAP + 2 * BORDER;
  const positions = new Map();
  let top = BORDER;
  for (const branch of branches) {
    for (const row of branch) {
      const start = (width - (row.length * (NODE_WIDTH + COLUMN_GAP) - COLUMN_GAP)) / 2;
      row.forEach((id, index) => positions.set(id, {
        x: start + index * (NODE_WIDTH + COLUMN_GAP),
        y: top,
      }));
      top += NODE_HEIGHT + ROW_GAP;
    }
  }
  const height = branches.length ? top - ROW_GAP + BORDER : 0;
  return { people, edges, statements, positions, width, height };
}

export function renderFamilyPage({ house, people, relations, era, portrait, detail, escapeHtml }) {
  const eras = [...new Set(people.map(person => person.facet))];
  const selected = eras.includes(era) ? era : '';
  const roots = people.filter(person => !selected || person.facet === selected).map(person => person.entry);
  const tree = makeFamilyTree(roots, relations);
  const link = (href, text, current = false) =>
    `<a class="directory-action" href="${escapeHtml(href)}"${current ? ' aria-current="page"' : ''}>${escapeHtml(text)}</a>`;
  const edge = ({ from, to, type }) => {
    const a = tree.positions.get(from);
    const b = tree.positions.get(to);
    const x1 = a.x + NODE_WIDTH / 2;
    const x2 = b.x + NODE_WIDTH / 2;
    if (type === 'partners') {
      const y1 = a.y + NODE_HEIGHT / 2;
      const y2 = b.y + NODE_HEIGHT / 2;
      return `<path class="family-union" d="M ${x1} ${y1} L ${x2} ${y2}"/>`;
    }
    const y1 = a.y + NODE_HEIGHT;
    const y2 = b.y;
    const middle = (y1 + y2) / 2;
    return `<path d="M ${x1} ${y1} V ${middle} H ${x2} V ${y2}"/>`;
  };
  const node = ([id, point]) => {
    const person = tree.people.get(id);
    const personName = person.titleTh || person.title;
    return `<div class="tree-person" style="left:${point.x}px;top:${point.y}px;width:${NODE_WIDTH}px;height:${NODE_HEIGHT}px">
      ${portrait(person, 'tree-portrait')}${detail(person, personName)}</div>`;
  };
  const graph = tree.positions.size ? `
    <div class="tree-legend"><span>สายพ่อแม่–ลูก</span>${tree.edges.some(item => item.type === 'partners') ? '<span class="tree-legend-union">คู่สมรส</span>' : ''}</div>
    <div class="tree-scroll" tabindex="0" role="region" aria-label="แผนผังสายตระกูล เลื่อนเพื่อดูทั้งผัง">
      <div class="tree-sheet" style="width:${tree.width}px;height:${tree.height}px">
        <svg aria-hidden="true" width="${tree.width}" height="${tree.height}">${tree.edges.map(edge).join('')}</svg>
        ${[...tree.positions].map(node).join('')}
      </div>
    </div>` : '';
  const statements = tree.statements.map(({ entry, kind, targets }) =>
    `<li>${detail(entry)} <strong>${RELATION_NAMES[kind]}</strong> ${targets.map(target => detail(target)).join(' · ')}</li>`).join('');

  return `<div class="family-page">
    <nav class="family-breadcrumb" aria-label="เส้นทางหน้า">${link('#section=houses', 'ตระกูล')}${link('#section=genealogy', 'สายตระกูล')}${detail(house, 'อ่านประวัติตระกูล')}</nav>
    ${eras.length > 1 ? `<nav class="family-eras" aria-label="ยุคสมัย">${link(familyHref(house), 'ทุกยุค', !selected)}
      ${eras.map(label => link(familyHref(house, label), label, label === selected)).join('')}</nav>` : ''}
    ${graph}
    ${statements ? `<section class="tree-records"><h2>ความสัมพันธ์ที่บันทึกไว้</h2><ul>${statements}</ul></section>`
      : '<p class="directory-empty">ยังไม่มีความสัมพันธ์ทางครอบครัวที่ระบุในช่วงที่เลือก</p>'}
    ${roots.length ? `<section class="tree-records"><h2>บุคคลที่มีข้อมูลเชื่อมกับตระกูล</h2>
      <div class="tree-roster">${roots.map(person => `<div>${portrait(person, 'tree-portrait')}${detail(person)}</div>`).join('')}</div></section>` : ''}
  </div>`;
}
