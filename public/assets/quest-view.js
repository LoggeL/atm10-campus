import { esc, fmt, formatBerlinDateTime } from './format.js?v=20261214-hive-1';

const paths = {
  book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14"/>',
  chapters: '<path d="M4 3v18M9 3v18M14 4l5 16M14 8l5-1"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  star: '<path fill="currentColor" stroke="none" d="M10 1h4v5h2v2h7v4h-3v2h-3v3h2v5h-4v-2h-2v-2h-2v2H9v2H5v-5h2v-3H4v-2H1V8h7V6h2z"/>',
  refresh: '<path d="M20 5v5h-5M4 19v-5h5m-4.9-4a8.2 8.2 0 0 1 15-2l.9 2M4 14l1 2a8.2 8.2 0 0 0 15-2"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  sliders:
    '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6" stroke-width="2.5"/>',
  circle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  flag: '<path d="M5 22V4c6-5 8 4 15-1v11c-7 5-9-4-15 1"/>',
  link: '<path d="m9 15 6-6m-2-2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-5.8 0M11 17l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 5.8 0"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v12h1"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v1"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0m-4 8v1"/>',
  alert: '<path d="M12 3 2 21h20L12 3zM12 10v4m0 3v.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  back: '<path d="m11 5-7 7 7 7M4 12h16"/>',
  bolt: '<path d="M14 2 4 14h7l-1 8 10-12h-8z"/>',
  list: '<path d="M10 6h11M10 12h11M10 18h11M3 6h2m-2 6h2m-2 6h2"/>',
};
export const sym = name => `<svg class="q-symbol" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
const questStatus = { ready: 'Bereit', waiting: 'Wartet', missing: 'Item fehlt', done: 'Erledigt' };
const chapterGroup = {
  'Main Questline': 'Hauptreihe',
  'Tools and Gear': 'Ausrüstung',
  Tech: 'Technik',
  Exploration: 'Erkundung',
  Storage: 'Lagerung',
  Power: 'Energie',
  Magic: 'Magie',
  Logistics: 'Logistik',
  Resources: 'Ressourcen',
};
const icons = { ready: 'unlock', waiting: 'lock', done: 'circle', missing: 'alert' };
const chapterName = c => c.title.replace(/^Chapter (\d+):\s*/, '$1 · ');
export function sprite(book, index, lazy = false) {
  if (index == null) return sym('book');
  const { revision, columns, rows } = book.atlas;
  const sheet = Math.floor(index / (columns * rows));
  const x = index % columns,
    y = Math.floor(index / columns) % rows;
  const url = `/api/quests/icons/${revision}/${sheet}.webp`;
  const defer = lazy && sheet !== 0;
  return `<span class="q-item" aria-hidden="true" ${defer ? 'data-sheet="' + url + '"' : ''} style="${defer ? '' : 'background-image:url(' + url + ');'}background-size:${columns * 100}% ${rows * 100}%;background-position:${(x / (columns - 1)) * 100}% ${(y / (rows - 1)) * 100}%"></span>`;
}

export function chapterList(book, state, term, counts) {
  const clean = s => s.toLowerCase().replace(/_/g, ' ');
  const all = `<button type="button" class="chapter all-chapters" data-chapter="" aria-pressed="${!state.chapter}">
    ${sym('grid')}<span>Alle Kapitel</span><strong>${fmt(book.chapters.length)}</strong></button>`;
  let group,
    html = '';
  for (const [i, c] of book.chapters.entries()) {
    const title = chapterName(c);
    const label = chapterGroup[c.group] ?? c.group;
    if (term && !clean([c.key, c.title, c.group, label].join(' ')).includes(clean(term))) continue;
    if (state.plan && !counts.get(i)) continue;
    if (group !== label) {
      group = label;
      html += `<h3>${esc(label)}</h3>`;
    }
    const done = c.total > 0 && c.total === c.done;
    html += `<button type="button" class="chapter${done ? ' is-done' : ''}" data-chapter="${esc(c.key)}" aria-pressed="${state.chapter === c.key}" title="${esc(c.title)} · ${fmt(c.done)} von ${fmt(c.total)} erledigt">
      ${sprite(book, c.icon)}
      <span class="chapter-content"><span>${esc(title)}</span>${!done && !state.plan ? `<span class="chapter-meter"><i style="width:${Math.floor((c.done * 100) / Math.max(1, c.total))}%"></i></span>` : ''}</span>
      <span class="chapter-count">${state.plan ? fmt(counts.get(i)) : done ? sym('circle') : fmt(c.done) + '/' + fmt(c.total)}</span>
    </button>`;
  }
  return all + (html || `<p class="q-empty-small">${term ? 'Kein Kapitel gefunden.' : 'Noch keine Teamziele.'}</p>`);
}

const status = q =>
  `<span class="q-state s-${q.state}">${q.state === 'ready' ? '<i></i>' : sym(icons[q.state])}${questStatus[q.state]}</span>`;
export function questRow(book, q, selected, pick) {
  const chapter = book.chapters[q.chapter];
  return `<button type="button" data-quest="${q.id}" class="quest-row" aria-pressed="${selected === q.id}">
    <span class="q-slot">${sprite(book, q.icon, true)}</span>
    <span class="q-row-text">
      <strong>${esc(q.title)}</strong>
      <span>${esc(chapterName(chapter))}${q.state !== 'done' && !q.hidden && !pick ? ' · ' + fmt(chapter.total - chapter.done) + ' offen' : ''}${q.optional ? ' <span class="extra-tag">· Optional</span>' : ''}${pick ? ' · ' + esc(pick.owner) : ''}</span>
    </span>
    <span class="q-row-state">
    ${q.active && q.total > 1 ? `<span class="q-counter">${q.finished}/${q.total}</span>` : q.unlocks && q.state === 'ready' ? `<span class="q-gain" title="Schaltet ${q.unlocks} weitere Quests frei">${sym('bolt')}+${fmt(q.unlocks)}</span>` : ''}
    ${pick ? `<span class="q-owner" title="Übernommen von ${esc(pick.owner)}">${sym('flag')}</span>` : ''}
    ${status(q)}</span>
    <span class="row-arrow">${sym('right')}</span>
  </button>`;
}

function targetLabel(t) {
  const name = esc(t.title);
  if (t.customInstruction && !t.consume) return name;
  if (t.type === 'location') {
    const axes = ['X', 'Y', 'Z'];
    const range = t.location.size.flatMap((size, i) =>
      size > 1e5
        ? []
        : axes[i] +
          ' ' +
          fmt(t.location.position[i]) +
          (size > 1 ? ' bis ' + fmt(t.location.position[i] + size - 1) : '')
    );
    return name + ' · ' + range.join(', ');
  }
  if (t.type === 'checkmark') return t.title === 'Im Questbuch bestätigen' ? name : name + ' im Questbuch bestätigen';
  if (t.alternative) return name + ' oder eine Alternative' + (t.consume ? ' abgeben' : '');
  if (t.consume) return name + ' abgeben';
  const suffix = {
    kill: 'besiegen',
    biome: 'besuchen',
    structure: 'finden',
    dimension: 'betreten',
    observation: 'beobachten',
    advancement: 'erreichen',
  };
  return name + (suffix[t.type] ? ' ' + suffix[t.type] : '');
}
function taskView(book, t) {
  const current = t.done ? t.amount : Math.min(t.amount, t.progress);
  const target = t.target && !t.matches?.length;
  const displayId = t.missing || (target && t.type === 'item');
  const info = t.filter ? 'Filter im Spiel prüfen' : t.matches?.length > 1 ? 'Mögliche Items und Tags' : 'Itemfilter';
  return `<li class="q-task${t.done ? ' complete' : ''}">
    <div class="task-line">${t.icon == null ? sym(t.done ? 'circle' : t.type === 'checkmark' ? 'book' : 'list') : sprite(book, t.icon)}
    <div><strong>${targetLabel(t)}</strong>${t.optional ? '<small>Optional</small>' : ''}
    ${displayId ? `<button type="button" class="item-copy" data-copy="${esc(t.target)}" title="Item-ID kopieren">${esc(t.target)} ${sym('copy')}</button>` : ''}</div>
    <span class="q-counter">${t.done ? sym('circle') : fmt(current) + ' / ' + fmt(t.amount)}</span></div>
    ${t.progress && !t.done && t.amount > 1 ? `<progress value="${current}" max="${t.amount}"></progress>` : ''}
    ${
      t.matches?.length || t.filter
        ? `<details class="task-options"><summary>${info}${t.matches?.length ? ' (' + fmt(t.matches.length) + ')' : ''}</summary>
      ${(t.matches ?? []).map(x => `<button type="button" class="item-copy" data-copy="${esc(x)}">${esc(x)} ${sym('copy')}</button>`).join('')}
      ${t.filter ? `<code>${esc(t.filter)}</code>` : ''}</details>`
        : ''
    }
    ${t.components ? `<details class="task-options"><summary>Item-Variante beachten</summary><code>${esc(JSON.stringify(t.components))}</code></details>` : ''}
    ${t.criterion ? `<small>${esc(t.criterion)}</small>` : ''}
    ${t.missing ? '<p class="task-issue">FTB meldet dieses Item als fehlend. Die Quest bleibt bis zur Klärung im Pack offen.</p>' : ''}
  </li>`;
}
function rel(book, id, task, met) {
  const q = book.byId.get(id);
  if (!q) return '';
  const c = book.chapters[q.chapter];
  return `<button class="q-relation" type="button" data-follow="${id}">
    ${sprite(book, q.icon)}<span>${esc(q.title)}${task ? `<small>Aufgabe · ${esc(task)}</small>` : ''}
      ${!task ? `<small>${esc(chapterName(c))}</small>` : ''}</span>
    ${met || (met == null && q.state === 'done') ? `<span class="s-done">${sym('circle')}</span>` : sym('right')}</button>`;
}
export function inspector(book, q, d, pick, account, back) {
  const chapter = book.chapters[q.chapter];
  const canRelease = pick && (pick.owner === account.user || account.admin);
  const label = !pick
    ? 'Quest übernehmen'
    : pick.owner === account.user
      ? 'Ziel freigeben'
      : 'Ziel von ' + esc(pick.owner) + (canRelease ? ' freigeben' : '');
  const claim = q.state !== 'done' && !q.hidden;
  const buttons = claim
    ? `<button class="claim-goal ${pick ? 'claimed' : ''}" type="button" data-claim="${q.id}" ${!account.user || (pick && !canRelease) ? 'disabled' : ''}>
    ${sym(pick ? 'check' : 'flag')}${label}</button>`
    : '';
  const heading = `${back ? `<button class="q-link back-link" type="button" data-prev>${sym('back')}Zurück zu ${esc(back.title)}</button>` : ''}
    <div class="q-detail-lead">
      <div class="q-slot q-large">${sprite(book, q.icon)}</div>
      <div><button class="q-chapter-link" data-chapter="${esc(chapter.key)}" type="button">${esc(chapterName(chapter))} ${sym('right')}</button>
      <h2 tabindex="-1" id="detailHeading">${esc(q.title)}</h2></div>
    </div>
    <div class="q-subline">${status(q)}${q.optional ? '<span>Optional</span>' : ''}${q.hidden ? '<span>Ausgeblendet</span>' : ''}
      ${q.completedAt ? '<span>' + esc(formatBerlinDateTime(q.completedAt)) + '</span>' : ''}${pick && canRelease ? '<span>' + esc(pick.owner) + '</span>' : ''}</div>
    ${buttons}`;
  if (!d) return heading + '<p class="q-quiet">Aufgaben werden geladen …</p>';
  const meets = d.dependencies.filter(x => x.met).length;
  const start = d.startPath?.length
    ? `<section class="quest-start">
    <h3>Hier kannst du anfangen</h3>
    ${rel(book, d.startPath[0])}
    <details><summary>Weg zur Quest ansehen</summary><ol>
    ${d.startPath
      .slice(1)
      .map(id => `<li>${rel(book, id)}</li>`)
      .join('')}
    </ol><p>Das ist ein möglicher Weg. Weitere Voraussetzungen siehst du bei der jeweiligen Quest.</p></details></section>`
    : '';
  const gate = q.needed
    ? `Noch ${fmt(q.needed)} ${q.needed === 1 ? 'Voraussetzung' : 'Voraussetzungen'} ${d.started ? 'beginnen' : 'erfüllen'}.`
    : '';
  const deps = d.dependencies.length
    ? `<details class="q-fold" ${q.needed ? 'open' : ''}>
    <summary>Voraussetzungen <span>${fmt(Math.min(meets, d.target))} / ${fmt(d.target)}</span>${sym('down')}</summary>
    ${gate ? `<p>${gate}${d.flexible ? ' Du kannst Aufgaben schon vorher anfangen.' : ''}</p>` : ''}
    ${d.target < d.dependencies.length ? `<p>${fmt(d.target)} von ${fmt(d.dependencies.length)} ${d.started ? 'anfangen' : 'abschließen'}.</p>` : ''}
    ${[...d.dependencies]
      .sort((a, b) => a.met - b.met)
      .map(x => rel(book, x.id, x.task, x.met))
      .join('')}</details>`
    : '';
  const taskList = `<section class="task-list">
    <h3>Aufgaben <span>${fmt(q.finished)} / ${fmt(q.total)}</span></h3>
    ${d.sequential ? '<p>In dieser Reihenfolge erledigen.</p>' : ''}
    ${d.tasks.every(t => t.optional) ? '<p>Eine der folgenden Aufgaben reicht aus.</p>' : ''}
    <ul>${d.tasks.map(t => taskView(book, t)).join('')}</ul></section>`;
  return (
    heading +
    `${d.subtitle ? `<p class="q-subtitle">${esc(d.subtitle)}</p>` : ''}
    ${start}${q.needed ? deps + taskList : taskList + deps}
    ${
      d.follow.length
        ? `<details class="q-fold" ${q.unlocks ? 'open' : ''}><summary>Folgequests <span>${fmt(d.follow.length)}</span>${sym('down')}</summary>
      ${d.follow.map(id => rel(book, id)).join('')}</details>`
        : ''
    }
    ${d.description ? `<details class="q-fold q-guide" open><summary>Aus dem Questbuch ${sym('down')}</summary><p lang="en">${esc(d.description)}</p></details>` : ''}`
  );
}
export function summaryView(book) {
  const visible = book.visible;
  const optional = visible.filter(q => q.optional);
  const hidden = book.quests.length - visible.length;
  const count = group => fmt(group.filter(q => q.state === 'done').length) + ' / ' + fmt(group.length);
  return `<div class="pack-heading"><h2>Questfortschritt</h2><button class="icon-btn" type="button" data-close aria-label="Schließen">${sym('close')}</button></div>
    <p>Alle sichtbaren Quests zählen zum Ziel. Ein Haken im Spielstand eures Teams bestätigt den Abschluss.</p>
    <dl><dt>Pflichtquests</dt><dd>${count(visible.filter(q => !q.optional))}</dd><dt>Optionale Quests</dt><dd>${count(optional)}</dd>
      <dt>Kapitel vollständig</dt><dd>${fmt(book.complete)} / ${fmt(book.chapters.length)}</dd></dl>
    ${
      book.missing.length
        ? `<h3>Fehlende Pack-Items</h3><p>Diese offenen Quests verlangen Items, die FTB im Pack nicht findet.</p>
      ${book.missing.map(q => rel(book, q.id)).join('')}`
        : ''
    }
    <p>Das Pack blendet ${fmt(hidden)} weitere Quests und ${fmt(book.notices)} Einträge mit Urheberhinweisen aus. Sie zählen nicht zum Ziel.</p>
    <button class="q-link" type="button" data-hidden>Ausgeblendete Quests ansehen ${sym('right')}</button>
    <p class="q-quiet">FTB Quests · ATM10 ${esc(book.version)} · ${esc(formatBerlinDateTime(book.savedAt))}</p>`;
}
