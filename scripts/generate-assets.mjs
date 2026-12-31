/**
 * Writes src/generated: the worker and the engine binaries as modules that export strings. Bundlers then need
 * no configuration to ship them.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { fromRoot, verifyWasm } from './lib.mjs';

async function bundleScript(entry) {
  const { outputFiles } = await build({
    entryPoints: [fromRoot(entry)],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
  });
  return outputFiles[0].text;
}

/** Returns the worker, so the build can also write it as a separate file. */
export async function generateAssets() {
  const wasmFiles = await verifyWasm();
  const worker = await bundleScript('src/worker/translation.worker.ts');
  await mkdir(fromRoot('src/generated'), { recursive: true });
  const emit = (name, text) =>
    writeFile(
      fromRoot('src/generated', `${name}.ts`),
      `const text: string = ${JSON.stringify(text)};\nexport default text;\n`,
    );
  await Promise.all([
    emit('worker-source', worker),
    ...wasmFiles.map(async (file) => {
      const bytes = await readFile(fromRoot('vendor/tinytranslate', file));
      const name = file.replace(/^tinytranslate-(.*)\.wasm$/, 'wasm-$1');
      return emit(name, bytes.toString('base64'));
    }),
  ]);
  return { worker, wasmFiles };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await generateAssets();
