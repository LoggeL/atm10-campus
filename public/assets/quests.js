import { api, copyText } from './campus-client.js?v=20261214-hive-1';
import { esc, fmt, fmtPercent, formatBerlinDateTime } from './format.js?v=20261214-hive-1';
import {
  indexBook,
  filterQuests,
  getFilters,
  bookUrl,
  stateNames,
  orderNames,
} from './quest-list.js?v=20261214-hive-1';
import { sym, chapterList, questRow, inspector, summaryView } from './quest-view.js?v=20261214-hive-1';

const $ = id => document.getElementById(id);
const compact = matchMedia('(max-width: 1090px)');
const phone = matchMedia('(max-width: 760px)');
const workspace = $('questWorkspace'),
  sheet = $('sheet'),
  filters = $('filters');
const state = getFilters(location.search);
const trail = [],
  cache = new Map();
let book,
  account = {},
  picks = new Map(),
  visible = [],
  selected = '',
  detailId = 0,
  limit = 36;
let etag,
  refreshing = false,
  planVersion = 0,
  feedbackTimer,
  sheetAnchor,
  searchRestore;
const starry = '405D2571E61694FD';
const showSprite = el => {
  el.style.backgroundImage = 'url(' + el.dataset.sheet + ')';
  delete el.dataset.sheet;
};
const sprites =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        entries => {
          for (const entry of entries)
            if (entry.isIntersecting && entry.target.dataset.sheet) {
              showSprite(entry.target);
              sprites.unobserve(entry.target);
            }
        },
        { rootMargin: '120px' }
      );
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = sym(el.dataset.icon);
function title() {
  $('bookTitle').textContent = state.plan ? 'Teamplan' : 'Questbuch';
  document.title = $('bookTitle').textContent + ' · ATM10 Campus';
  for (const a of document.querySelectorAll('.campus-nav-primary a')) {
    if (a.dataset.section === (state.plan ? 'plan' : 'quests')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
function cover() {
  const ratio = book.total ? (100 * book.done) / book.total : 0;
  $('packVersion').textContent = 'v' + book.version;
  $('bookCount').innerHTML = `<b>${fmt(book.done)}</b> von ${fmt(book.total)} Quests erledigt`;
  $('bookProgress').style.width = ratio + '%';
  $('bookPercent').textContent = fmtPercent(ratio);
  const bee = book.byId.get(starry)?.state === 'done';
  const date = formatBerlinDateTime(book.savedAt);
  const sameDay = new Date(book.savedAt).toDateString() === new Date().toDateString();
  $('lastSave').textContent = 'Stand ' + (sameDay ? date.split(' ').pop() + ' Uhr' : date);
  $('refresh').title = 'FTB-Spielstand vom ' + date + ' Uhr · Neu einlesen';
  $('milestones').innerHTML =
    `<button type="button" class="book-stats" data-summary>${sym('book')}${fmt(book.complete)} / ${fmt(book.chapters.length)} Kapitel ${sym('info')}</button>
    ${bee ? `<a href="/quests?quest=${starry}&status=done" class="bee-medal">${sym('circle')} Starry Bee</a>` : ''}
    ${book.missing.length ? `<button type="button" class="pack-issue" data-summary title="Fehlende Items im Modpack">${sym('alert')} ${fmt(book.missing.length)} blockiert</button>` : ''}`;
}
function notify(text) {
  clearTimeout(feedbackTimer);
  (sheet.open ? sheet : document.body).append($('feedback'));
  $('feedback').textContent = text;
  $('feedback').hidden = false;
  feedbackTimer = setTimeout(() => ($('feedback').hidden = true), 3200);
}
function warn(text = '') {
  $('bookWarning').textContent = text;
  $('bookWarning').hidden = !text;
  $('refresh').classList.toggle('has-warning', !!text);
}
function address(push = false) {
  const url = bookUrl(state);
  if (location.pathname + location.search !== url) {
    if (push) history.pushState({ inspector: true }, '', url);
    else history.replaceState(state.selected ? history.state : null, '', url);
  }
}
function openSheet(id) {
  if (sheet.open && sheet.firstElementChild.id === id) return;
  if (sheet.open) closeSheet();
  const panel = $(id);
  sheetAnchor = document.createComment('sheet position');
  panel.replaceWith(sheetAnchor);
  sheet.prepend(panel);
  sheet.setAttribute('aria-label', panel.getAttribute('aria-label'));
  if (id === 'rail') $('openChapters').setAttribute('aria-expanded', 'true');
  sheet.showModal();
  sheet.scrollTop = 0;
  panel.scrollTop = 0;
  panel.querySelector('[data-dismiss]')?.focus({ preventScroll: true });
  if (id === 'rail') $('chapterList').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}
function closeSheet(clearSelection = false) {
  if (!sheet.open) return;
  const active = sheet.firstElementChild.id;
  sheet.close();
  sheetAnchor.replaceWith(sheet.firstElementChild);
  document.body.append($('feedback'));
  if (active === 'inspector' && clearSelection) {
    state.selected = '';
    trail.length = 0;
    if (history.state?.inspector) history.back();
    else address();
  }
  $('openChapters').setAttribute('aria-expanded', 'false');
}
sheet.addEventListener('cancel', e => {
  e.preventDefault();
  closeSheet(true);
});
for (const dialog of [sheet, $('summary')])
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      dialog === sheet ? closeSheet(true) : dialog.close();
  });
for (const size of [phone, compact]) size.addEventListener('change', () => closeSheet());
function rail() {
  const counts = new Map();
  for (const id of picks.keys()) {
    const chapter = book.byId.get(id)?.chapter;
    counts.set(chapter, (counts.get(chapter) || 0) + 1);
  }
  $('chapterList').innerHTML = chapterList(book, state, $('chapterSearch').value.trim(), counts);
  $('activeChapter').textContent = book.chapters.find(c => c.key === state.chapter)?.title || 'Alle Kapitel';
}
function paintRows() {
  sprites?.disconnect();
  const slice = visible.slice(0, limit);
  $('questRows').innerHTML =
    slice.map(q => questRow(book, q, selected, picks.get(q.id))).join('') ||
    (state.plan && !picks.size
      ? planIntro()
      : `<div class="q-empty">${sym('search')}<h3>Keine passenden Quests</h3><p>Versuch einen anderen Suchbegriff oder ändere deine Filter.</p><button class="q-link" type="button" data-reset>Alle Filter löschen</button></div>`);
  for (const icon of $('questRows').querySelectorAll('[data-sheet]')) {
    if (sprites) sprites.observe(icon);
    else showSprite(icon);
  }
  $('loadMore').hidden = visible.length <= limit;
  $('loadMore').textContent = fmt(Math.min(36, visible.length - limit)) + ' weitere Quests laden';
}
function planIntro() {
  const list = filterQuests(book, getFilters('?status=ready'), picks).rows.slice(0, 3);
  return `<div class="q-empty plan-intro">${sym('flag')}<h2>Noch keine Teamziele</h2>
    <p>Übernimm im Questbuch eine Quest. Hier sieht jeder, wer woran arbeitet. Erledigte Quests verschwinden automatisch aus dem Plan.</p>
    <a class="claim-goal" href="/quests">Zum Questbuch</a></div>
    ${list.length ? '<h3 class="plan-lead">Vorschläge für den Einstieg</h3>' : ''}
    ${list.map(q => '<a class="plan-proposal" href="' + bookUrl({ selected: q.id }) + '"><span>' + esc(q.title) + '</span><small>' + esc(book.chapters[q.chapter].title) + '</small>' + sym('right') + '</a>').join('')}`;
}
async function inspect(resetScroll = true) {
  const id = ++detailId;
  const q = book.byId.get(selected),
    container = $('questDetail');
  $('shareQuest').disabled = !q;
  if (!q) {
    container.innerHTML = `<div class="q-empty">${sym('book')}<p>Wähle eine Quest aus, um ihre Aufgaben zu sehen.</p></div>`;
    return;
  }
  const paint = d => {
    const expanded = resetScroll ? null : [...container.querySelectorAll('details')].map(e => e.open);
    container.innerHTML = inspector(book, q, d, picks.get(q.id), account, book.byId.get(trail.at(-1)));
    if (expanded)
      container.querySelectorAll('details').forEach((el, i) => {
        if (i < expanded.length) el.open = expanded[i];
      });
  };
  if (resetScroll) $('inspector').scrollTop = 0;
  if (cache.has(q.id)) {
    paint(cache.get(q.id));
    return;
  }
  if (resetScroll || !container.querySelector('.task-list')) paint(null);
  try {
    const detail = await api('/api/quests/' + q.id);
    if (id !== detailId) return;
    if (cache.size >= 80) cache.delete(cache.keys().next().value);
    cache.set(q.id, detail);
    paint(detail);
  } catch {
    if (id === detailId) {
      container.querySelector('.q-quiet')?.remove();
      container.insertAdjacentHTML(
        'beforeend',
        '<button class="q-muted-action" data-detail-retry>Details erneut laden</button>'
      );
    }
  }
}
function show(id, follow = false) {
  if (!book.byId.has(id)) return;
  if (follow && selected && selected !== id) trail.push(selected);
  else if (!follow) trail.length = 0;
  const push = compact.matches && !sheet.open && !state.selected;
  selected = state.selected = id;
  address(push);
  for (const b of $('questRows').querySelectorAll('[data-quest]'))
    b.setAttribute('aria-pressed', String(b.dataset.quest === id));
  if (compact.matches) openSheet('inspector');
  void inspect();
}
function render({ direct = false, reset = false, refresh = false } = {}) {
  title();
  const chapter = book.chapters.find(c => c.key === state.chapter);
  if (!chapter) state.chapter = '';
  const deep = book.byId.get(state.selected);
  if (direct && deep) {
    if (deep.hidden) state.kind = 'hidden';
    if (deep.state === 'done' && state.status === 'open') state.status = 'done';
    if (!state.chapter && !state.query && !state.plan) state.chapter = book.chapters[deep.chapter].key;
  }
  const { rows, counts, order } = filterQuests(book, state, picks);
  visible = rows;
  const emptyPlan = state.plan && !picks.size;
  workspace.classList.toggle('empty-plan', emptyPlan);
  if (emptyPlan && sheet.open) closeSheet();
  if (emptyPlan || (state.plan && state.selected && !picks.has(state.selected) && !trail.length)) state.selected = '';
  if (reset) {
    limit = 36;
    trail.length = 0;
    state.selected = '';
  }
  selected = state.selected && book.byId.has(state.selected) ? state.selected : rows[0]?.id || '';
  if (direct && deep && state.selected) {
    const index = rows.indexOf(deep);
    if (index > 0) visible = [deep, ...rows.slice(0, index), ...rows.slice(index + 1)];
    if (compact.matches) openSheet('inspector');
  }
  const activeChapter = book.chapters.find(c => c.key === state.chapter);
  rail();
  if ($('questSearch').value !== state.query) $('questSearch').value = state.query;
  $('sortOrder').value = state.order;
  $('questKind').value = state.kind;
  filters.querySelector('i').hidden = state.kind === 'any' && state.order === 'near';
  $('questStates').innerHTML = Object.entries(stateNames)
    .map(
      ([k, label]) =>
        `<button type="button" data-status="${k}" aria-pressed="${state.status === k}">${label}<span>${fmt(counts[k])}</span></button>`
    )
    .join('');
  $('listTitle').textContent = state.query
    ? 'Suchergebnisse'
    : state.plan
      ? 'Teamziele'
      : activeChapter?.title ||
        (state.kind === 'hidden'
          ? 'Ausgeblendete Quests'
          : state.kind === 'missing'
            ? 'Fehlende Items'
            : orderNames[order]);
  $('resultCount').textContent = fmt(rows.length) + (rows.length === 1 ? ' Quest' : ' Quests');
  const note = $('resultNote');
  note.hidden = true;
  if (state.kind === 'hidden') {
    note.hidden = false;
    note.textContent = 'Diese Einträge sind im Spiel ausgeblendet und zählen nicht zum Questziel.';
  } else if (
    state.kind === 'any' &&
    counts.missing &&
    !state.query &&
    ['all', 'open'].includes(state.status) &&
    activeChapter
  ) {
    note.hidden = false;
    note.innerHTML = `<button type="button" data-summary>${sym('alert')} Fehlendes Item im Pack</button>`;
  }
  paintRows();
  if (!emptyPlan && (!compact.matches || (sheet.open && sheet.firstElementChild.id === 'inspector')))
    void inspect(!refresh);
  if (!direct) address();
}
function resetList(values, options = {}) {
  Object.assign(state, values);
  render({ reset: true });
  if (options.top && $('questWorkspace').getBoundingClientRect().top < 60) workspace.scrollIntoView({ block: 'start' });
}
function chooseChapter(key) {
  closeSheet();
  filters.open = false;
  const c = book.chapters.find(c => c.key === key);
  const next = state.kind === 'hidden' ? 'all' : c && c.total === c.done ? 'done' : 'open';
  searchRestore = undefined;
  resetList({ chapter: key, query: '', status: next, kind: state.kind === 'hidden' ? 'hidden' : 'any' }, { top: true });
  const item = $('chapterList').querySelector('[aria-pressed=true]');
  if (item) {
    const list = $('chapterList'),
      box = list.getBoundingClientRect(),
      selected = item.getBoundingClientRect();
    if (selected.top < box.top || selected.bottom > box.bottom) list.scrollTop += selected.top - box.top - 10;
  }
}
function reset() {
  closeSheet();
  filters.open = false;
  searchRestore = undefined;
  $('chapterSearch').value = '';
  resetList({ chapter: '', query: '', status: 'open', kind: 'any', order: 'near' }, { top: true });
}
function applyPlan(data) {
  account = data;
  picks = new Map(data.picks.map(p => [p.id, p]));
}
async function claim(button) {
  const id = button.dataset.claim,
    previous = picks.get(id);
  if (button.disabled) return;
  button.disabled = true;
  planVersion++;
  try {
    const result = await api('/api/quests/plan/' + id, {
      method: 'PUT',
      body: { active: !previous, at: previous?.at },
    });
    applyPlan(result);
    notify(previous ? 'Ziel freigegeben' : 'In den Teamplan aufgenommen');
    if (state.plan && previous) {
      closeSheet();
      state.selected = '';
      trail.length = 0;
    }
    render({ refresh: true });
  } catch (e) {
    button.disabled = false;
    notify(e.message);
    void refresh();
  } finally {
    planVersion++;
  }
}
async function refresh(force = false) {
  if (refreshing || (document.hidden && !force)) return;
  refreshing = true;
  const version = planVersion;
  $('refresh').disabled = true;
  let stale = false;
  const get = async (url, options) => {
    const r = await fetch(url, options);
    stale = r.headers.get('x-quest-stale') === '1';
    return r;
  };
  try {
    const [result, team] = await Promise.all([
      api('/api/quests', { etag, returnMeta: true, fetchImpl: get, cache: 'no-cache' }),
      api('/api/quests/plan').catch(() => null),
    ]);
    const first = !book;
    const planChanged = team && version === planVersion && JSON.stringify(team) !== JSON.stringify(account);
    if (planChanged) applyPlan(team);
    if (!result.notModified) {
      book = indexBook(result.data);
      etag = result.etag;
      cache.clear();
      cover();
    }
    $('waiting').hidden = true;
    workspace.hidden = false;
    $('retry').hidden = true;
    if (first || !result.notModified || planChanged) render({ direct: first, refresh: !first });
    const old = Date.now() - book.savedAt > 86400000;
    warn(
      stale
        ? 'Spielstand gerade nicht lesbar. Du siehst den letzten bestätigten Stand.'
        : !team
          ? 'Der Teamplan ist vorübergehend nicht erreichbar.'
          : old
            ? 'Der letzte gespeicherte Queststand ist älter als ein Tag.'
            : ''
    );
    if (force && !stale) notify('Weltstand geprüft');
  } catch (e) {
    $('waiting').hidden = true;
    warn(book ? 'Verbindung unterbrochen. Der letzte Stand bleibt sichtbar.' : e.message);
    $('retry').hidden = !!book;
  } finally {
    refreshing = false;
    $('refresh').disabled = false;
  }
}
$('refresh').onclick = $('retry').onclick = () => refresh(true);
$('openChapters').onclick = () => openSheet('rail');
$('findChapter').onclick = () => {
  const input = $('chapterSearch');
  input.hidden = !input.hidden;
  if (input.hidden) {
    input.value = '';
    rail();
  } else input.focus();
};
$('chapterSearch').oninput = rail;
$('sortOrder').onchange = e => {
  const order = e.target.value;
  filters.open = false;
  resetList({ order, status: order === 'recent' ? 'done' : state.order === 'recent' ? 'open' : state.status });
};
$('questKind').onchange = e => {
  const kind = e.target.value;
  filters.open = false;
  resetList({
    kind,
    status: kind === 'hidden' ? 'all' : 'open',
    order: state.order === 'recent' ? 'near' : state.order,
  });
};
$('questSearch').oninput = e => {
  if (!book) return;
  const query = e.target.value;
  if (query && !state.query) searchRestore = { status: state.status, chapter: state.chapter, kind: state.kind };
  const restore = !query
    ? searchRestore || { status: 'open' }
    : !state.query
      ? { status: 'all', chapter: '', kind: state.kind === 'hidden' ? 'hidden' : 'any' }
      : {};
  resetList({ query, ...restore });
};
$('loadMore').onclick = () => {
  const previous = limit;
  limit += 36;
  paintRows();
  $('questRows').children[previous]?.focus({ preventScroll: true });
};
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') filters.open = false;
  if (
    sheet.open ||
    $('summary').open ||
    !book ||
    e.target.closest('input,textarea,select') ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return;
  if (e.key === '/') {
    e.preventDefault();
    $('questSearch').focus();
  }
  if (['ArrowDown', 'ArrowUp'].includes(e.key) && e.target.closest('[data-quest]')) {
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? e.target.nextElementSibling : e.target.previousElementSibling;
    if (next) {
      next.focus();
      if (!compact.matches) show(next.dataset.quest);
    }
  }
});
document.addEventListener('click', async e => {
  if (!filters.contains(e.target)) filters.open = false;
  const action = e.target.closest('button');
  if (!action || !book) return;
  const a = action.dataset;
  if ('dismiss' in a) closeSheet(true);
  if ('chapter' in a) chooseChapter(a.chapter);
  if ('reset' in a) reset();
  if ('quest' in a) show(a.quest);
  if ('follow' in a) {
    $('summary').close();
    show(a.follow, true);
  }
  if ('prev' in a) {
    selected = state.selected = trail.pop();
    address();
    paintRows();
    void inspect();
  }
  if ('status' in a)
    resetList({ status: a.status, order: state.order === 'recent' && a.status !== 'done' ? 'near' : state.order });
  if ('claim' in a) void claim(action);
  if ('detailRetry' in a) void inspect();
  if ('close' in a) $('summary').close();
  if ('hidden' in a) {
    $('summary').close();
    resetList({ kind: 'hidden', status: 'all', chapter: '', query: '', plan: false }, { top: true });
  }
  if ('summary' in a) {
    $('summary').innerHTML = summaryView(book);
    $('summary').showModal();
  }
  if ('copy' in a || action.id === 'shareQuest') {
    const text = a.copy || location.origin + bookUrl({ selected });
    try {
      if (!(await copyText(text))) throw Error();
      notify(a.copy ? 'Item-ID kopiert' : 'Questlink kopiert');
    } catch {
      window.prompt('Zum Kopieren auswählen', text);
    }
  }
});
window.addEventListener('popstate', () => {
  closeSheet();
  Object.assign(state, getFilters(location.search));
  trail.length = 0;
  if (book) render({ direct: !!state.selected });
});
compact.addEventListener('change', () => {
  if (!compact.matches && book) void inspect();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh();
});
window.addEventListener('pageshow', e => {
  if (e.persisted) void refresh();
});
title();
void refresh();
setInterval(refresh, 30000);
