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
      <dd>${empty ? `<span aria-label="ยังไม่มีข้อมูล" title="family_${key}">?</span>` : family[key].map(link => renderRelative(link, key)).join('')}</dd>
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
const NODE_WIDTH = 166;
const NODE_HEIGHT = 72;
const COLUMN_GAP = 24;
const ROW_GAP = 70;
const GUTTER = 75;
const EDGE = 20;

function generationRanks(ids, descent, couples) {
  const groups = new Map(ids.map(id => [id, id]));
  const rank = new Map(ids.map(id => [id, 0]));
  // Align spouses whenever merging their generation cannot create an ancestry loop.
  for (const { from, to } of couples) {
    const a = groups.get(from);
    const b = groups.get(to);
    if (a === b) continue;
    const links = new Map();
    for (const edge of descent) {
      const origin = groups.get(edge.from);
      const targets = links.get(origin) || new Set();
      targets.add(groups.get(edge.to));
      links.set(origin, targets);
    }
    function reaches(start, target) {
      const seen = new Set();
      const queue = [start];
      while (queue.length) {
        const current = queue.pop();
        if (current === target) return true;
        if (seen.has(current)) continue;
        seen.add(current);
        queue.push(...(links.get(current) || []));
      }
      return false;
    }
    if (reaches(a, b) || reaches(b, a)) continue;
    for (const [id, group] of groups) if (group === b) groups.set(id, a);
  }
  // Bound relaxation even if a source note records a circular ancestry.
  for (let i = 1; i < ids.length; i++) {
    let changed = false;
    for (const { from, to } of descent) {
      const a = groups.get(from);
      const b = groups.get(to);
      const next = Math.min(ids.length - 1, rank.get(a) + 1);
      if (a === b || rank.get(b) >= next) continue;
      rank.set(b, next);
      changed = true;
    }
    if (!changed) break;
  }
  return new Map(ids.map(id => [id, rank.get(groups.get(id))]));
}

function arrangeBranch(ids, edges, people, rootIds) {
  const descent = edges.filter(edge => edge.type === 'descent');
  const couples = edges.filter(edge => edge.type === 'partners');
  const ranks = generationRanks(ids, descent, couples);
  const generations = [...new Set(ranks.values())].sort((a, b) => a - b);
  const byName = (a, b) => people.get(a).titleTh.localeCompare(people.get(b).titleTh, 'th');
  const positions = new Map();
  const rows = generations.map(rank => ids.filter(id => ranks.get(id) === rank));
  const widest = Math.max(...rows.map(row => row.length));
  const width = GUTTER + widest * (NODE_WIDTH + COLUMN_GAP) - COLUMN_GAP + EDGE;
  for (const [index, ids] of rows.entries()) {
    const targetX = id => {
      const xs = descent.filter(edge => edge.to === id && positions.has(edge.from)).map(edge => positions.get(edge.from).x);
      return xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : width / 2;
    };
    const row = new Set(ids.sort((a, b) => targetX(a) - targetX(b) || byName(a, b)));
    const ordered = [];
    for (const id of row) {
      row.delete(id);
      ordered.push(id);
      for (const { from, to } of couples) {
        const spouse = from === id ? to : to === id ? from : null;
        if (row.delete(spouse)) ordered.push(spouse);
      }
    }
    const start = GUTTER + (widest - ids.length) * (NODE_WIDTH + COLUMN_GAP) / 2;
    ordered.forEach((id, column) => positions.set(id, {
      x: start + column * (NODE_WIDTH + COLUMN_GAP),
      y: EDGE + index * (NODE_HEIGHT + ROW_GAP),
    }));
  }
  return { positions, edges, width, rows: generations.length,
    height: rows.length * (NODE_HEIGHT + ROW_GAP) - ROW_GAP + 2 * EDGE,
    members: ids.filter(id => rootIds.has(id)).length };
}

