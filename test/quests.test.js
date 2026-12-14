import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readGerman } from '../tools/questbook/locale.mjs';
import { buildServer } from '../src/server.js';
import { createSession, createApiToken } from '../src/auth.js';
import { teamFile, readProgress, prepareBook, questSnapshot } from '../src/questbook.js';
import { questSource } from '../src/api-quests.js';
import { indexBook, filterQuests, focusFilters, getFilters, bookUrl } from '../public/assets/quest-list.js';
import { inspector, chapterList, questRow } from '../public/assets/quest-view.js';

const team = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const id = n => n.toString(16).padStart(16, '0').toUpperCase();
const task = (n, extra = {}) => ({ id: id(n + 100), title: 'Teil ' + n, type: 'item', amount: 3, ...extra });
const quest = (n, deps = [], extra = {}) => ({
  id: id(n),
  title: 'Aufgabe ' + n,
  tasks: [task(n)],
  dependencies: deps.map(id),
  ...extra,
});
const atlas = { revision: '1234567890abcdef', columns: 8, rows: 8, pages: 1 };
function pack() {
  return {
    format: 1,
    version: 'test',
    atlas,
    chapters: [
      {
        key: 'first',
        title: 'Erster Ast',
        group: 'Tech',
        icon: 0,
        quests: [
          quest(1),
          quest(2, [1], { title: 'Blütenstaub', search: 'minecraft:yellow_dye', optional: true }),
          quest(3, [2], { flexible: true }),
          quest(4, [2, 3], { requirement: 'one_completed' }),
          quest(5, [1, 2], { requirement: 'all_started' }),
          quest(6, [1, 2, 3], { minimum: 2, requirement: 'one_completed' }),
          quest(7, [102]),
          quest(8, [3]),
          quest(9, [8]),
          quest(10, [], { tasks: [task(10, { missing: true })] }),
          quest(11, [], { tasks: [task(11, { optional: true }), task(12, { optional: true })] }),
          quest(13, [], { notice: true, hidden: true }),
          quest(14, [], { hidden: true }),
          quest(15, [16]),
          quest(16, [15]),
        ],
      },
      {
        key: 'second',
        title: 'Zweiter Ast',
        group: 'Magic',
        icon: 1,
        quests: [
          quest(17),
          quest(18, [17, 1], { title: '<img onerror=alert()>', tasks: [task(18, { title: 'A & B' })] }),
        ],
      },
    ],
  };
}
function progress({ finished = [1, 101, 103, 112, 17, 117], user = team } = {}) {
  const block = finished.map(n => id(n).toLowerCase() + ': 120L').join('\n');
  return `{
    uuid: "${user.replaceAll('-', '')}"
    player_data: { secret: "not-for-the-client" }
    completed: {
      ${block}
    }
    started: { ${id(1)}: 80L, ${id(2)}: 90L }
    task_progress: { ${id(102)}: 2L }
}`;
}
const sample = () => questSnapshot(prepareBook(pack()), readProgress(progress(), team), 1234);

test('team selection requires an unambiguous save, ignores unrelated files and validates SNBT identity', () => {
  assert.equal(teamFile(['.DS_Store', 'notes.snbt', team + '.snbt']), team);
  assert.throws(() => teamFile([team + '.snbt', other + '.snbt']));
  assert.throws(() => teamFile([], '../invalid'));
  assert.equal(teamFile([team + '.snbt'], other), other);
  assert.throws(() => readProgress(progress(), other));
  assert.throws(() => readProgress(progress().slice(0, -1), team));
  assert.throws(() => readProgress(progress().replace('task_progress', 'no_field'), team));
  assert.throws(() => readProgress(progress().replace('120L', 'incomplete'), team));
  const dupe = pack();
  dupe.chapters[0].quests.push(quest(1));
  assert.throws(() => prepareBook(dupe));
  const invalid = pack();
  invalid.chapters[0].quests.push(quest(20, [22]));
  assert.throws(() => prepareBook(invalid));
});

