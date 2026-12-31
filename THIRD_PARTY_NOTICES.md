# Third-party notices

TinyTranslate.js is licensed under [Apache-2.0](LICENSE). It includes or downloads the works below.

## Included in the package

### TinyTranslate engine

- Source: <https://github.com/dkaraush/tinytranslate>, commit `7a5531ca12c0712394664dd7dc9f94d888c9a6c5`
- License: Apache-2.0, a copy is in [`vendor/tinytranslate/LICENSE`](vendor/tinytranslate/LICENSE) and in the package as
  `dist/assets/LICENSE-tinytranslate`
- Files: `tinytranslate-simd.wasm` and `tinytranslate-relaxed-simd.wasm`, also embedded in the JavaScript as base64
- Changes: compiled from the unmodified library source with the wrapper in [`engine`](engine), which adds functions for
  memory and for regional variants. Upstream's own WebAssembly crate and binaries are not used
- The binaries also contain parts of the Rust standard library, licensed under MIT or Apache-2.0

## Downloaded by the user's browser

### TinyTranslate models

- Source: the folder `models` of the same repository and commit
- License: Apache-2.0

## In the playground only

### Fonts

- [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and
  [Vazirmatn](https://github.com/rastikerdar/vazirmatn), from the npm packages of
  [Fontsource](https://fontsource.org)
- License: SIL Open Font License 1.1

## No affiliation

TinyTranslate.js is an independent wrapper. Telegram and the TinyTranslate authors have not endorsed it.
