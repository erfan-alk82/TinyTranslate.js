import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';
const MANIFEST = '/TinyTranslate.js/models/manifest.json';
const HELLO = /سلام/;
const messageIn = (page: Page, language: string) => page.getByLabel(`Message in ${language}`);
const lastBubble = (page: Page) =>
  page.getByRole('list', { name: 'Chat', exact: true }).locator('.bubble').last();

async function say(page: Page, language: string, text: string) {
  await messageIn(page, language).fill(text);
  await messageIn(page, language).press('Enter');
}

/** Everything the page asked for outside its own origin, and every request with a body. */
function watchNetwork(page: Page) {
  const suspicious: string[] = [];
  page.context().on('request', (request) => {
    const url = new URL(request.url());
    const isLocal = ['blob:', 'data:'].includes(url.protocol) || url.origin === ORIGIN;
    if (!isLocal || request.method() !== 'GET')
      suspicious.push(`${request.method()} ${request.url()}`);
  });
  return suspicious;
}

test('translates a chat in both directions and sends nothing anywhere', async ({ page }) => {
  const suspicious = watchNetwork(page);
  await page.goto('./');
  await expect(page.getByRole('list', { name: 'Example chat' })).toContainText('lemon cake');
  await expect(page.getByText(/Needs 61\.\d MB, once/)).toBeVisible();
  await say(page, 'English', 'Hello! How are you today?');
  await expect(lastBubble(page)).toHaveAttribute('data-state', 'done');
  await expect(lastBubble(page).locator('.read p')).toHaveText(HELLO);
  await expect(lastBubble(page).locator('.read p')).toHaveCSS('direction', 'rtl');
  await say(page, 'Persian', 'فردا به تهران می‌روم.');
  await expect(lastBubble(page).locator('.read p')).toContainText('Tehran');
  await expect(page.getByText('Ready, also offline')).toBeVisible();
  expect(suspicious).toEqual([]);
});

test('translates messages in the order they were sent', async ({ page }) => {
  await page.goto('./');
  await say(page, 'English', 'Hello, my friend!');
  await say(page, 'English', 'Goodbye, my friend!');
  await expect(lastBubble(page)).toHaveAttribute('data-state', 'waiting');
  await expect(lastBubble(page)).toHaveAttribute('data-state', 'done');
  await expect(page.locator('.bubble').first().locator('.read p')).toHaveText(HELLO);
});

test('translates formatted text while typing, and never runs what is in it', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Download now' }).click();
  await expect(page.getByText('Saved on this device').first()).toBeVisible();
  await page.getByRole('button', { name: 'Longer text' }).click();
  await page.getByLabel('Text has HTML formatting').check();
  await page
    .getByLabel('Text in English')
    .fill(
      '<constructor>The museum</constructor> is <b>closed on Mondays</b>. <img src=x onerror="window.hacked=1"><script>window.hacked=1</script><a href="javascript:window.hacked=1">Read more</a> <a href="https://example.com/a">on our website</a>.',
    );
  await expect(page.getByRole('button', { name: 'Copy HTML' })).toBeVisible();
  const output = page.locator('.output');
  await expect(output.locator('b')).toHaveText(/دوشنبه/);
  await expect(output.locator('a')).toHaveCount(1);
  await expect(output.locator('a')).toHaveAttribute('href', 'https://example.com/a');
  await expect(output.locator('img, script')).toHaveCount(0);
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
});

test('works offline after the download @chromium', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Download now' }).click();
  await expect(page.getByText('Saved on this device').first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  // This build reads its manifest from the server; the published one has it built in.
  const manifest = await (await page.request.get('./models/manifest.json')).json();
  await context.route('**/models/manifest.json', (route) => route.fulfill({ json: manifest }));
  await context.setOffline(true);
  await page.reload();
  await say(page, 'English', 'Hello!');
  await expect(lastBubble(page).locator('.read p')).toHaveText(HELLO);
});

