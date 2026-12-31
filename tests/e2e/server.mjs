/**
 * Static server for the browser tests. The playground is under a subpath, as on GitHub Pages, and
 * the models come from .cache/models, so tests need no network.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fromRoot, readManifest } from '../../scripts/lib.mjs';

const BASE = '/TinyTranslate.js/';
const LANGUAGES = ['en', 'fa'];
/** Files under `flaky/<run>/` break off after this many bytes, the first time each is asked for. */
const FLAKY = `${BASE}flaky/`;
const BREAK_AFTER = 5_000_000;
/** The `Range` header of every request for a flaky file, in order. */
const flakyRequests = new Map();
const ROUTES = [
  [`${BASE}models/`, fromRoot('.cache/models')],
  [BASE, fromRoot('playground/dist-e2e')],
  ['/examples/', fromRoot('examples')],
  ['/dist/', fromRoot('dist')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
};

const builtIn = await readManifest();
const manifest = JSON.stringify({
  ...builtIn,
  baseUrl: undefined,
  mirrors: [],
  core: { ...builtIn.core, url: 'core.ttpack.gz', mirrors: [] },
  languages: builtIn.languages.filter(({ code }) => LANGUAGES.includes(code)),
});

async function findFile(pathname) {
  const route = ROUTES.find(([prefix]) => pathname.startsWith(prefix));
  if (!route) return undefined;
  const [prefix, directory] = route;
  const file = path.join(directory, pathname.slice(prefix.length) || 'index.html');
  const info = file.startsWith(directory + path.sep) && (await stat(file).catch(() => undefined));
  return info && info.isFile() ? { file, size: info.size } : undefined;
}

createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const run = pathname.startsWith(FLAKY) ? pathname.slice(FLAKY.length).split('/')[0] : undefined;
  if (run) pathname = pathname.replace(`${FLAKY}${run}/`, `${BASE}models/`);
  if (run && pathname.endsWith('/requests')) {
    const requests = [...flakyRequests].filter(([key]) => key.startsWith(`${run}/`));
    const body = JSON.stringify(requests.map(([, ranges]) => ranges));
    response.writeHead(200, { 'content-type': TYPES['.json'] }).end(body);
    return;
  }
  if (pathname === `${BASE}models/manifest.json`) {
    response.writeHead(200, { 'content-type': TYPES['.json'] }).end(manifest);
    return;
  }
  const found = await findFile(pathname);
  if (!found) {
    response.writeHead(404).end();
    return;
  }
  const type = TYPES[path.extname(found.file)] ?? 'application/octet-stream';
  const start = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1] ?? 0);
  response.writeHead(start ? 206 : 200, {
    'content-type': type,
    'content-length': found.size - start,
    ...(start && { 'content-range': `bytes ${start}-${found.size - 1}/${found.size}` }),
  });
  const key = `${run}/${pathname}`;
  const earlier = flakyRequests.get(key) ?? [];
  if (run) flakyRequests.set(key, [...earlier, request.headers.range ?? null]);
  if (!run || earlier.length || found.size <= BREAK_AFTER) {
    createReadStream(found.file, { start }).pipe(response);
    return;
  }
  createReadStream(found.file, { start, end: start + BREAK_AFTER })
    .on('end', () => setTimeout(() => response.destroy(), 200))
    .pipe(response, { end: false });
}).listen(4173, '127.0.0.1');
