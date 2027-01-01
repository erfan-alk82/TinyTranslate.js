# API reference

```ts
import {
  createTinyTranslate,
  downloadModel,
  getDownloadSize,
  listLanguages,
  clearModelCache,
  getCapabilities,
  TinyTranslateError,
} from 'tinytranslate.js';
import { useTinyTranslate } from 'tinytranslate.js/react';
```

- [`createTinyTranslate`](#createtinytranslateoptions)
- [`translate`](#translatortranslatetext-options), [`load`](#translatorloadoptions),
  [`dispose`](#translatordispose)
- [`useTinyTranslate`](#usetinytranslateoptions)
- [`downloadModel`](#downloadmodeloptions), [`getDownloadSize`](#getdownloadsizeoptions)
- [`listLanguages`](#listlanguagesoptions), [`clearModelCache`](#clearmodelcache),
  [`getCapabilities`](#getcapabilities)
- [Types](#types) and [errors](#errors)

## `createTinyTranslate(options)`

Loads the files for one direction, from the cache or the network, and starts a translator in its own worker.
Resolves to a `TinyTranslate`.

### Options

| Option        | Type                           | Default  | Meaning                                                            |
| ------------- | ------------------------------ | -------- | ------------------------------------------------------------------ |
| `from`        | `string`                       | required | Language of the text, such as `en`. See [languages](languages.md)  |
| `to`          | `string`                       | required | Language of the translation, also a variant such as `en-GB`        |
| `signal`      | `AbortSignal`                  |          | Aborts loading. It has no effect once the translator is ready      |
| `onProgress`  | `(progress: Progress) => void` |          | Loading progress                                                   |
| `cache`       | `boolean`                      | `true`   | Keep the files in Cache Storage                                    |
| `limits`      | `{ maxCharacters? }`           | 50,000   | A longer text rejects with `TEXT_TOO_LONG`                         |
| `manifestUrl` | `string`                       | built in | A [self-hosted](deployment.md#host-the-models-yourself) model list |
| `wasmUrl`     | `string`                       | built in | A self-hosted engine binary                                        |
| `workerUrl`   | `string`                       | built in | A self-hosted worker script                                        |

Language tags are matched loosely: `fa-IR`, `fa_IR` and `FA` all find `fa`, and `fr-SN` falls back to `fr`.

`translator.info` has the `engineVersion` and the `runtime` (`simd`, `relaxed-simd` or `custom`).

## `translator.translate(text, options?)`

Resolves to a [`Translation`](#types). Several calls may be made at once; they run in order.

| Option       | Values                         | Meaning                                                               |
| ------------ | ------------------------------ | --------------------------------------------------------------------- |
| `from`, `to` | language tags                  | Another direction. Its files are loaded first if needed               |
| `format`     | `text` (default), `html`       | `html` keeps tags and character references. See [HTML](#html)         |
| `quality`    | `best`, `balanced`, `fast`     | How many alternatives are weighed. Default: `best`                    |
| `formality`  | `formal`, `informal`           | For languages with polite forms. Default: whatever fits the text      |
| `speaker`    | `female`, `male`               | Who wrote the text, for languages whose words depend on it            |
| `addressee`  | `female`, `male`, `plural`     | To whom it is written                                                 |
| `onPartial`  | `(text: string) => void`       | Receives the whole translation so far. The end of it may still change |
| `onProgress` | `(progress: Progress) => void` | Reports the loading of another direction                              |
| `signal`     | `AbortSignal`                  | Aborts at once with `ABORTED`. The translator stays usable            |

The hints about tone and people are wishes to the model, not guarantees, and some languages have no use for them.

White space around the text is kept. Empty text is returned as it is. Tabs become spaces, because the models do not
know them. Lines, links, e-mail addresses, emoji and `{placeholders}` usually survive; check important ones.

The two directions used last stay in memory, so a conversation does not load anything again.

### HTML

With `format: 'html'`, tags stay around the words they belong to, and `&lt;` stays escaped. The translator does not
judge tags: a `<script>` or an `onerror` in the text is also in the translation. **Treat the result like the input.**
If other people write the text, sanitize the result before you use `innerHTML`, for example with
[DOMPurify](https://github.com/cure53/DOMPurify), or build only the tags you know, as
[the playground does](../playground/src/lib/RichText.tsx).

With `format: 'text'`, the result is plain text. Render it as text.

## `translator.load(options?)`

Gets another direction ready: `{ from?, to?, onProgress?, signal? }`. `translate` does the same when it is needed.

## `translator.dispose()`

Ends the worker and frees its memory (60 to 110 MB). Work in progress rejects with `DISPOSED`. Calling it again does
nothing.

## `useTinyTranslate(options)`

The options are those of `createTinyTranslate` without `signal` and `onProgress`. `from` and `to` may change at any
time and apply to the next call. Changing another option drops the translator and returns to `idle`.

State:

| Field         | Meaning                                                                                 |
| ------------- | --------------------------------------------------------------------------------------- |
| `status`      | `idle`, `loading`, `ready`, `translating` or `error`                                    |
| `text`        | The translation so far. The previous one stays until the first words of the next arrive |
| `translation` | The complete `Translation`                                                              |
| `progress`    | The latest `Progress` while loading                                                     |
| `info`        | `translator.info`, while a translator is running                                        |
| `error`       | The last `TinyTranslateError`. The next operation clears it                             |

Methods never reject; failures are in `error`. All of them keep their identity between renders.

| Method                      | Effect                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `load()`                    | Loads the current languages. Resolves to whether they are ready                         |
| `translate(text, request?)` | Translates, and loads first if needed. Resolves to the `Translation`, or to `undefined` |
| `cancel()`                  | Drops the current operation. A started translator stays                                 |
| `reset()`                   | Drops the translator and all results                                                    |

`request` takes `from`, `to`, the hints of `translate` and `onPartial`. A new call of `translate` or `load` replaces the
one before, which resolves to `undefined`. That suits translating while somebody types. To translate a list, wait for each
call before the next, and use `onPartial` to show each text in its own place, as
[the playground's chat does](../playground/src/useChat.ts).

One hook runs one worker of 60 MB or more. Use one per page and share it, not one per message.

After an error with `recoverable: true`, such as a text that is too long, `status` returns to `ready` if a translator is
running. After other errors it is `error`; the next call starts over. Unmounting releases everything.

## `downloadModel(options)`

Downloads files and keeps them for later, without starting a translator. Files that are already on the device are
skipped. It rejects if the browser cannot keep them.

| Option                                | Meaning                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `from`, `to`                          | The direction                                                                          |
| `bothWays`                            | Include the opposite direction, which shares three of its five files. Default: `false` |
| `onProgress`, `signal`, `manifestUrl` | As in `createTinyTranslate`                                                            |

All downloads, not only these, retry after a failure and continue where they stopped. What an aborted or interrupted
download has received is kept in pieces of 4 MB, so the next attempt continues there, also after a reload.

## `getDownloadSize(options)`

Resolves to `{ total, remaining }` in bytes for `from`, `to` and `bothWays`. `remaining` leaves out files that are on the
device, but not the pieces of an unfinished one.

## `listLanguages(options?)`

Resolves to `{ code, locales, canTranslateFrom, canTranslateTo }[]`. The last two say whether the language's own files are
on this device. Pass `{ manifestUrl }` for a self-hosted list. For names, use the browser:
`new Intl.DisplayNames(['en'], { type: 'language' }).of(code)`.

## `clearModelCache()`

Deletes all cached files and pieces of unfinished downloads. Translators that are already loaded keep working.

## `getCapabilities()`

Returns what the browser offers. `supported` means that a translator can run. The other fields say why not:
`webAssembly`, `simd`, `relaxedSimd`, `worker`, `cacheStorage`, `secureContext`. On a server, `supported` is `false`.

## Types

```ts
interface Translation {
  text: string;
  from: string; // the tags that were used, for example "fr" for "fr-SN"
  to: string;
}

interface Progress {
  phase: 'download' | 'initialize';
  loaded: number; // bytes while downloading; it can fall when a download has to start again
  total: number;
}
```

## Errors

Everything rejects with a `TinyTranslateError`, which has `code`, `message`, `recoverable` and sometimes `cause`.
`recoverable: false` means a new translator, or another browser, is needed.

| Code                     | Meaning                                                    | What to do                                     |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------- |
| `UNSUPPORTED_BROWSER`    | A needed browser feature is missing                        | Check `getCapabilities()`; use HTTPS           |
| `INVALID_ARGUMENT`       | Unknown language or hint, or both languages are the same   | Fix the call; see `listLanguages()`            |
| `TEXT_TOO_LONG`          | The text is over the limit                                 | Split it, or raise `limits`                    |
| `MODEL_DOWNLOAD_FAILED`  | Every host failed several times, or there is no connection | Try again later; it continues where it stopped |
| `MODEL_INTEGRITY_FAILED` | No host has the expected file                              | Check a self-hosted server's compression       |
| `MODEL_INCOMPATIBLE`     | The manifest or model is for another engine version        | Use matching versions                          |
| `ABORTED`                | You cancelled                                              | Nothing                                        |
| `WORKER_FAILED`          | The worker crashed or could not start                      | Create a new translator; check the CSP         |
| `DISPOSED`               | The translator was disposed                                | Create a new translator                        |

## `listModelCache(options?)` and `removeLanguage(code, options?)`

List stored payloads with their `sha256`, `bytes`, `partial` flag, shared
`core` flag and matching `languages`. Each unfinished part has its own row.
Sum rows once to avoid double counting. Unrecognized files have no languages.

`await removeLanguage('fa')` returns the payload bytes deleted, including
unfinished parts. It keeps the core and files referenced by other languages
in the selected manifest. Both calls accept `{ manifestUrl }`. A custom
manifest must be reachable and cannot protect references in other manifests.

For authenticated model files, pass `sameOriginCredentials: true` to
`downloadModel` or `createTinyTranslate`. Model requests omit cookies by
default. Opting in permits cookies only for the same origin, including on
retries. Manifest requests already use the browser's same-origin default.
