# Deployment

The defaults need no configuration: the worker and engine are inside the package, and models come from jsDelivr and
GitHub. This page is for sites with a Content Security Policy, their own model host, or offline use.

## Requirements

Serve the page over HTTPS. Browsers offer the model cache and checksum verification only on secure pages; `localhost`
counts as secure.

No special headers are needed. The engine uses one thread, so it does not need cross-origin isolation (COOP and COEP), and
static hosts such as GitHub Pages work.

## Where the models come from

| Files          | First                       | If that fails                                                |
| -------------- | --------------------------- | ------------------------------------------------------------ |
| Language files | `cdn.jsdelivr.net`          | `raw.githubusercontent.com`                                  |
| Shared core    | `raw.githubusercontent.com` | `dkaraush.github.io`, as long as upstream keeps this version |

All of them are pinned by SHA-256, so it does not matter which host delivers a file. These are free public services without
a promise to you. For a product with many users, host the files yourself.

## Content Security Policy

With the default settings, add these sources:

```
script-src 'self' 'wasm-unsafe-eval';
worker-src 'self' blob:;
connect-src 'self' https://cdn.jsdelivr.net https://raw.githubusercontent.com https://dkaraush.github.io;
```

- `'wasm-unsafe-eval'` allows compiling WebAssembly. It does not allow `eval` of JavaScript.
- `blob:` in `worker-src` is for the embedded worker.

You can host `tinytranslate.js/assets/worker.js` yourself and pass it as `workerUrl`. Think twice before you do: a `blob:`
worker inherits the page's policy, but a hosted worker follows only the `Content-Security-Policy` header of its own response.
Send that header with it, or the worker may connect anywhere.

A self-hosted worker must come from the same version of the package. A different one is refused.

## Host the models yourself

1. Copy `node_modules/tinytranslate.js/dist/assets/manifest.json` to your server.
2. Keep the entries you need in `languages`. Remove `baseUrl` and `mirrors`, and change the `core` entry to
   `"url": "core.ttpack.gz"` without `mirrors`. URLs then resolve against the location of the manifest.
3. Download those files and `core.ttpack.gz` from the original addresses, and put them next to the manifest.
4. Pass the manifest:

```ts
await createTinyTranslate({ from: 'en', to: 'fa', manifestUrl: '/models/manifest.json' });
```

To have a second host of your own, list its base address in `mirrors`.

Things to check on the server:

- **No `Content-Encoding` for `.gz` files.** Some servers mark them as compressed transport, and the browser then unpacks them
  before the library can verify them. The result is `MODEL_INTEGRITY_FAILED`.
- **CORS**, if the models are on another origin: `Access-Control-Allow-Origin`.
- **Range requests**, so that interrupted downloads can continue. Most servers support them. Without them a download starts
  again from the beginning.
- **HTTPS.** Plain HTTP is accepted only for `localhost`.

Keep the Apache-2.0 license text with the models you redistribute.

## Offline use

The library caches models. Your application must cache itself, usually with a service worker: the page, its scripts and the
engine chunk (`wasm-simd` or `wasm-relaxed-simd`, about 0.8 MB, 0.3 MB compressed). [`playground/vite.config.js`](../playground/vite.config.js)
has a small service worker that does this.

A custom `manifestUrl` is fetched on every load, so cache that file too. The built-in manifest needs no request.

Browsers may delete cached data when space runs out. `navigator.storage.persist()` asks them not to. Private windows forget the
models.

## Telegram Mini Apps

A Mini App is an ordinary HTTPS page in the system's web view, so nothing special is needed. Ask before the download, because
many people are on mobile data. [`examples/telegram-mini-app`](../examples/telegram-mini-app) does that with Telegram's main
button. Telegram's script needs `https://telegram.org` in `script-src`.

Bots run on a server and cannot use this package: it needs a browser.

## Next.js and other server-side rendering

Importing `tinytranslate.js` and `tinytranslate.js/react` on a server is safe. Call `createTinyTranslate` only in the browser,
from an event handler or effect. In the App Router, put the component that uses the hook in a file with `'use client'`. See
[`examples/nextjs`](../examples/nextjs).
