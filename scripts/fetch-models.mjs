/** Downloads verified models to .cache/models for tests: node scripts/fetch-models.mjs en fa */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fromRoot, readManifest, sha256 } from './lib.mjs';

const { core, languages, baseUrl } = await readManifest();
const directory = fromRoot('.cache/models');
await mkdir(directory, { recursive: true });

async function ensure({ url, sha256: expected }) {
  const { href, pathname } = new URL(url, baseUrl);
  const file = `${directory}/${pathname.split('/').at(-1)}`;
  const existing = await readFile(file).catch(() => undefined);
  if (existing && sha256(existing) === expected) return;
  const response = await fetch(href);
  if (!response.ok) throw new Error(`${href}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${href}: wrong checksum`);
  await writeFile(file, bytes);
}

const assets = process.argv.slice(2).flatMap((wanted) => {
  const language = languages.find(({ code }) => code === wanted);
  if (!language) throw new Error(`unknown language ${wanted}`);
  return [language.vocabulary, language.source, language.target];
});
await Promise.all([core, ...assets].map(ensure));
