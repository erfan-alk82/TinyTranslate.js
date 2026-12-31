# Architecture

```mermaid
flowchart LR
  App[Your app or the React hook] --> Page[Translator, on the page]
  Page <-->|messages| Host[Translation host, in a worker]
  CDN[jsDelivr] --> Host
  GitHub[GitHub] -.->|core, or if jsDelivr fails| Host
  Cache[Cache Storage] <--> Host
  Host --> WASM[TinyTranslate engine]
```

Everything slow happens in one dedicated worker, so the page stays responsive.

| Path                                                  | Responsibility                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| [`src/translator.ts`](../src/translator.ts)           | `createTinyTranslate`, checks of input, disposal                    |
| [`src/text.ts`](../src/text.ts)                       | What has to happen to a text before the engine sees it              |
| [`src/worker/protocol.ts`](../src/worker/protocol.ts) | The messages between page and worker                                |
| [`src/worker/client.ts`](../src/worker/client.ts)     | The page's side: matches events to jobs                             |
| [`src/worker/host.ts`](../src/worker/host.ts)         | The worker's side: loading, translating, cancelling                 |
| [`src/models/fetch.ts`](../src/models/fetch.ts)       | One download: continuing, retrying, changing hosts                  |
| [`src/models/download.ts`](../src/models/download.ts) | Verification, the cache, one download for all tabs                  |
| [`src/models/manifest.ts`](../src/models/manifest.ts) | Validation of the model list, matching of language tags             |
| [`src/wasm`](../src/wasm)                             | The only code that touches WebAssembly memory                       |
| [`src/react`](../src/react)                           | A state store without React, and a thin hook                        |
| [`engine`](../engine)                                 | A small Rust crate around upstream's engine                         |
| [`vendor/tinytranslate`](../vendor/tinytranslate)     | The engine binaries, their checksums, and the pinned source version |

## The upstream engine

`vendor/tinytranslate/upstream.json` pins the upstream commit, the engine version, and the checksums of our build. Facts the code
relies on, all verified against the real engine:

- A translation needs five files: a core that all languages share, the vocabularies of both languages, the encoder of one and
  the decoder of the other.
- Translating is a sequence of steps. Each returns the whole translation so far. A step usually takes well below a second.
- Splitting long texts, keeping tags, and handling entities are done by the engine.
- An empty text and tab characters produce nonsense, so neither reaches the engine.
- The binary needs no imports. Growing its memory detaches old views, so the adapter makes a new view for every access.

## Decisions

**The engine is built here.** Upstream also has ready-made binaries, but the crate that produces them, `web/wasm`,
still says GPL-3.0 in its `Cargo.toml` at the pinned commit, although the repository as a whole is Apache-2.0. The crate in `engine` uses only the library, which is marked Apache-2.0. It adds memory functions and the lookup of
regional variants. The workflow "Engine from source" builds it again and runs the translation tests with the result.

**The worker and engine are embedded in JavaScript.** Bundlers disagree on how to find worker and `.wasm` files inside a
dependency. Embedding costs a third more bytes before compression, and works everywhere without configuration. The engine is a
separate chunk that is loaded on first use. Every file can also be hosted separately.

**Two engine builds.** Browsers with relaxed SIMD get a [faster build](performance.md). Others get the plain SIMD build. Only
one is loaded.

**Downloads expect trouble.** 47 MB over a phone connection often stop halfway. A download therefore continues with a `Range`
request, waits 1, 3 and 8 seconds between failures without progress, and changes to another host. Finished pieces of 4 MB are
kept, so that a closed page costs little. The pieces are not trusted: only a complete file with the right digest is used, and if
combined pieces are wrong, the file is loaded once more from the start.

**The cache is keyed by checksum.** The same file from another host is not downloaded twice, and a damaged entry is noticed,
deleted and downloaded again. The Web Locks API makes tabs share a download.

**Calls wait instead of failing.** Messages of a chat arrive faster than they can be translated, so a queue is what every
application would build. In the hook, a new call replaces the last one instead, because that is what typing needs.

**Cancelling returns at once.** An aborted call rejects immediately, and its late results are ignored. The worker looks for
cancellations between steps, about every 100 ms. The worker is terminated only after a crash or by `dispose()`.

**A crash ends the translator.** After a WebAssembly trap its memory cannot be trusted, so later calls fail with
`WORKER_FAILED` and a new translator is needed. The hook reports the error, and its next call makes one.

**Two directions stay in memory.** That is a conversation. A third one replaces the one that was used longest ago.

## Tests

| Suite       | Command                    | What it proves                                                                         |
| ----------- | -------------------------- | -------------------------------------------------------------------------------------- |
| Unit        | `npm test`                 | Logic, with fake workers, connections and storage                                      |
| Integration | `npm run test:integration` | The real engine translates English and Persian, with both builds                       |
| Browser     | `npm run test:e2e`         | The playground and examples in Chromium, Firefox and WebKit: offline, broken downloads |
| Package     | `npm run test:package`     | publint, "are the types wrong", and installation and bundling in an empty project      |

Playwright's WebKit is not Safari, and nothing here runs on a phone.
