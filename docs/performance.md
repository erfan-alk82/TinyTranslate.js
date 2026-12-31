# Performance

Measured on 2026-12-31 with version 0.1.0, English to Persian, on a desktop computer from 2015 (Intel Core i7-6700K,
Windows 11), with the relaxed SIMD engine. Medians of 5 runs for the message and 3 for the paragraph. Your numbers will
differ; a new phone may be faster than this computer, an old one much slower.

## Speed

The message has 45 characters, the paragraph 378.

| `quality`  | Browser      | Message | Paragraph | First words of the paragraph |
| ---------- | ------------ | ------: | --------: | ---------------------------: |
| `best`     | Chromium 161 |  0.36 s |     3.2 s |                        0.6 s |
| `best`     | Firefox 162  |  0.29 s |     2.4 s |                        0.5 s |
| `balanced` | Chromium 161 |  0.25 s |     2.1 s |                        0.6 s |
| `balanced` | Firefox 162  |  0.18 s |     1.9 s |                        0.5 s |
| `fast`     | Chromium 161 |  0.16 s |     1.4 s |                        0.6 s |
| `fast`     | Firefox 162  |  0.16 s |     1.3 s |                        0.4 s |

- Starting with saved models takes 0.8 to 1.1 s, and loading the opposite direction 0.3 to 0.7 s.
- The time grows with the length of the text. In Node.js, 1,176 characters took 7.8 s with the relaxed SIMD engine and
  10.3 s with the plain one.
- Text without any spaces is the worst case: 3,200 such characters took about a minute. Lower
  [`limits.maxCharacters`](api.md#options) if strangers write the text.

## Memory

The engine uses about 60 MB with the core, and about 25 MB more for each of the two directions it keeps.

## Size

| Part                       | Bytes      | Compressed | When               |
| -------------------------- | ---------- | ---------- | ------------------ |
| Library, with its worker   | 11 + 86 KB | 28 KB      | On import          |
| React hook                 | 6 KB       | 2 KB       | On import          |
| Engine (one of two builds) | 0.78 MB    | 0.28 MB    | On first use       |
| Models, first direction    | 47 MB      |            | On first use, once |
| Models, opposite direction | 14 MB      |            | When needed, once  |

## Faster in practice

- Create one translator and keep it. Starting costs more than a message.
- Show `onPartial`. The first words appear long before the last.
- Use `quality: 'fast'` while somebody types, and `best` for the final text.
- Call `downloadModel` when the user turns translation on, not when the first message arrives.
