# TinyTranslate.js

Translation in the browser. The text stays on the user's device.

**[Try it in the playground](https://erfan-alk82.github.io/TinyTranslate.js/)**: a chat between two languages, no installation needed.

[![CI](https://github.com/erfan-alk82/TinyTranslate.js/actions/workflows/ci.yml/badge.svg)](https://github.com/erfan-alk82/TinyTranslate.js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/tinytranslate.js)](https://www.npmjs.com/package/tinytranslate.js)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

TinyTranslate.js is a TypeScript SDK and React hook for
[TinyTranslate](https://github.com/dkaraush/tinytranslate), a small neural translator compiled to WebAssembly.
There is no server, API key or per-character fee.

- **Private.** Translation runs in a Web Worker on the device. Nothing is uploaded or logged.
- **82 languages**, each to every other, with regional variants such as British English and Traditional Chinese.
- **Made for chats.** Translations appear word by word, Telegram's HTML formatting survives, and one translator
  serves both directions.
- **Tone and grammar.** Choose formal or informal, and say who writes to whom, for languages where it matters.
- **Downloads that finish.** Interrupted downloads continue where they stopped, also after a reload, and a second
  host steps in when the first one fails.
- **Offline** after the first use. Models are checksum-verified and cached.
- **No bundler setup.** The worker and the WebAssembly engine are part of the package.

> **Status: experimental (0.1).** The API may still change. See [what is tested](#browser-support).

## Install

```sh
npm install tinytranslate.js
```

It works with and without React. React is needed only for the hook in `tinytranslate.js/react`.

Every [release](https://github.com/erfan-alk82/TinyTranslate.js/releases) also has the same package file attached.

The npm package `tinytranslate`, without `.js`, is a different project.

## Quick start

```ts
import { createTinyTranslate } from 'tinytranslate.js';

const translator = await createTinyTranslate({
  from: 'en',
  to: 'fa',
  onProgress: ({ phase, loaded, total }) => console.log(phase, loaded, total),
});

const { text } = await translator.translate('Hello! How are you today?', {
  onPartial: (draft) => showDraft(draft), // the translation so far
});

// The same translator goes the other way, or to a third language.
await translator.translate('سلام!', { from: 'fa', to: 'en' });

await translator.dispose();
```

### React

```tsx
import { useTinyTranslate } from 'tinytranslate.js/react';

export function Message({ text }: { text: string }) {
  const translator = useTinyTranslate({ from: 'en', to: 'fa' });
  return (
    <section>
      <p>{text}</p>
      <button onClick={() => void translator.translate(text)}>Translate</button>
      <p dir="auto" aria-live="polite">
        {translator.text}
      </p>
      {translator.error && <p role="alert">{translator.error.message}</p>}
    </section>
  );
}
```

Nothing is downloaded until `load` or `translate` is called. A new call replaces the one before, so it is fine to
translate on every key press. The hook works with server-side rendering and StrictMode.

### Telegram messages

```ts
await translator.translate('Meet me at <b>eight</b> by the <a href="https://…">station</a>.', {
  format: 'html', // Telegram's tags, including <tg-spoiler>
  formality: 'informal',
  speaker: 'female', // who wrote it
  addressee: 'male', // who reads it
});
```

Tags in the text come out as they went in, also dangerous ones.
[Sanitize the result](docs/api.md#html) before you show it as HTML.

### Ask before a large download

```ts
import { downloadModel, getDownloadSize } from 'tinytranslate.js';

const pair = { from: 'en', to: 'fa', bothWays: true };
const { remaining } = await getDownloadSize(pair); // bytes that are not on this device yet
if (remaining && (await askUser(remaining))) await downloadModel({ ...pair, onProgress });
```

More in [`examples`](examples): plain JavaScript, React, Next.js and a Telegram Mini App.

## Documentation

| Guide                                | About                                                         |
| ------------------------------------ | ------------------------------------------------------------- |
| [API reference](docs/api.md)         | Every function, option, type and error code                   |
| [Languages](docs/languages.md)       | All languages, their variants and download sizes              |
| [Deployment](docs/deployment.md)     | Hosting models yourself, Content Security Policy, offline use |
| [Architecture](docs/architecture.md) | How it works, and why                                         |
| [Performance](docs/performance.md)   | Measured speed and memory                                     |

## Browser support

The translator needs WebAssembly SIMD, Web Workers, `DecompressionStream` and a secure page (HTTPS or
localhost). Chrome and Edge 91+, Firefox 113+ and Safari 16.4+ have them. Call `getCapabilities()` to check before
you offer the feature.

The automated tests run in Chromium, Firefox and Playwright's WebKit, with the real engine and the real English and
Persian models. The other 80 languages use the same code, but nobody has checked their translations here. Real
phones, Safari itself and Telegram's own web views have not been tested yet. Reports are welcome.

It does not run in Node.js, so not in a bot's server either.

## Limits

- The first direction downloads about 47 MB, and the way back about 14 MB more. Another language adds 11 to 18 MB.
- One translation at a time per translator. Other calls wait for their turn.
- You have to know the language of a text; there is no detection.
- Texts up to 50,000 characters by default; [`limits`](docs/api.md#options) changes that. Long texts take a while:
  see [Performance](docs/performance.md).
- A small model makes mistakes. Do not rely on it for medical, legal or safety texts.

## Privacy

Texts and translations never leave the page, and there is no telemetry. The first use of a language downloads its
model from jsDelivr and GitHub, which see an ordinary file request with the user's IP address. You can
[host the models yourself](docs/deployment.md#host-the-models-yourself) to avoid that.

## Contributing

Bug reports, language feedback and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please
report security problems [privately](SECURITY.md).

```sh
git clone https://github.com/erfan-alk82/TinyTranslate.js.git
cd TinyTranslate.js
npm install
npm --prefix playground install
npm run dev
```

For speech to text in the same style, see [TinyASR.js](https://github.com/erfan-alk82/TinyASR.js).

## License

[Apache-2.0](LICENSE). The engine and models are by the TinyTranslate authors, also under Apache-2.0; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This is an independent project. It is not affiliated with or
endorsed by Telegram or the TinyTranslate authors.
