# Examples

| Folder                                   | Shows                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| [`vanilla`](vanilla)                     | Plain JavaScript, without a bundler                                           |
| [`react`](react)                         | A component that translates while you type                                    |
| [`nextjs`](nextjs)                       | The same component in the Next.js App Router, with a server component as page |
| [`telegram-mini-app`](telegram-mini-app) | A Telegram Mini App that translates to the language of the user's Telegram    |

The [playground](../playground) is a complete application: a chat between two languages, formatted text,
offline use and a strict Content Security Policy.

## Run the plain examples

From the repository root:

```sh
npm install
npx http-server -o /examples/vanilla/
```

`npm install` also builds `dist`, which the page imports. Any static server works, as long as it serves the
repository root.

## Use the React component

Install the package in your app, then copy [`react/Translator.tsx`](react/Translator.tsx):

```sh
npm install tinytranslate.js
```

For Next.js, copy the files in [`nextjs/app`](nextjs/app). No configuration is needed.

## The Telegram Mini App

Host the page over HTTPS, with the library beside it, and set its address with
[@BotFather](https://t.me/BotFather). The browser tests run this page with a stand-in for Telegram's script; it
has not been tested inside each Telegram app. Telegram uses the system's web view, so
[the same requirements](../README.md#browser-support) apply there.
