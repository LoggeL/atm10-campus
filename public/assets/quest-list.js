export const stateNames = { open: 'Offen', ready: 'Bereit', waiting: 'Wartet', done: 'Erledigt', all: 'Alle' };
export const orderNames = {
  near: 'Fast fertige Kapitel',
  impact: 'Meiste Freischaltungen',
  progress: 'Angefangen zuerst',
  book: 'Im Questbuch',
  alpha: 'Nach Namen',
  recent: 'Zuletzt erledigt',
};
const kinds = ['any', 'main', 'optional', 'active', 'missing', 'hidden'];
export const normalize = value =>
  String(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[_./:\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export const chapterGroup = {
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
export function chapterTerms(c) {
  const aliases = { 'Productive Bees': 'Produktive Bienen', 'The Bumblezone': 'Bienen Hummeln' };
  return normalize([c.title, c.key, c.group, chapterGroup[c.group], aliases[c.title]].join(' '));
}

const compare = new Intl.Collator('de', { numeric: true, sensitivity: 'base' }).compare;
export function getFilters(search) {
  const params = new URLSearchParams(search);
  const preset = (name, values) => (values.includes(params.get(name)) ? params.get(name) : values[0]);
  return {
    plan: params.get('plan') === '1',
    chapter: params.get('chapter') || '',
    query: params.get('q') || '',
    status: preset('status', Object.keys(stateNames)),
    kind: preset('kind', kinds),
    order: preset('order', Object.keys(orderNames)),
    selected: (params.get('quest') || '').toUpperCase(),
  };
}
export function bookUrl(filters) {
  const url = new URLSearchParams();
  if (filters.plan) url.set('plan', '1');
  for (const [k, v] of [
    ['chapter', filters.chapter],
    ['q', filters.query],
    ['quest', filters.selected],
    ['status', filters.status !== 'open' && filters.status],
    ['kind', filters.kind !== 'any' && filters.kind],
    ['order', filters.order !== 'near' && filters.order],
  ]) {
    if (v) url.set(k, v);
  }
  return '/quests' + (url.size ? '?' + url : '');
}
export function indexBook(data) {
  const byId = new Map();
  const chapterNames = data.chapters.map(chapterTerms);
  for (const [i, q] of data.quests.entries()) {
    q.index = i;
    q.name = normalize(q.title);
    q.translated = q.alias ? normalize(q.alias) : '';
    const words = normalize([q.title, q.search, q.id].join(' '));
    let extra = '';
    if (/\bbees?\b/.test(words)) extra += ' bienen';
    if (/\bbeehives?\b/.test(words)) extra += ' bienenstock bienenstocke';
    if (/\bhoney/.test(words)) extra += ' honig';
    if (/\bhoneycomb/.test(words)) extra += ' waben';
    if (/\bmusic disc\b/.test(words)) extra += ' schallplatte';
    // ATM10 8.7 kept the quest ID but replaced the discontinued Bumblezone disc.
    if (words.includes('the bumblezone music disc hive speed beepop')) extra += ' flight of the bumblebee';
    q.match = words + ' ' + chapterNames[q.chapter] + ' ' + q.translated + extra;
    byId.set(q.id, q);
  }
  const visible = data.quests.filter(q => !q.hidden);
  const done = visible.filter(q => q.state === 'done').length;
  return {
    ...data,
    byId,
    visible,
    done,
    total: visible.length,
    complete: data.chapters.filter(c => c.total && c.done === c.total).length,
    missing: visible.filter(q => q.state === 'missing'),
  };
}

const fitsKind = (q, kind) => {
  if (kind === 'hidden') return q.hidden;
  if (q.hidden) return false;
  if (kind === 'main') return !q.optional;
  if (kind === 'optional') return q.optional;
  if (kind === 'active') return q.active;
  if (kind === 'missing') return q.state === 'missing';
  return true;
};
const fitsStatus = (q, status) => status === 'all' || (status === 'open' ? q.state !== 'done' : q.state === status);
const terms = query => query.split(' ').filter(Boolean);
const matches = (q, words) => words.every(w => q.match.includes(w));

// A shared link can outlive a completion, a pack update or a jump to another chapter.
// Keep compatible filters, but ensure the requested quest also appears in the list.
export function focusFilters(book, state) {
  const q = book.byId.get(state.selected);
  if (!q) return { ...state, selected: '' };
  const current = { ...state };
  if (!fitsKind(q, current.kind)) current.kind = q.hidden ? 'hidden' : 'any';
  if (!fitsStatus(q, current.status)) {
    current.status = q.state === 'done' ? 'done' : 'open';
    if (current.status === 'open' && current.order === 'recent') current.order = 'near';
  }
  if (!matches(q, terms(normalize(current.query)))) current.query = '';
  if (current.chapter || (!current.query && !current.plan)) current.chapter = book.chapters[q.chapter].key;
  return current;
}

export function filterQuests(book, state, picks) {
  const { chapters } = book;
  const query = normalize(state.query),
    words = terms(query);
  const hidden = state.kind === 'hidden';
  const base = (hidden ? book.quests : book.visible).filter(q => {
    if (!fitsKind(q, state.kind) || (state.chapter && chapters[q.chapter].key !== state.chapter)) return false;
    if (state.plan && !picks.has(q.id)) return false;
    return matches(q, words);
  });
  const counts = { all: base.length, open: 0, waiting: 0, ready: 0, done: 0, missing: 0 };
  for (const q of base) {
    counts[q.state]++;
    if (q.state !== 'done') counts.open++;
  }
  const rows = base.filter(q => fitsStatus(q, state.status));
  const openCount = q => chapters[q.chapter].total - chapters[q.chapter].done;
  const rank = q => {
    if (q.name === query || q.translated === query) return 0;
    if (q.name.startsWith(query) || q.translated.startsWith(query)) return 1;
    if (q.name.includes(query) || q.translated.includes(query)) return 2;
    return 3;
  };
  const remaining = q => q.total - q.finished;
  const active = q => Number(Boolean(q.active));
  const priority = { ready: 0, waiting: 1, missing: 2, done: 3 };
  const gain = q => q.unlocks || 0;
  const order = state.order === 'near' && state.status === 'done' ? 'recent' : state.order;
  rows.sort((a, b) => {
    if (query && rank(a) !== rank(b)) return rank(a) - rank(b);
    if (state.plan && order === 'near') return picks.get(b.id).at - picks.get(a.id).at || a.index - b.index;
    const preferred = priority[a.state] - priority[b.state];
    switch (order) {
      case 'book':
        return a.index - b.index;
      case 'alpha':
        return compare(a.title, b.title) || a.index - b.index;
      case 'recent':
        return (b.completedAt || 0) - (a.completedAt || 0) || a.index - b.index;
      case 'impact':
        return preferred || gain(b) - gain(a) || a.index - b.index;
      case 'progress':
        return active(b) - active(a) || preferred || remaining(a) - remaining(b) || a.index - b.index;
      default:
        return (
          preferred ||
          openCount(a) - openCount(b) ||
          a.chapter - b.chapter ||
          active(b) - active(a) ||
          gain(b) - gain(a) ||
          remaining(a) - remaining(b) ||
          a.index - b.index
        );
    }
  });
  return { rows, counts, order };
}
