import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { parseSnbt } from './snbt.mjs';
import { resources, makeAtlas } from './resources.mjs';

const [directory, instance, minecraft, output, version, assetIndex] = process.argv.slice(2);
if (!version)
  throw Error(
    'Usage: node build.mjs <server config/ftbquests/quests> <client minecraft> <minecraft-client.jar> <output> <pack version> [Minecraft asset index JSON]'
  );
const read = f => parseSnbt(readFileSync(join(directory, f), 'utf8'), f);
const groups = ['', ...read('chapter_groups.snbt').chapter_groups.map(g => g.id)];
const lang = read('lang/en_us.snbt');
const config = read('data.snbt');
const source = readdirSync(join(directory, 'chapters'))
  .filter(f => f.endsWith('.snbt'))
  .sort()
  .map(f => read('chapters/' + f))
  .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || a.order_index - b.order_index);
const all = source.flatMap(c => c.quests);
const ids = new Set(all.flatMap(q => [q.id, ...q.tasks.map(t => t.id)]));
if (ids.size !== all.reduce((n, q) => n + 1 + q.tasks.length, 0)) throw Error('Duplicate quest or task ID');
for (const q of all)
  for (const id of q.dependencies || []) if (!ids.has(id)) throw Error('Unresolved dependency ' + id);

const plain = value =>
  String(value ?? '')
    .replace(/\\&/g, '\uE000')
    .replace(/(?:§|&)(?:#[\da-f]{6}|[0-9a-fklmnorz])/gi, '')
    .replaceAll('\uE000', '&')
    .replace(/\\n/g, '\n')
    .replace(/\{(?:image:[^}]*|@pagebreak)\}/g, '')
    .trim();
const name = (kind, id, key = 'title') => plain(lang[kind + '.' + id + '.' + key]);
const fallback = id =>
  (id || '')
    .split(':')
    .pop()
    .split('/')
    .pop()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, x => x.toUpperCase());
const filter = t => t.item?.components?.['ftbfiltersystem:filter'];
const options = t => [
  ...new Set(
    [...(filter(t) || '').matchAll(/\b(item_tag|item|block|mod)\(([\w.:\-\/]+)\)/g)].map(
      ([, kind, id]) => (kind === 'item_tag' ? '#' : kind === 'mod' ? '@' : '') + id
    )
  ),
];
const target = t =>
  t.item?.components?.['ftbquests:missing_item'] ??
  (filter(t) ? options(t)[0] : t.item?.id) ??
  t.entity ??
  t.advancement ??
  t.structure ??
  t.biome ??
  t.dimension ??
  t.to_observe;
