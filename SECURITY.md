# Security policy

## Supported versions

Only the latest state of the `main` branch receives fixes while the project is experimental.

## Reporting a vulnerability

Please do not describe a vulnerability in a public issue.

Report it through GitHub: open the repository's **Security** tab and choose
[**Report a vulnerability**](https://github.com/erfan-alk82/TinyTranslate.js/security/advisories/new). If that
button is missing, open an issue that says only that you have a security report, without details, and a
maintainer will arrange a private channel.

Helpful content: the affected version or commit, the impact, steps to reproduce it, and a suggested fix if you
have one. Never include private messages.

This is a volunteer project. Expect a first answer within a week. You will be told what was found and when a fix
is published, and credited in the advisory unless you prefer otherwise.

## In scope

- Texts or translations leaving the device
- Bypassing model verification, or poisoning the model cache
- Code execution or memory problems through model files, manifests or texts
- Script injection in the playground or examples

Problems in the translation engine itself belong to
[upstream TinyTranslate](https://github.com/dkaraush/tinytranslate). Report them here too if this package is affected.

## What the library protects, and what it does not

- Model files are checked against pinned SHA-256 digests on every load, also from the cache.
- Manifests are validated, sizes are bounded, and remote URLs must use HTTPS.
- Pieces of unfinished downloads are not trusted. Only a complete file with the right digest is used.
- Texts are processed in memory. They are neither stored nor logged.
- `manifestUrl`, `wasmUrl` and `workerUrl` are trusted. Never fill them from user input.
- **Translated HTML is as dangerous as the text it came from.** The translator keeps tags, also `<script>`. Sanitize the
  result before using `innerHTML`; see [HTML](docs/api.md#html).
- The model hosts see the user's IP address and which languages are downloaded.
