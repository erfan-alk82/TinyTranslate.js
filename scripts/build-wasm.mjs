/**
 * Builds the engine from the pinned upstream source, with the small wrapper in engine/, into .cache/wasm.
 * `--update` then replaces the binaries in vendor/, `--test` runs the translation tests with the new ones.
 * Needs Git, Rust and `rustup target add wasm32-unknown-unknown`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fromRoot, readUpstream, sha256 } from './lib.mjs';

const BUILDS = [
  ['tinytranslate-simd.wasm', '+simd128'],
  ['tinytranslate-relaxed-simd.wasm', '+simd128,+relaxed-simd'],
];
const upstream = await readUpstream();
const { repository, commit } = upstream;
const output = fromRoot('.cache/wasm');
const source = fromRoot('.cache/upstream');
const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: 'inherit', ...options });
const git = (...args) => run('git', args, { cwd: source });

await mkdir(source, { recursive: true });
await mkdir(output, { recursive: true });
if (!existsSync(path.join(source, '.git'))) git('init', '--quiet');
// The repository has 1.4 GB of models; fetch the source only.
git('sparse-checkout', 'set', '--no-cone', '/src/', '/include/', '/Cargo.toml', '/LICENSE');
git('fetch', '--quiet', '--depth=1', '--filter=blob:none', repository, commit);
git('checkout', '--quiet', commit);

// Keep local paths out of the binaries.
const remap = [fromRoot(), homedir()].map((from, i) => `--remap-path-prefix=${from}=/build${i}`);
for (const [name, features] of BUILDS) {
  const target = path.join(output, 'target', name);
  run(
    'cargo',
    ['build', '--locked', '--release', '--target=wasm32-unknown-unknown', '--target-dir', target],
    {
      cwd: fromRoot('engine'),
      env: {
        ...process.env,
        CARGO_ENCODED_RUSTFLAGS: ['-C', `target-feature=${features}`, ...remap].join('\x1f'),
      },
    },
  );
  await copyFile(
    path.join(target, 'wasm32-unknown-unknown/release/tinytranslate_js_engine.wasm'),
    path.join(output, name),
  );
}

const digests = {};
for (const [name] of BUILDS) digests[name] = sha256(await readFile(path.join(output, name)));
const compiler = execFileSync('rustc', ['--version'], { encoding: 'utf8' }).trim();
console.log(compiler, digests);

if (process.argv.includes('--update')) {
  for (const [name] of BUILDS) {
    await copyFile(path.join(output, name), fromRoot('vendor/tinytranslate', name));
  }
  const files = Object.fromEntries(Object.entries(digests).map(([k, v]) => [k, { sha256: v }]));
  await writeFile(
    fromRoot('vendor/tinytranslate/upstream.json'),
    `${JSON.stringify({ ...upstream, compiler, files }, null, 2)}\n`,
  );
}

if (process.argv.includes('--test')) {
  run(process.execPath, [fromRoot('scripts/fetch-models.mjs'), 'en', 'fa']);
  run(
    process.execPath,
    [fromRoot('node_modules/vitest/vitest.mjs'), 'run', '--project', 'integration'],
    { cwd: fromRoot(), env: { ...process.env, TINYTRANSLATE_WASM_DIR: output } },
  );
}
