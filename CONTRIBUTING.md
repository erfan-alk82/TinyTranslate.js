# Contributing

Thank you for helping. Reports about languages, browsers and devices are as useful as code.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md). Security problems do not belong in
public issues; see [SECURITY.md](SECURITY.md).

## Reporting a problem

Use the [issue forms](https://github.com/erfan-alk82/TinyTranslate.js/issues/new/choose). The most helpful facts are:

- browser, operating system and device
- the languages, and `translator.info`
- the error `code` and message
- the smallest code that shows the problem

**Never attach a private message.** Use a text you may publish.

A poor translation usually comes from the model. Please check it in the
[upstream demo](https://dkaraush.github.io/tinytranslate/) first. If the result is the same there, report it
[upstream](https://github.com/dkaraush/tinytranslate/issues).

## Proposing a change

Open an issue before a large change or a new public API, so nobody works in vain. Small fixes can go straight
to a pull request.

## Set-up

You need Git and Node.js 22 or newer.

```sh
git clone https://github.com/erfan-alk82/TinyTranslate.js.git
cd TinyTranslate.js
npm install                       # also builds dist
npm --prefix playground install
npm run dev                       # the playground
```

The playground uses `dist`. After changing `src`, run `npm run build`.

| Command                    | Purpose                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `npm run build`            | Build the package                                                        |
| `npm run lint`             | ESLint and Prettier; `npm run format` fixes formatting                   |
| `npm run typecheck`        | TypeScript                                                               |
| `npm test`                 | Unit tests; `npm run test:coverage` checks the 80% threshold             |
| `npm run test:integration` | The real engine; downloads 61 MB once                                    |
| `npm run test:e2e`         | Browsers; run `npx playwright install` and `npm run build` first         |
| `npm run test:package`     | Check the packed package and use it in a project                         |
| `npm run wasm:verify`      | Check the engine binaries against their checksums                        |
| `npm run wasm:build`       | Build the engine from its source; needs Rust. Add `-- --test` to test it |
| `npm run models:manifest`  | Regenerate the model list and its documentation; downloads 1.5 GB once   |

[Architecture](docs/architecture.md) explains the structure and the reasons behind it.

## Pull requests

- Keep each one to a single topic.
- Add a test for changed behavior. For a bug, write the failing test first.
- Fake engines and workers are fine in unit tests; name them as such. Translation itself is tested only with the
  real engine.
- Update the documentation and the `Unreleased` part of [CHANGELOG.md](CHANGELOG.md) when users notice the
  change.
- Name commits like `fix: keep white space after a translation`, following
  [Conventional Commits](https://www.conventionalcommits.org/).
- CI must pass.

## Updating the engine

1. Change `commit`, and `engineAbi` if needed, in `vendor/tinytranslate/upstream.json`. Compare the license files of the
   old and new commit.
2. Run `npm run wasm:build -- --update --test`. It builds the engine, replaces the binaries and their checksums, and
   translates with them. Another compiler version gives other bytes, so `upstream.json` notes the one that was used.
3. Set `ENGINE_ABI` in `src/models/manifest.ts` if it changed.
4. Run `npm run models:manifest`, then every test suite.
5. Update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Releasing

1. Set the version with `npm version <version> --no-git-tag-version`, and update `CHANGELOG.md`.
2. Merge to `main` and wait for CI.
3. Run `npm run build` and `npm pack`, create a GitHub release with the tag `v<version>`, and attach the
   `.tgz` file.
4. Publish that same file: `npm publish tinytranslate.js-<version>.tgz`.

## License of contributions

Contributions are accepted under [Apache-2.0](LICENSE), as section 5 of the license describes. There is no
separate agreement to sign.