test('visible total includes optional quests, excludes hidden quests and removes pack notices entirely', () => {
  const { summary, entries, detail } = sample();
  assert.equal(summary.notices, 1);
  assert.equal(entries.has(id(13)), false);
  assert.equal(detail(id(13)), null);
  assert.equal(entries.get(id(14)).hidden, true);
  assert.equal(summary.chapters[0].total, 13);
  assert.equal(summary.chapters[0].done, 1);
  assert.equal(entries.get(id(2)).optional, true);
  assert.equal(entries.get(id(10)).state, 'missing');
  assert.equal(entries.get(id(1)).completedAt, 120);
  assert.equal(entries.get(id(11)).total, 1);
  assert.equal(entries.get(id(11)).finished, 1);
  assert.equal(entries.get(id(11)).state, 'ready');
});

test('FTB completion, flexible tasks, any, started, minimum and task-specific dependencies stay distinct', () => {
  const { entries, detail } = sample();
  const row = n => entries.get(id(n));
  assert.equal(row(2).active, true);
  assert.equal(detail(id(2)).tasks[0].progress, 2);
  assert.equal(detail(id(2)).tasks[0].done, false);
  assert.equal(row(3).state, 'waiting');
  assert.equal(row(3).finished, 1);
  assert.equal(detail(id(3)).flexible, true);
  assert.equal(detail(id(4)).target, 1);
  assert.equal(row(4).needed, 1);
  assert.equal(row(5).state, 'ready');
  assert.equal(detail(id(5)).started, true);
  assert.equal(detail(id(6)).target, 2);
  assert.equal(row(6).needed, 1);
  assert.deepEqual(detail(id(7)).dependencies, [{ id: id(2), task: 'Teil 2', met: false }]);
  assert.equal(row(2).unlocks, 4);
  const updated = questSnapshot(prepareBook(pack()), readProgress(progress({ finished: [1, 102] }), team), 1);
  assert.equal(updated.entries.get(id(7)).state, 'ready');
  assert.equal(updated.entries.get(id(2)).state, 'ready');
  assert.equal(updated.entries.get(id(4)).state, 'waiting');
});

test('a suggested path leads to an accessible prerequisite, stops on immediate parents and terminates on cycles', () => {
  const { detail } = sample();
  assert.deepEqual(detail(id(9)).startPath, [id(2), id(3), id(8)]);
  assert.deepEqual(detail(id(3)).startPath, []);
  assert.deepEqual(detail(id(15)).startPath, []);
  assert.deepEqual(detail(id(4)).startPath, []);
});

test('the offline importer verifies the language file referenced by the Minecraft launcher', t => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-language-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const names = { 'item.test.blue': 'Blaue Farbe' };
  const bytes = JSON.stringify(names);
  const hash = createHash('sha1').update(bytes).digest('hex');
  const index = join(dir, 'indexes', 'test.json'),
    file = join(dir, 'objects', hash.slice(0, 2), hash);
  mkdirSync(join(dir, 'indexes'));
  mkdirSync(join(dir, 'objects', hash.slice(0, 2)), { recursive: true });
  writeFileSync(index, JSON.stringify({ objects: { 'minecraft/lang/de_de.json': { hash } } }));
  writeFileSync(file, bytes);
  assert.deepEqual(readGerman(index), names);
  assert.deepEqual(readGerman(), {});
  writeFileSync(file, '{}');
  assert.throws(() => readGerman(index), /checksum/);
});

test('German matches rank an exact localized name ahead of partial names while keeping the original quest title', () => {
  const seed = pack(),
    chapter = seed.chapters[0];
  chapter.title = 'Productive Bees';
  Object.assign(chapter.quests[0], { title: 'Sky Gem', alias: 'Himmelsstein' });
  Object.assign(chapter.quests[1], { title: 'Gem Pick', alias: 'Himmelssteinspitzhacke' });
  const book = indexBook(questSnapshot(prepareBook(seed), readProgress(progress(), team), 1234).summary);
  const rows = q => filterQuests(book, getFilters('?status=all&q=' + encodeURIComponent(q)), new Map()).rows;
  assert.deepEqual(
    rows('Himmelsstein').map(q => q.title),
    ['Sky Gem', 'Gem Pick']
  );
  assert.equal(rows('Bienen').length, chapter.quests.filter(q => !q.hidden).length);
  assert.equal(rows('Technik').length, rows('Bienen').length);
  assert.match(chapterList(book, getFilters(''), 'Biene', new Map()), /Productive Bees/);
});

