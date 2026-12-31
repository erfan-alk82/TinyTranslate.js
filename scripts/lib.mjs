import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const fromRoot = (...parts) => path.join(root, ...parts);
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
export const readUpstream = () => readJson(fromRoot('vendor/tinytranslate/upstream.json'));

/** Throws when a vendored engine binary differs from the pinned checksum. */
export async function verifyWasm() {
  const { files } = await readUpstream();
  for (const [name, { sha256: expected }] of Object.entries(files)) {
    const actual = sha256(await readFile(fromRoot('vendor/tinytranslate', name)));
    if (actual !== expected) throw new Error(`${name}: expected ${expected}, got ${actual}`);
  }
  return Object.keys(files);
}

/** The built-in manifest, read from its generated TypeScript module. */
export async function readManifest() {
  const source = await readFile(fromRoot('src/models/default-manifest.ts'), 'utf8');
  return JSON.parse(source.slice(source.indexOf('= {') + 2).replace(/;\s*$/, ''));
}
