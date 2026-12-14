import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';

// Vanilla stores non-English translation files in the launcher's content-addressed asset cache.
export function readGerman(index) {
  if (!index) return {};
  const descriptor = JSON.parse(readFileSync(index, 'utf8')).objects?.['minecraft/lang/de_de.json'];
  if (!/^[\da-f]{40}$/.test(descriptor?.hash)) throw Error('Missing German locale in Minecraft asset index');
  const hash = descriptor.hash;
  const bytes = readFileSync(join(dirname(dirname(index)), 'objects', hash.slice(0, 2), hash));
  if (createHash('sha1').update(bytes).digest('hex') !== hash) throw Error('Minecraft locale checksum mismatch');
  return JSON.parse(bytes.toString('utf8'));
}
