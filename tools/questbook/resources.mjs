// Read the player's local installation once, on the build machine. Keep only the
// resolved names and a tiny atlas in the private import, never any mod archives.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import sharp from 'sharp';
import { renderElements } from './model-icon.mjs';
import { readGerman } from './locale.mjs';

const ref = value => (value.includes(':') ? value : 'minecraft:' + value);
const json = bytes =>
  JSON.parse(
    Buffer.from(bytes)
      .toString('utf8')
      .replace(/^\uFEFF/, '')
  );
export function resources(instance, minecraft, wanted, index) {
  const language = {},
    de = readGerman(index),
    models = new Map(),
    textures = new Map();
  const namespaces = new Set([...wanted].map(id => ref(id).split(':')[0]));
  const usable = path => {
    const [, ns, dir] = path.split('/');
    return (
      path.startsWith('assets/') &&
      ((dir === 'lang' && /\/(en_us|de_de)\.json$/.test(path)) ||
        (namespaces.has(ns) &&
          ((dir === 'models' && /\/(item|block)\/.*\.json$/.test(path)) ||
            (dir === 'textures' && /\/(item|block|items|blocks|tool|material)\/.*\.png$/.test(path)))))
    );
  };
  function add(path, bytes) {
    const [, ns, dir, ...rest] = path.split('/');
    const name = ns + ':' + rest.join('/').replace(/\.(json|png)$/, '');
    if (dir === 'textures') {
      textures.set(name, Buffer.from(bytes));
      return;
    }
    try {
      if (dir === 'lang') Object.assign(path.endsWith('/de_de.json') ? de : language, json(bytes));
      else models.set(name, json(bytes));
    } catch {
      /* Non-JSON custom model loaders fall back to the registry path. */
    }
  }
  for (const jar of [
    minecraft,
    ...readdirSync(join(instance, 'mods'))
      .sort()
      .filter(f => f.endsWith('.jar'))
      .map(f => join(instance, 'mods', f)),
  ]) {
    const entries = unzipSync(readFileSync(jar), { filter: x => x.originalSize <= 3e6 && usable(x.name) });
    for (const [path, bytes] of Object.entries(entries)) add(path, bytes);
  }
  const assets = join(instance, 'kubejs');
  if (existsSync(join(assets, 'assets'))) {
    for (const path of readdirSync(join(assets, 'assets'), { recursive: true })
      .map(s => 'assets/' + s)
      .sort()) {
      if (usable(path)) add(path, readFileSync(join(assets, path)));
    }
  }
  function lookup(id, locale = 'en') {
    const [ns, item] = ref(id.replace(/^#/, '')).split(':');
    const words = locale === 'de' ? de : language;
    const slug = item.replaceAll('/', '.');
    for (const key of [
      'item',
      'block',
      'entity',
      'biome',
      'dimension',
      'structure',
      'advancements',
      'advancement',
      'effect',
      'enchantment',
    ]) {
      const prefix = key + '.' + ns + '.' + slug;
      const title =
        words[prefix] ??
        words[prefix + '.title'] ??
        words[ns + '.' + key + '.' + slug] ??
        words[key + '.' + slug + '.title'];
      if (typeof title === 'string' && !/%(?:\d+\$)?[sd]/.test(title)) return title;
    }
  }
  function resolveModel(id, depth = 0) {
    if (depth > 10) return {};
    const value = models.get(ref(id));
    if (!value) return {};
    const parent = value.parent ? resolveModel(value.parent, depth + 1) : {};
    return { ...parent, ...value, textures: { ...parent.textures, ...value.textures } };
  }
  const cache = new Map();
  async function icon(id) {
    if (!id || !id.includes(':')) return null;
    if (cache.has(id)) return cache.get(id);
    const [ns, path] = id.split(':');
    const model = resolveModel(ns + ':item/' + path),
      tex = model.textures || {};
    const findTexture = v => {
      for (let i = 0; v?.startsWith('#') && i < 10; i++) v = tex[v.slice(1)];
      return typeof v === 'string' && textures.get(ref(v));
    };
    const generated =
      findTexture(tex.layer0) || textures.get(ns + ':item/' + path) || textures.get(ns + ':items/' + path);
    const block =
      !generated &&
      (findTexture(tex.all) ||
        findTexture(tex.front) ||
        findTexture(tex.side) ||
        textures.get(ns + ':block/' + path) ||
        textures.get(ns + ':block/' + path + '_front'));
    const bytes = generated || block || Object.values(tex).map(findTexture).find(Boolean);
    let tile = null;
    if (!tex.layer0 && (model.elements?.length > 1 || model.parent === 'builtin/entity')) {
      try {
        const layers = new Map();
        tile = await renderElements(model, tileSize, key => {
          const bytes = findTexture(key);
          if (!bytes) return null;
          if (!layers.has(bytes)) layers.set(bytes, pixels(bytes));
          return layers.get(bytes);
        });
      } catch {
        /* Custom model extensions can still have an inventory texture. */
      }
    }
    if (!tile && bytes) {
      try {
        const bitmap = await pixels(bytes);
        if (block) {
          const top = findTexture(tex.top) || findTexture(tex.up);
          const side = findTexture(tex.side);
          tile = cube(bitmap, top ? await pixels(top) : bitmap, side ? await pixels(side) : bitmap);
        } else {
          tile = bitmap;
          for (let n = 1; n < 5; n++) {
            const extra = findTexture(tex['layer' + n]);
            if (!extra) break;
            const layer = await pixels(extra);
            for (let i = 0; i < tile.length; i += 4) if (layer[i + 3] >= 128) layer.copy(tile, i, i, i + 4);
          }
        }
      } catch {
        /* Unknown custom textures use the chapter icon. */
      }
    }
    if (tile && tile.every((v, i) => i % 4 !== 3 || !v)) tile = null;
    cache.set(id, tile);
    return tile;
  }
  return { lookup, icon };
}

const tileSize = 32,
  columns = 10,
  rows = 8;
async function pixels(png) {
  const src = sharp(png, { limitInputPixels: 16_777_216 });
  const { width, height } = await src.metadata();
  const side = Math.min(width, height);
  return src
    .extract({ left: 0, top: 0, width: side, height: side })
    .resize(tileSize, tileSize, { kernel: 'nearest' })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer();
}

// Project plain block textures onto the three visible faces in inventory view.
function cube(front, top, side) {
  const n = tileSize,
    dst = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = ((x + 0.5) / n) * 2 - 1,
        dy = ((y + 0.5) / n) * 2;
      const roof = Math.abs(dx) / 2;
      if (dy < roof || dy > 2 - roof) continue;
      const above = dy < 1 - roof,
        left = dx < 0;
      const u = above ? dy + dx / 2 : left ? 1 + dx : dx;
      const v = above ? dy - dx / 2 : dy - 1 + roof;
      const source = above ? top : left ? front : side;
      const p = (Math.floor(v * n) * n + Math.floor(u * n)) * 4,
        o = (y * n + x) * 4;
      for (let i = 0; i < 3; i++) dst[o + i] = source[p + i] * (above ? 1 : left ? 0.87 : 0.65);
      dst[o + 3] = source[p + 3];
    }
  return dst;
}

export async function makeAtlas(resource, ids) {
  const icons = new Map(),
    tiles = [];
  for (const id of new Set(ids)) {
    const tile = await resource.icon(id);
    if (!tile) continue;
    icons.set(id, tiles.length);
    tiles.push(tile);
  }
  const width = columns * tileSize,
    height = rows * tileSize,
    sheets = [];
  // The chapter rail fits in one image. Only the quest rows in view need other sheets.
  for (let start = 0; start < tiles.length; start += rows * columns) {
    const pixels = Buffer.alloc(width * height * 4);
    tiles.slice(start, start + rows * columns).forEach((tile, i) => {
      const x = (i % columns) * tileSize,
        y = Math.floor(i / columns) * tileSize;
      for (let row = 0; row < tileSize; row++) {
        tile.copy(pixels, ((y + row) * width + x) * 4, row * tileSize * 4, (row + 1) * tileSize * 4);
      }
    });
    sheets.push(
      await sharp(pixels, { raw: { width, height, channels: 4 } })
        .webp({ lossless: true, effort: 6 })
        .toBuffer()
    );
  }
  return { icons, sheets, rows, columns };
}
