import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzip, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { requireActor, HttpError } from './auth.js';
import { makeEtag, sendCachedJson } from './http-cache.js';
import { prepareBook, questSnapshot, readProgress, teamFile } from './questbook.js';

const inflate = promisify(gunzip),
  compress = promisify(gzip);
const fileStamp = st => [st.ino, st.size, st.mtimeMs, st.ctimeMs].join('-');
async function loadSave(path, stamp, team) {
  const text = await readFile(path, 'utf8');
  if (fileStamp(await stat(path)) !== stamp) throw Error('Quest save changed while reading');
  return readProgress(text, team);
}

// Revalidate on request, coalesce concurrent readers, never expose a half-written save.
// A failed refresh keeps only a previously verified snapshot of the same team.
export function questSource(config) {
  const dir = join(config.dataDir, 'questbook');
  const path = join(dir, 'pack.json.gz');
  const world = config.worldSources?.live;
  let cached, previous, pending;
  async function load() {
    if (!world) throw new HttpError(503, 'Die Minecraft-Welt ist nicht verbunden.');
    let team;
    try {
      team = teamFile(config.questTeam ? [] : await readdir(join(world, 'ftbteams', 'party')), config.questTeam);
    } catch {
      throw new HttpError(503, 'Das FTB-Team konnte nicht eindeutig zugeordnet werden.');
    }
    try {
      const file = join(world, 'ftbquests', team + '.snbt');
      const [packStat, saveStat] = await Promise.all([stat(path), stat(file)]);
      const packKey = fileStamp(packStat),
        saveKey = fileStamp(saveStat);
      const key = [team, packKey, saveKey].join(':');
      if (previous?.key === key) return previous;
      if (cached?.key !== packKey) {
        const book = prepareBook(JSON.parse(await inflate(await readFile(path))));
        cached = { key: packKey, book };
      }
      const save = await loadSave(file, saveKey, team);
      const snapshot = questSnapshot(cached.book, save, Math.trunc(saveStat.mtimeMs));
      const json = JSON.stringify(snapshot.summary);
      const entry = { json, gzip: await compress(json), etag: makeEtag(json) };
      previous = { key, team, snapshot, entry, stale: false };
      return previous;
    } catch {
      if (previous?.team === team) return { ...previous, stale: true };
      throw new HttpError(503, 'Questbuch oder Teamspielstand ist gerade nicht lesbar. Bitte erneut versuchen.');
    }
  }
  return {
    dir,
    current() {
      if (!pending)
        pending = load().finally(() => {
          pending = null;
        });
      return pending;
    },
  };
}

export function registerQuests(app, campus) {
  const { db, config } = campus;
  const source = questSource(config);
  db.exec(
    'CREATE TABLE IF NOT EXISTS quest_focus (team TEXT NOT NULL, quest TEXT NOT NULL, user_id INTEGER REFERENCES users(id), picked_at INTEGER NOT NULL, PRIMARY KEY(team,quest))'
  );
  const picks = db.prepare(
    'SELECT f.quest AS id, u.username AS owner, f.picked_at AS at FROM quest_focus f JOIN users u ON u.id=f.user_id WHERE f.team=? AND u.disabled_at IS NULL ORDER BY f.picked_at DESC'
  );
  function plan(data, actor) {
    return {
      user: actor.user.username,
      admin: actor.user.role === 'admin',
      picks: picks.all(data.team).filter(p => {
        const row = data.snapshot.entries.get(p.id);
        return row && row.state !== 'done';
      }),
    };
  }
  app.get('/api/quests', async (req, reply) => {
    requireActor(req, 'session');
    const data = await source.current();
    reply.header('X-Quest-Stale', data.stale ? '1' : '0');
    return sendCachedJson(req, reply, data.entry);
  });
  app.get('/api/quests/plan', async (req, reply) => {
    const actor = requireActor(req, 'session');
    return sendCachedJson(req, reply, plan(await source.current(), actor), { cacheControl: 'private, no-store' });
  });
  app.put('/api/quests/plan/:id', async (req, reply) => {
    const actor = requireActor(req, 'session');
    const data = await source.current();
    const id = req.params.id,
      row = data.snapshot.entries.get(id);
    if (!row || row.hidden) throw new HttpError(404, 'Quest nicht gefunden.');
    if (data.stale) throw new HttpError(503, 'Der Spielstand wird gerade aktualisiert.');
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Teamziel angeben.');
    if (req.body.active) {
      if (row.state === 'done') throw new HttpError(409, 'Diese Quest ist schon erledigt.');
      db.prepare(
        'INSERT INTO quest_focus VALUES(?,?,?,?) ON CONFLICT(team,quest) DO UPDATE SET user_id=excluded.user_id,picked_at=excluded.picked_at WHERE quest_focus.user_id IN (SELECT id FROM users WHERE disabled_at IS NOT NULL)'
      ).run(data.team, id, actor.user.id, Date.now());
      const target = picks.all(data.team).find(p => p.id === id);
      if (target?.owner !== actor.user.username) throw new HttpError(409, 'Dieses Ziel wurde bereits übernommen.');
    } else {
      const result = db
        .prepare('DELETE FROM quest_focus WHERE team=? AND quest=? AND (user_id=? OR ?=1) AND picked_at=?')
        .run(data.team, id, actor.user.id, Number(actor.user.role === 'admin'), Number(req.body.at) || 0);
      if (!result.changes) throw new HttpError(409, 'Das Ziel hat sich geändert oder gehört einem anderen Spieler.');
    }
    return reply.header('Cache-Control', 'private, no-store').send(plan(data, actor));
  });
  app.get('/api/quests/icons/:revision/:page.webp', async (req, reply) => {
    requireActor(req, 'session');
    const { snapshot } = await source.current();
    const atlas = snapshot.summary.atlas;
    const page = Number(req.params.page);
    if (req.params.revision !== atlas.revision || !Number.isInteger(page) || page < 0 || page >= atlas.pages) {
      throw new HttpError(404, 'Iconbogen nicht gefunden.');
    }
    const bytes = await readFile(join(source.dir, 'icons-' + atlas.revision + '-' + page + '.webp')).catch(() => {
      throw new HttpError(404, 'Iconbogen fehlt.');
    });
    return reply
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('Vary', 'Cookie, Authorization')
      .type('image/webp')
      .send(bytes);
  });
  app.get('/api/quests/:id', async (req, reply) => {
    requireActor(req, 'session');
    const { snapshot, stale } = await source.current();
    const detail = snapshot.detail(req.params.id);
    if (!detail) throw new HttpError(404, 'Quest nicht gefunden.');
    return sendCachedJson(req, reply, { ...detail, stale });
  });
}
