import {
  createTinyTranslate,
  getCapabilities,
  getDownloadSize,
  listLanguages,
} from 'tinytranslate.js';

const $ = (id) => document.getElementById(id);
const app = globalThis.Telegram?.WebApp;
const manifestUrl = document.body.dataset.manifest;
const source = manifestUrl ? { manifestUrl } : {};

/** The language of the user's Telegram. It is only a preference, so it needs no verification. */
const userLanguage = app?.initDataUnsafe?.user?.language_code ?? navigator.language;
const pair = { from: 'en', to: 'fa' };

const setStatus = (text) => {
  $('status').textContent = text;
};
let translator;
let running = new AbortController();

async function load() {
  app?.MainButton.showProgress();
  try {
    translator = await createTinyTranslate({
      ...pair,
      ...source,
      onProgress: ({ loaded, total }) => setStatus(`${Math.round((100 * loaded) / total)}%`),
    });
    setStatus('Ready. Your text stays on this device.');
    app?.MainButton.hide();
    await translate();
  } catch (error) {
    setStatus(error.message);
  } finally {
    app?.MainButton.hideProgress();
  }
}

/** Translates what is written now, and drops the translation before it. */
async function translate() {
  running.abort();
  running = new AbortController();
  const { signal } = running;
  const show = (text) => {
    $('result').textContent = text;
  };
  try {
    show((await translator.translate($('text').value, { signal, onPartial: show })).text);
  } catch (error) {
    if (error.code !== 'ABORTED') setStatus(error.message);
  }
}

$('text').addEventListener('input', () => {
  if (translator) void translate();
});

app?.ready();
if (!getCapabilities().supported) {
  setStatus('This version of Telegram cannot run the translator. Try a newer one.');
} else {
  const languages = await listLanguages(source);
  const code = userLanguage.split('-')[0];
  if (code !== 'en' && languages.some((language) => language.code === code)) pair.to = userLanguage;
  const { remaining } = await getDownloadSize({ ...pair, ...source });
  if (remaining && app) {
    // Ask first: this may be a mobile connection.
    app.MainButton.setText(`Download the translator (${Math.ceil(remaining / 1e6)} MB)`);
    app.MainButton.onClick(load);
    app.MainButton.show();
  } else {
    await load();
  }
}