export function makeFamilyTree(roots, relations) {
  const rootIds = new Set(roots.map(entry => entry.id));
  const people = new Map(roots.map(entry => [entry.id, entry]));
  const connections = new Map();
  const statements = [];
  for (const { entry, groups } of relations) {
    for (const [kind, targets] of groups) {
      const relevant = [...targets].filter(target => target.id !== entry.id && (rootIds.has(entry.id) || rootIds.has(target.id)));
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
    const ids = new Set();
    const pending = [remaining.values().next().value];
    while (pending.length) {
      const id = pending.pop();
      if (!remaining.delete(id)) continue;
      ids.add(id);
      pending.push(...neighbors.get(id));
    }
    branches.push(arrangeBranch([...ids], edges.filter(edge => ids.has(edge.from)), people, rootIds));
  }
  branches.sort((a, b) => b.members - a.members || b.positions.size - a.positions.size);
  return { people, edges, branches, statements, unconnected: roots.filter(entry => !neighbors.has(entry.id)) };
}

function chartLines(branch) {
  const parents = new Map();
  const couples = [];
  for (const edge of branch.edges) {
    if (edge.type === 'partners') {
      couples.push(edge);
      continue;
    }
    const sources = parents.get(edge.to) || [];
    sources.push(edge.from);
    parents.set(edge.to, sources);
  }
  const siblingGroups = new Map();
  for (const [id, sources] of parents) {
    const point = branch.positions.get(id);
    const key = JSON.stringify([point.y, ...sources.sort()]);
    const children = siblingGroups.get(key) || [];
    children.push(point);
    siblingGroups.set(key, children);
  }
  const middleX = point => point.x + NODE_WIDTH / 2;
  const output = couples.map(({ from, to }) => {
    const [a, b] = [branch.positions.get(from), branch.positions.get(to)].sort((left, right) => left.x - right.x);
    const y1 = a.y + NODE_HEIGHT / 2;
    const y2 = b.y + NODE_HEIGHT / 2;
    return `<path class="family-union" d="M${a.x + NODE_WIDTH} ${y1} L${b.x} ${y2}"/>`;
  });
  const byRow = new Map();
  for (const [key, children] of siblingGroups) {
    const [childY, ...sources] = JSON.parse(key);
    const points = sources.map(id => branch.positions.get(id));
    const xs = [...points, ...children].map(middleX);
    const group = { points, children, left: Math.min(...xs), right: Math.max(...xs) };
    const row = byRow.get(childY) || [];
    row.push(group);
    byRow.set(childY, row);
  }
  for (const [childY, groups] of byRow) {
    // Overlapping families in the same generation get separate horizontal bars.
    const lanes = [];
    for (const group of groups.sort((a, b) => a.left - b.left || a.right - b.right)) {
      const free = lanes.findIndex(end => end < group.left - 2);
      group.lane = free < 0 ? lanes.length : free;
      lanes[group.lane] = group.right;
    }
    for (const { points, children, left, right, lane } of groups) {
      const busY = childY - 12 - (ROW_GAP - 22) * (lane + 1) / (lanes.length + 1);
      const d = [`M${left} ${busY} H${right}`];
      for (const point of points) {
        const x = middleX(point);
        const y = point.y + NODE_HEIGHT;
        if (childY - y <= ROW_GAP) {
          d.push(`M${x} ${y} V${busY}`);
        } else {
          const outside = branch.width - 5 - (EDGE - 8) * lane / lanes.length;
          d.push(`M${x} ${y} V${y + 8} H${outside} V${busY} H${right}`);
        }
      }
      for (const point of children) d.push(`M${middleX(point)} ${busY} V${childY}`);
      output.push(`<path class="family-descent" d="${d.join(' ')}"/>`);
    }
  }
  return output.join('');
}

export function renderFamilyPage({ house, houses, people, relations, era, portrait, detail, profile, escapeHtml }) {
  const eras = [...new Set(people.map(person => person.facet))];
  const selected = eras.includes(era) ? era : '';
  const roots = people.filter(person => !selected || person.facet === selected).map(person => person.entry);
  const tree = makeFamilyTree(roots, relations);
  const link = (href, text, current = false) =>
    `<a class="directory-action" href="${escapeHtml(href)}"${current ? ' aria-current="page"' : ''}>${escapeHtml(text)}</a>`;
  const chart = (branch, index) => {
    const title = index === 0 ? 'ผังสายตระกูล' : `สายย่อย ${index}`;
    return `<details class="house-chart-branch"${index === 0 ? ' open' : ''}>
      <summary><strong>${title}</strong> <small>${branch.positions.size} คน · ${branch.rows} รุ่น</small></summary>
      <div class="tree-scroll house-chart-scroll" tabindex="0" role="region" aria-label="${title} เลื่อนเพื่อดูทั้งผัง">
        <div class="tree-sheet" style="width:${branch.width}px;height:${branch.height}px">
          <svg aria-hidden="true" width="${branch.width}" height="${branch.height}">${chartLines(branch)}</svg>
          ${Array.from({ length: branch.rows }, (_, i) => `<span class="house-generation" style="top:${EDGE + i * (NODE_HEIGHT + ROW_GAP) + NODE_HEIGHT / 2}px">รุ่น ${i + 1}</span>`).join('')}
          ${[...branch.positions].map(([id, point]) => {
            const person = tree.people.get(id);
            return `<div class="house-chart-person" style="left:${point.x}px;top:${point.y}px;width:${NODE_WIDTH}px;height:${NODE_HEIGHT}px">
              ${portrait(person, 'house-chart-portrait')}${profile(person)}</div>`;
          }).join('')}
        </div>
      </div>
    </details>`;
  };
  const statements = tree.statements.map(({ entry, kind, targets }) =>
    `<li>${detail(entry)} <strong>${RELATION_NAMES[kind]}</strong> ${targets.map(target => detail(target)).join(' · ')}</li>`).join('');
  return `<div class="family-page house-genealogy">
    <div class="house-chart-toolbar">
      ${portrait(house, 'house-chart-sigil', '♜')}
      <div><strong>${roots.length} คนในตระกูล</strong> ${detail(house, 'อ่านประวัติตระกูล')}
        ${eras.length > 1 ? `<nav class="family-eras" aria-label="ยุคสมัย">${link(familyHref(house), 'ทุกยุค', !selected)}
          ${eras.map(label => link(familyHref(house, label), label, label === selected)).join('')}</nav>` : ''}
      </div>
      ${houses}
    </div>
    ${tree.branches.length ? `<div class="tree-legend house-chart-legend">
      <span>พ่อแม่–ลูก</span><span class="tree-legend-union">คู่สมรส</span><span class="house-unknown-legend">ยังไม่มีข้อมูล</span>
    </div>${tree.branches.map(chart).join('')}` : '<p class="directory-empty">ยังไม่มีข้อมูลพ่อแม่ ลูก หรือคู่สมรสที่เชื่อมเป็นผังในยุคที่เลือก</p>'}
    ${tree.unconnected.length ? `<details class="tree-records house-chart-extra"><summary>สมาชิกที่ยังไม่มีเส้นเชื่อมในผัง (${tree.unconnected.length})</summary>
      <div class="tree-roster">${tree.unconnected.map(person => `<div>${portrait(person, 'tree-portrait')}${profile(person)}</div>`).join('')}</div></details>` : ''}
    ${statements ? `<details class="tree-records house-chart-extra"><summary>อ่านความสัมพันธ์ที่บันทึกไว้</summary><ul>${statements}</ul></details>` : ''}
  </div>`;
}