const defaults = {
  checkmark: 'minecraft:paper',
  biome: 'minecraft:map',
  kill: 'minecraft:iron_sword',
  dimension: 'minecraft:ender_pearl',
  advancement: 'minecraft:experience_bottle',
  structure: 'minecraft:compass',
  location: 'minecraft:compass',
  observation: 'minecraft:spyglass',
  xp: 'minecraft:experience_bottle',
  forge_energy: 'minecraft:redstone',
};
const wanted = [
  ...source.map(c => c.icon.id),
  'minecraft:book',
  'minecraft:honeycomb',
  'allthetweaks:atm_star',
  ...Object.values(defaults),
  ...all.flatMap(q => [q.icon?.id, ...q.tasks.flatMap(t => [t.icon?.id, target(t)])]),
].filter(Boolean);
const res = resources(instance, minecraft, wanted, assetIndex);
console.log('Resolved mod files, packing inventory icons…');
const chapterIcons = [];
for (const c of source) {
  const options = [c.icon.id, ...c.quests.map(q => q.icon?.id), 'minecraft:book'];
  for (const id of options) {
    if (id && (await res.icon(id))) {
      chapterIcons.push(id);
      break;
    }
  }
}
const { icons, sheets, rows, columns } = await makeAtlas(res, [...chapterIcons, ...wanted]);
const icon = (...keys) => keys.map(k => icons.get(k)).find(i => i != null);
function label(id) {
  if (!id) return '';
  if (id.startsWith('@')) return 'Mod ' + id.slice(1);
  if (id.startsWith('#')) return id;
  return plain(res.lookup(id)) || fallback(id);
}
function customName(raw) {
  if (!raw) return '';
  const text = component =>
    typeof component === 'string'
      ? component
      : Array.isArray(component)
        ? component.map(text).join('')
        : (component?.text || '') + (component?.extra || []).map(text).join('');
  try {
    return plain(text(JSON.parse(raw)));
  } catch {
    return plain(raw);
  }
}
function task(t) {
  const subject = target(t);
  const title = name('task', t.id) || customName(t.item?.components?.['minecraft:custom_name']);
  const matches = options(t);
  const components = t.item?.components ?? {};
  const variant =
    components['productivebees:bee_type'] ||
    components['minecraft:entity_data']?.type ||
    components['hostilenetworks:data_model'] ||
    components['gateways:gateway'] ||
    components['irons_spellbooks:spell_container']?.data?.[0]?.id;
  const variantName = typeof variant === 'string' ? fallback(variant) : '';
  const itemName = label(subject);
  const german = subject && !filter(t) && !variantName ? plain(res.lookup(subject, 'de')) : '';
  const fullName =
    variantName && !itemName.toLowerCase().includes(variantName.toLowerCase())
      ? variantName + ' ' + itemName
      : itemName;
  const obj = {
    id: t.id,
    type: t.type,
    title:
      title ||
      fullName ||
      { checkmark: 'Im Questbuch bestätigen', xp: t.points ? 'XP' : 'XP-Level', forge_energy: 'FE' }[t.type],
    alternative:
      (!title && matches.length > 1 && filter(t).startsWith('or(') && !filter(t).includes('and(')) || undefined,
    customInstruction: /^(visit|kill|locate|go to|find|defeat|enter|obtain|look at)\b/i.test(title) || undefined,
    target: subject,
    localName: german && german !== (title || itemName) ? german : undefined,
    amount: t.count ?? t.value ?? 1,
    icon: icon(t.icon?.id, subject, defaults[t.type]),
    optional: t.optional_task || undefined,
    consume: t.consume_items ?? (config.default_consume_items || undefined),
    missing: !!components['ftbquests:missing_item'] || undefined,
  };
  if (t.type === 'location') obj.location = { position: t.position, size: t.size, any: t.ignore_dimension };
  if (filter(t) && !matches.length) obj.filter = filter(t);
  if (t.criterion) obj.criterion = t.criterion;
  if (t.timer) obj.timer = t.timer;
  if (matches.length) {
    obj.matches = matches;
    if (filter(t).includes('and(') || filter(t).includes('component(')) obj.filter = filter(t);
  }
  if (t.match_components && Object.keys(components).length) obj.components = components;
  if (!obj.title || !Number.isSafeInteger(obj.amount) || obj.amount < 1) throw Error('Check task ' + t.id);
  return obj;
}
function quest(q, chapter) {
  const tasks = q.tasks.map(task);
  const title = name('quest', q.id) || tasks[0].title;
  const search = new Set();
  const alias = tasks.length === 1 && tasks[0].title === title ? tasks[0].localName : undefined;
  for (const t of tasks) {
    search.add(t.title);
    if (t.filter) for (const [component] of t.filter.matchAll(/[a-z_]\w*:[a-z_][\w./-]+/gi)) search.add(component);
    for (const value of Object.values(t.components || {})) if (typeof value === 'string') search.add(value);
    for (const id of t.matches || (t.target ? [t.target] : [])) {
      search.add(id);
      search.add(label(id));
      search.add(plain(res.lookup(id, 'de')));
    }
  }
  search.delete(title);
  search.delete(alias);
  search.delete('');
  return {
    id: q.id,
    title,
    alias,
    icon: icon(q.icon?.id) ?? tasks.find(t => t.icon != null)?.icon,
    subtitle: name('quest', q.id, 'quest_subtitle') || undefined,
    description:
      (lang['quest.' + q.id + '.quest_desc'] || [])
        .map(plain)
        .filter(Boolean)
        .join('\n\n')
        .replace(/\n{3,}/g, '\n\n') || undefined,
    dependencies: q.dependencies || [],
    requirement: q.dependency_requirement || undefined,
    minimum: q.min_required_dependencies,
    optional: q.optional || undefined,
    hidden: q.invisible || undefined,
    notice:
      (q.invisible && (q.tags?.includes('arr') || tasks.every(t => t.title === 'AllRightsReserved'))) || undefined,
    flexible: (q.progression_mode || chapter.progression_mode || config.progression_mode) === 'flexible',
    sequential: q.require_sequential_tasks || undefined,
    tasks,
    search: [...search].join(' '),
  };
}
const chapters = source.map(c => ({
  id: c.id,
  key: c.filename,
  title: name('chapter', c.id) || fallback(c.filename),
  group: name('chapter_group', c.group) || 'Grundlagen',
  icon: icon(c.icon.id, ...c.quests.map(q => q.icon?.id), 'minecraft:book'),
  quests: c.quests.map(q => quest(q, c)),
}));
const revision = createHash('sha256').update(Buffer.concat(sheets)).digest('hex').slice(0, 16);
const pack = { format: 1, version, atlas: { revision, rows, columns, pages: sheets.length }, chapters };
const archive = gzipSync(JSON.stringify(pack), { level: 9 });
mkdirSync(output, { recursive: true });
sheets.forEach((image, i) => writeFileSync(join(output, 'icons-' + revision + '-' + i + '.webp'), image));
writeFileSync(join(output, 'pack.json.gz'), archive);
console.log({
  chapters: chapters.length,
  quests: all.length,
  tasks: ids.size - all.length,
  icons: icons.size,
  revision,
  atlasBytes: sheets.reduce((sum, page) => sum + page.length, 0),
  packBytes: archive.length,
  untitled: chapters.flatMap(c => c.quests).filter(q => !q.title).length,
  chapterFallbacks: source.filter(c => !icons.has(c.icon.id)).map(c => c.filename),
  missingChapterIcons: chapters.filter(c => c.icon == null).map(c => c.key),
});
