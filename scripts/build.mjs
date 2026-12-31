/** Builds dist: ES modules, type declarations and the separate files for self-hosting. */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { generateAssets } from './generate-assets.mjs';
import { fromRoot, readManifest } from './lib.mjs';

const { worker, wasmFiles } = await generateAssets();
await rm(fromRoot('dist'), { recursive: true, force: true });

await build({
  entryPoints: { index: fromRoot('src/index.ts'), react: fromRoot('src/react/index.ts') },
  outdir: fromRoot('dist'),
  chunkNames: 'chunks/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  external: ['react'],
});

const assets = fromRoot('dist/assets');
await mkdir(assets, { recursive: true });
const manifest = await readManifest();
await Promise.all([
  writeFile(`${assets}/worker.js`, worker),
  writeFile(`${assets}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`),
  copyFile(fromRoot('vendor/tinytranslate/LICENSE'), `${assets}/LICENSE-tinytranslate`),
  ...wasmFiles.map((file) => copyFile(fromRoot('vendor/tinytranslate', file), `${assets}/${file}`)),
]);

const tsc = fromRoot('node_modules/typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '-p', fromRoot('tsconfig.build.json')], { stdio: 'inherit' });
