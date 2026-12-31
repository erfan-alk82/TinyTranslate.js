# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Before 1.0, minor versions may change the API.

## [Unreleased]

## [0.1.0] - 2026-12-31

The first release.

### Added

- `createTinyTranslate`: local translation between 82 languages in a worker, with drafts while it runs, plain or HTML
  text, and hints for tone, writer and reader.
- Verified and cached downloads that continue after an interruption and change to another host if needed.
- `downloadModel` and `getDownloadSize`, to ask before a download and to prepare offline use.
- `listLanguages`, `clearModelCache` and `getCapabilities`.
- The React hook `useTinyTranslate`.
- A playground that works offline, and examples for plain JavaScript, React, Next.js and Telegram Mini Apps.

[Unreleased]: https://github.com/erfan-alk82/TinyTranslate.js/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/erfan-alk82/TinyTranslate.js/releases/tag/v0.1.0