test('links across chapters and status changes reveal the actual quest and retain compatible filters', () => {
  const book = indexBook(sample().summary);
  const link = s => focusFilters(book, getFilters(s));
  const target = link('?chapter=second&status=done&order=recent&kind=missing&q=old&quest=' + id(2));
  assert.deepEqual(
    [target.chapter, target.status, target.order, target.kind, target.query],
    ['first', 'open', 'near', 'any', '']
  );
  const visible = s => filterQuests(book, s, new Map()).rows.map(q => q.id);
  assert.ok(visible(target).includes(id(2)));
  const matches = link('?q=bluten&status=ready&kind=optional&quest=' + id(2));
  assert.equal(matches.chapter, '');
  assert.equal(matches.query, 'bluten');
  assert.equal(matches.kind, 'optional');
  assert.deepEqual(visible(matches), [id(2)]);
  assert.deepEqual(visible(link('?chapter=first&quest=' + id(17))), [id(17)]);
  assert.deepEqual(visible(link('?quest=' + id(14).toLowerCase())), [id(14)]);
  assert.equal(link('?quest=' + id(999)).selected, '');
});

test('a replaced disc remains findable by its original quest title and the German item type', () => {
  const data = sample().summary;
  Object.assign(data.quests[1], {
    title: 'Hive-Speed Beepop',
    search: 'Music Disc the_bumblezone:music_disc_hive_speed_beepop',
  });
  const book = indexBook(data);
  for (const name of ['Flight of the Bumblebee', 'Schallplatte', 'Hive-Speed Beepop']) {
    const state = getFilters('?q=' + encodeURIComponent(name));
    assert.deepEqual(
      filterQuests(book, state, new Map()).rows.map(q => q.id),
      [id(2)]
    );
  }
});

test('search, sort, optional and hidden filters, independent team plan, URL round trip and HTML escaping', () => {
  const book = indexBook(sample().summary);
  const picks = new Map([
    [id(3), { at: 50 }],
    [id(2), { at: 30 }],
  ]);
  const rows = s => filterQuests(book, getFilters(s), picks).rows.map(r => r.id);
  assert.deepEqual(rows('?q=blutenstaub'), [id(2)]);
  assert.deepEqual(rows('?q=minecraft%3Ayellow_dye'), [id(2)]);
  assert.equal(rows('?order=impact')[0], id(2));
  assert.equal(rows('')[0], id(18));
  assert.deepEqual(rows('?kind=optional'), [id(2)]);
  assert.deepEqual(rows('?kind=missing'), [id(10)]);
  assert.deepEqual(rows('?kind=hidden'), [id(14)]);
  assert.deepEqual(rows('?plan=1'), [id(3), id(2)]);
  assert.equal(rows('?status=all').length, 15);
  assert.deepEqual(rows('?chapter=second&status=done'), [id(17)]);
  const filters = getFilters('?plan=1&chapter=first&q=A%26B&quest=' + id(2) + '&status=ready&kind=active&order=book');
  assert.deepEqual(getFilters(new URL(bookUrl(filters), 'http://test').search), filters);
  assert.equal(getFilters('?order=unknown').order, 'near');
  const q = book.byId.get(id(18));
  const owner = { owner: '"><script>' };
  book.chapters[1].title = '<svg onload>';
  const html =
    questRow(book, q, '', owner) +
    chapterList(book, filters, '', new Map([[1, 1]])) +
    inspector(book, q, sample().detail(q.id), owner, { user: 'test' });
  assert.doesNotMatch(html, /<img|<script>|<svg onload>/);
  assert.match(html, /&lt;img/);
  assert.match(html, /A &amp; B/);
});

