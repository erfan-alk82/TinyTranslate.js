import { createTinyTranslate } from 'tinytranslate.js';

const $ = (id) => document.getElementById(id);
// Optional: <body data-manifest="/models/manifest.json"> uses models from your own server.
const manifestUrl = document.body.dataset.manifest;

const setStatus = (text) => {
  $('status').textContent = text;
};
const onProgress = ({ phase, loaded, total }) =>
  setStatus(`${phase}: ${Math.round((100 * loaded) / total)}%`);

/** One translator serves every direction. */
let translator;
const getTranslator = async (from, to) =>
  (translator ??= await createTinyTranslate({
    from,
    to,
    onProgress,
    ...(manifestUrl && { manifestUrl }),
  }));

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('run').disabled = true;
  try {
    const [from, to] = $('direction').value.split(' ');
    const ready = await getTranslator(from, to);
    const { text } = await ready.translate($('text').value, {
      from,
      to,
      onProgress,
      onPartial: (draft) => {
        $('result').textContent = draft;
      },
    });
    $('result').textContent = text;
    setStatus('Done');
  } catch (error) {
    // After a crash the next click starts a new one.
    if (error.recoverable === false) translator = undefined;
    setStatus(`${error.code ?? 'ERROR'}: ${error.message}`);
  } finally {
    $('run').disabled = false;
  }
});
