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
    selected: params.get('quest') || '',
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
  for (const [i, q] of data.quests.entries()) {
    const c = data.chapters[q.chapter];
    q.index = i;
    q.name = normalize(q.title);
    q.match = normalize([q.title, c.title, c.key, c.group, q.search, q.id].join(' '));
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

export function filterQuests(book, state, picks) {
  const { chapters } = book;
  const query = normalize(state.query),
    words = query.split(' ').filter(Boolean);
  const hidden = state.kind === 'hidden';
  const base = (hidden ? book.quests : book.visible).filter(q => {
    if ((hidden && !q.hidden) || (state.chapter && chapters[q.chapter].key !== state.chapter)) return false;
    if (state.plan && !picks.has(q.id)) return false;
    if (
      (state.kind === 'optional' && !q.optional) ||
      (state.kind === 'main' && q.optional) ||
      (state.kind === 'active' && !q.active) ||
      (state.kind === 'missing' && q.state !== 'missing')
    )
      return false;
    return words.every(w => q.match.includes(w));
  });
  const counts = { all: base.length, open: 0, waiting: 0, ready: 0, done: 0, missing: 0 };
  for (const q of base) {
    counts[q.state]++;
    if (q.state !== 'done') counts.open++;
  }
  const rows = base.filter(
    q => state.status === 'all' || (state.status === 'open' ? q.state !== 'done' : q.state === state.status)
  );
  const openCount = q => chapters[q.chapter].total - chapters[q.chapter].done;
  const rank = q => (q.name === query ? 0 : q.name.startsWith(query) ? 1 : q.name.includes(query) ? 2 : 3);
  const remaining = q => q.total - q.finished;
  const active = q => Number(Boolean(q.active));
  const ready = q => ({ ready: 0, waiting: 1, missing: 2, done: 3 })[q.state];
  const gain = q => q.unlocks || 0;
  const order = state.order === 'near' && state.status === 'done' ? 'recent' : state.order;
  rows.sort((a, b) => {
    if (query && rank(a) !== rank(b)) return rank(a) - rank(b);
    if (state.plan && order === 'near') return picks.get(b.id).at - picks.get(a.id).at || a.index - b.index;
    const preferred = ready(a) - ready(b);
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