function files(t) {
  const dir = mkdtempSync(join(tmpdir(), 'campus-quests-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const world = join(dir, 'world'),
    dataDir = join(dir, 'data');
  const defs = join(dataDir, 'questbook'),
    parties = join(world, 'ftbteams', 'party');
  const save = join(world, 'ftbquests', team + '.snbt');
  for (const d of [parties, join(world, 'ftbquests'), defs]) mkdirSync(d, { recursive: true });
  writeFileSync(join(parties, team + '.snbt'), '{}');
  writeFileSync(save, progress());
  writeFileSync(join(defs, 'pack.json.gz'), gzipSync(JSON.stringify(pack())));
  writeFileSync(join(defs, 'icons-' + atlas.revision + '-0.webp'), 'fixture');
  return { save, defs, parties, config: { dataDir, worldSources: { live: world } } };
}
test('concurrent reads share a snapshot, retry partial writes and never serve the old team to a new one', async t => {
  const { save, defs, parties, config } = files(t);
  const source = questSource(config);
  const [a, b] = await Promise.all([source.current(), source.current()]);
  assert.equal(a, b);
  assert.equal(a.stale, false);
  writeFileSync(save, '{');
  assert.equal((await source.current()).stale, true);
  await assert.rejects(questSource(config).current(), { statusCode: 503 });
  writeFileSync(save, progress({ finished: [1, 2, 102] }));
  const next = await source.current();
  assert.notEqual(a.entry.etag, next.entry.etag);
  assert.equal(next.stale, false);
  assert.equal(next.snapshot.entries.get(id(2)).state, 'done');
  writeFileSync(join(defs, 'pack.json.gz'), gzipSync(JSON.stringify({ ...pack(), version: 'updated' })));
  assert.equal((await source.current()).snapshot.summary.version, 'updated');
  writeFileSync(join(parties, other + '.snbt'), '{}');
  await assert.rejects(source.current(), { statusCode: 503 });
  unlinkSync(join(parties, team + '.snbt'));
  await assert.rejects(source.current(), { statusCode: 503 });
  await assert.rejects(questSource({ dataDir: config.dataDir }).current(), { statusCode: 503 });
});

async function fixture(t) {
  const { config, save } = files(t);
  const app = await buildServer({
    ...config,
    host: '127.0.0.1',
    port: 0,
    contextOrigin: [0, 0, 0],
    contextSize: [16, 16, 16],
    publicUrl: 'http://test',
    cookieSecure: false,
    maxUploadBytes: 1024 * 1024,
    snapshotIntervalMin: 0,
    snapshotKeepRecent: 1,
  });
  const db = app.campus.db;
  t.after(async () => {
    await app.close();
    db.close();
  });
  const addUser = (name, role = 'member') => {
    const row = db
      .prepare('INSERT INTO users(username,password_hash,role,created_at) VALUES(?,?,?,?)')
      .run(name, 'test', role, new Date().toISOString());
    const userId = row.lastInsertRowid;
    const session = createSession(db, userId);
    return { userId, headers: { cookie: 'campus_session=' + session.token, 'x-campus-csrf': '1' } };
  };
  return { app, save, db, admin: addUser('Admin', 'admin'), a: addUser('Alpha'), b: addUser('Bravo') };
}

test('the browser opens on the team quest book and private assets and progress require a session', async t => {
  const { app, db, a } = await fixture(t);
  const { headers } = a;
  const get = (url, h = headers) => app.inject({ method: 'GET', url, headers: h });
  assert.equal((await get('/')).headers.location, '/quests');
  const direct = '/quests?quest=' + id(2);
  assert.equal((await get(direct, {})).headers.location, '/login?next=' + encodeURIComponent(direct));
  const html = await get('/quests?plan=1');
  assert.equal(html.statusCode, 200);
  assert.match(html.body, /questWorkspace/);
  assert.match(html.body, /data-section="plan"[^>]*aria-current="page"/);
  assert.doesNotMatch(html.body, /fonts\.googleapis\.com|three\.module\.js/);
  const token = createApiToken(db, a.userId, 'station', 'station').token;
  const icon = '/api/quests/icons/' + atlas.revision + '/0.webp';
  for (const path of ['/api/quests', '/api/quests/plan', '/api/quests/' + id(2), icon]) {
    assert.equal((await get(path, {})).statusCode, 401, path);
    assert.equal((await get(path, { authorization: 'Bearer ' + token })).statusCode, 403, path);
  }
  const first = await get('/api/quests', { ...headers, 'accept-encoding': 'gzip' });
  assert.equal(first.statusCode, 200);
  assert.equal(first.headers['content-encoding'], 'gzip');
  assert.match(first.headers['cache-control'], /private/);
  assert.equal(first.headers['x-quest-stale'], '0');
  const index = gunzipSync(first.rawPayload).toString();
  assert.doesNotMatch(index, /secret|not-for-the-client|00000000-0000-|player_data|tasks":/);
  assert.equal(JSON.parse(index).chapters.length, 2);
  const cached = await get('/api/quests', { ...headers, 'if-none-match': first.headers.etag });
  assert.equal(cached.statusCode, 304);
  assert.equal(cached.body, '');
  assert.equal((await get('/api/quests/' + id(2))).json().tasks[0].progress, 2);
  assert.equal((await get('/api/quests/' + id(13))).statusCode, 404);
  assert.equal((await get(icon)).headers['content-type'], 'image/webp');
  assert.match((await get(icon)).headers['cache-control'], /private/);
  for (const bad of [icon.replace('/0.', '/-1.'), icon.replace('/0.', '/1.'), icon.replace(atlas.revision, 'wrong')])
    assert.equal((await get(bad)).statusCode, 404);
});

test('team goals are owned, idempotent and do not write to the game, including concurrent edits and broken saves', async t => {
  const { app, db, admin, a, b, save } = await fixture(t);
  const original = readFileSync(save);
  const put = (user, n = 2, active = true, at) =>
    app.inject({ method: 'PUT', url: '/api/quests/plan/' + id(n), headers: user.headers, payload: { active, at } });
  const get = () => app.inject({ method: 'GET', url: '/api/quests/plan', headers: a.headers });
  assert.equal((await put({ headers: { cookie: a.headers.cookie } })).statusCode, 403);
  assert.equal((await put(a, 1)).statusCode, 409);
  assert.equal((await put(a, 14)).statusCode, 404);
  assert.equal((await put(a, 2, 'yes')).statusCode, 400);
  const pair = await Promise.all([put(a), put(b)]);
  assert.deepEqual(pair.map(r => r.statusCode).sort(), [200, 409]);
  const [picked] = (await get()).json().picks;
  const [owner, stranger] = picked.owner === 'Alpha' ? [a, b] : [b, a];
  assert.deepEqual((await put(owner)).json().picks, [picked]);
  assert.equal((await put(stranger, 2, false, picked.at)).statusCode, 409);
  assert.equal((await put(owner, 2, false, picked.at - 1)).statusCode, 409);
  assert.deepEqual((await put(admin, 2, false, picked.at)).json().picks, []);
  assert.equal((await put(a, 3)).statusCode, 200);
  db.prepare('UPDATE users SET disabled_at=? WHERE id=?').run(new Date().toISOString(), a.userId);
  assert.equal((await put(b, 3)).json().picks[0].owner, 'Bravo');
  assert.deepEqual(readFileSync(save), original);
  writeFileSync(save, '{');
  assert.equal((await put(b, 4)).statusCode, 503);
  assert.equal((await app.inject({ url: '/api/quests', headers: b.headers })).headers['x-quest-stale'], '1');
  writeFileSync(save, progress({ finished: [1, 2, 3, 101, 102, 103] }));
  assert.deepEqual((await app.inject({ url: '/api/quests/plan', headers: b.headers })).json().picks, []);
});
