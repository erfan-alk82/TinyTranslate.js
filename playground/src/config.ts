export const REPOSITORY = 'https://github.com/erfan-alk82/TinyTranslate.js';
export const NPM_PAGE = 'https://www.npmjs.com/package/tinytranslate.js';

/** Set VITE_MANIFEST_URL to serve the models from your own host. */
const MANIFEST_URL: string | undefined = import.meta.env.VITE_MANIFEST_URL || undefined;
export const MODEL_SOURCE = MANIFEST_URL ? { manifestUrl: MANIFEST_URL } : {};
