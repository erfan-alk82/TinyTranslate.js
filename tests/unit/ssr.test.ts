import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, test } from 'vitest';

test('importing and rendering on a server touches no browser API', async () => {
  const { getCapabilities } = await import('../../src/index.js');
  const { useTinyTranslate } = await import('../../src/react/index.js');
  const Component = () =>
    createElement('p', null, useTinyTranslate({ from: 'en', to: 'fa' }).status);
  expect(renderToString(createElement(Component))).toBe('<p>idle</p>');
  expect(getCapabilities()).toMatchObject({ supported: false, worker: false });
});