test('fits a phone, remembers the languages and swaps them @chromium', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');
  await expect(page.getByLabel('You write')).toHaveValue('en');
  await expect(page.getByLabel('They write')).toHaveValue('fa');
  await page.getByRole('button', { name: 'Swap' }).click();
  await page.reload();
  await expect(page.getByLabel('You write')).toHaveValue('fa');
  // Choosing the other side's language swaps too.
  await page.getByLabel('You write').selectOption('en');
  await expect(page.getByLabel('They write')).toHaveValue('fa');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test.describe('without a service worker, which would hide requests from the test', () => {
  test.use({ serviceWorkers: 'block' });

  test('explains a failed download and tries again', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByText(/Needs .* MB/)).toBeVisible();
    // Sends the worker to files the server does not have. Its own requests cannot be intercepted reliably.
    await page.route('**/manifest.json', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), baseUrl: 'missing/' } });
    });
    await say(page, 'English', 'Hello!');
    await expect(page.getByRole('alert')).toContainText('MODEL_DOWNLOAD_FAILED');
    await page.unroute('**/manifest.json');
    await lastBubble(page).getByRole('button', { name: 'Translate' }).click();
    await expect(lastBubble(page).locator('.read p')).toHaveText(HELLO);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('continues an interrupted download', async ({ page }, { project, retry }) => {
  await page.goto('/examples/vanilla/index.html');
  const directory = `/TinyTranslate.js/flaky/${project.name}-${retry}/`;
  const result = await page.evaluate(async (path) => {
    const url = '/dist/index.js';
    const library = (await import(url)) as typeof import('../../src/index.js');
    const pair = { from: 'en', to: 'fa', manifestUrl: `${path}manifest.json` };
    // Private windows of WebKit drop a cache nobody has open.
    const openCache = await caches.open('tinytranslate-js-models-v1');
    await library.downloadModel(pair);
    const files = (await openCache.keys()).length;
    return { files, size: await library.getDownloadSize(pair) };
  }, directory);
  expect(result).toEqual({ files: 5, size: { total: expect.any(Number), remaining: 0 } });
  // The three files over 5 MB broke off once, and the second request asked only for the rest.
  const requests: (string | null)[][] = await (
    await page.request.get(`${directory}requests`)
  ).json();
  const repeated = requests.filter(({ length }) => length > 1);
  expect(repeated).toHaveLength(3);
  for (const ranges of repeated)
    expect(ranges).toEqual([null, expect.stringMatching(/^bytes=\d{7}-$/)]);
});

const withLocalModels = (page: Page, path: string) =>
  page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<body>', `<body data-manifest="${MANIFEST}">`);
    await route.fulfill({ response, body });
  });

test('works without a bundler', async ({ page }) => {
  await withLocalModels(page, '/examples/vanilla/index.html');
  await page.goto('/examples/vanilla/index.html');
  await page.getByRole('button', { name: 'Translate' }).click();
  await expect(page.locator('#status')).toHaveText('Done');
  await expect(page.locator('#result')).toHaveText(HELLO);
});

test('works as a Telegram Mini App, in the language of the user', async ({ page }) => {
  await withLocalModels(page, '/examples/telegram-mini-app/index.html');
  // MOCK: stands in for Telegram's script and its button outside the page.
  await page.route('https://telegram.org/js/telegram-web-app.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `const none = () => {};
        window.Telegram = { WebApp: {
          ready: none,
          initDataUnsafe: { user: { language_code: 'fa' } },
          MainButton: { showProgress: none, hideProgress: none, show: none, hide: none,
            setText: (text) => { window.buttonText = text; },
            onClick: (run) => { window.pressButton = run; } },
        } };`,
    }),
  );
  await page.goto('/examples/telegram-mini-app/index.html');
  await page.waitForFunction(() => 'pressButton' in window);
  expect(await page.evaluate(() => (window as unknown as { buttonText: string }).buttonText)).toBe(
    'Download the translator (47 MB)',
  );
  await page.locator('#text').fill('Hello!');
  await page.evaluate(() => (window as unknown as { pressButton: () => void }).pressButton());
  await expect(page.locator('#result')).toHaveText(HELLO);
});
