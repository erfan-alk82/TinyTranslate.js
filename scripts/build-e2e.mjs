/** Builds the playground against the models that the e2e server serves from .cache/models. */
import { execFileSync } from 'node:child_process';
import { fromRoot } from './lib.mjs';

execFileSync(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-e2e', '--logLevel', 'warn'],
  {
    cwd: fromRoot('playground'),
    env: { ...process.env, VITE_MANIFEST_URL: './models/manifest.json' },
    stdio: 'inherit',
  },
);
