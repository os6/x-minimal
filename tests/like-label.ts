import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dir, '..');
const temp = mkdtempSync(join(tmpdir(), 'x-minimal-like-label-'));
const bundlePath = join(temp, 'like-label.js');
const built = spawnSync(
  'bun',
  [
    'build',
    resolve(root, 'entrypoints/x.content/like-label.ts'),
    '--target',
    'browser',
    '--format=iife',
    '--global-name=LikeLabel',
    `--outfile=${bundlePath}`,
  ],
  { cwd: root, encoding: 'utf8' },
);

assert.equal(built.status, 0, built.stderr);
let bundle = readFileSync(bundlePath, 'utf8');
const bundleEnd = bundle.lastIndexOf('})();');
assert.notEqual(bundleEnd, -1, 'test bundle should end in an IIFE');
bundle = `${bundle.slice(0, bundleEnd)}window.LikeLabel = exports_like_label;\n${bundle.slice(bundleEnd)}`;

const executablePath =
  process.env.CHROME_BIN ??
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : { channel: 'chromium' as const }),
});

try {
  const page = await browser.newPage();

  async function load(variant: 'classic' | 'next', reducedMotion = false) {
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
    const button =
      variant === 'classic'
        ? `<button data-testid="like" aria-pressed="false"><div class="action-row"><span class="icon"></span><span data-testid="app-text-transition-container">158</span></div></button>`
        : `<div data-engagement-action="like"><button class="x-engagement-button" aria-pressed="false"><span class="x-engagement-pill"><span class="tabular-nums">158</span></span></button></div>`;
    await page.setContent(`<!doctype html>
      <html data-rx data-rx-ready data-rx-app="${variant}">
        <body><article><div role="group">${button}</div></article></body>
      </html>`);
    await page.addStyleTag({ path: resolve(root, 'entrypoints/x.content/base.css') });
    await page.addStyleTag({ path: resolve(root, 'entrypoints/x.content/classic.css') });
    await page.addStyleTag({ path: resolve(root, 'entrypoints/x.content/next.css') });
    await page.addStyleTag({
      content: `
        body { background: #000; color: #eee; }
        button { border: 0; padding: 0; background: transparent; color: inherit; }
        .action-row { display: flex; align-items: baseline; font: 13px/20px system-ui, sans-serif; }
        .action-row::before, .action-row::after, .x-engagement-pill::before { display: inline-block; }
        .x-engagement-pill { --rx-label: 'like'; }
        [data-engagement-action='like'] [aria-pressed='true'] .x-engagement-pill { --rx-label: 'liked'; }
      `,
    });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => {
      (window as typeof window & { LikeLabel: { installLikeLabelMotion: (enabled: () => boolean) => void } }).LikeLabel
        .installLikeLabelMotion(() => true);
      const button = document.querySelector('button')!;
      button.addEventListener('click', () => {
        const liked = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(liked));
        if (button.hasAttribute('data-testid')) button.setAttribute('data-testid', liked ? 'unlike' : 'like');
        const count = button.querySelector('[data-testid="app-text-transition-container"], .tabular-nums')!;
        count.textContent = liked ? '159' : '158';
      });
    });
  }

  for (const variant of ['classic', 'next'] as const) {
    await load(variant);
    await page.locator('button').click();
    await page.waitForFunction(() => document.querySelector('[role="group"]')?.hasAttribute('data-rx-like-motion'));
    await page.waitForTimeout(12);
    const during = await page.evaluate((currentVariant) => {
      const button = document.querySelector('button')!;
      const group = button.closest('[role="group"]')!;
      const host = currentVariant === 'classic' ? button.firstElementChild! : button.querySelector('.x-engagement-pill')!;
      const pseudo = currentVariant === 'next' || button.getAttribute('data-testid') === 'like' ? '::before' : '::after';
      return {
        content: getComputedStyle(host, pseudo).content,
        animation: getComputedStyle(host, pseudo).animationName,
        duration: getComputedStyle(host, pseudo).animationDuration,
        transform: getComputedStyle(host, pseudo).transform,
        count: button.querySelector('[data-testid="app-text-transition-container"], .tabular-nums')?.textContent,
        flowCount: button.querySelectorAll('.rx-number-flow').length,
        targetClass: button.querySelectorAll('.rx-number-flow-target').length,
      };
    }, variant);
    assert.ok(during.content.includes('liked'), `${variant}: animate the liked label`);
    assert.equal(during.animation, 'rx-like-word-confirm', `${variant}: confirm the label without bouncing`);
    assert.equal(during.duration, '0.12s');
    assert.equal(during.transform, 'none', `${variant}: do not move the label`);
    assert.equal(during.count, '159', `${variant}: leave the count in X's native text`);
    assert.equal(during.flowCount, 0, `${variant}: do not add a custom number flow`);
    assert.equal(during.targetClass, 0, `${variant}: do not mark the native count`);
    await page.waitForTimeout(280);
    assert.equal(await page.locator('[role="group"]').getAttribute('data-rx-like-motion'), null);
    console.log(`${variant}: opacity-only label confirmation; native count remains untouched`);
  }

  await load('classic');
  await page.locator('button').click();
  const likeDotAnimation = await page.locator('button').evaluate((button) => {
    button.closest('[role="group"]')!.setAttribute('data-rx-popnow', '');
    return getComputedStyle(button.firstElementChild!, '::before').animationName;
  });
  assert.equal(likeDotAnimation, 'none', 'do not pop the like dot');

  await load('classic');
  await page.locator('button').hover();
  await page.mouse.down();
  const pressTransform = await page.locator('button').evaluate((button) => getComputedStyle(button).transform);
  await page.mouse.up();
  assert.equal(pressTransform, 'none', 'keep the like button still; only its label moves');
  await page.waitForTimeout(260);
  console.log('press feedback: no whole-button scale');

  await load('classic');
  for (let toggle = 0; toggle < 3; toggle++) {
    await page.locator('button').click();
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(260);
  assert.equal(await page.locator('[role="group"]').getAttribute('data-rx-like-motion'), null);
  assert.equal(await page.locator('button').getAttribute('data-testid'), 'unlike');
  assert.equal(await page.locator('[data-testid="app-text-transition-container"]').textContent(), '159');
  console.log('rapid toggles: label motion clears and native count settles');

  await load('classic', true);
  await page.locator('button').click();
  await page.waitForTimeout(40);
  assert.equal(await page.locator('[role="group"]').getAttribute('data-rx-like-motion'), null);
  assert.equal(
    await page.locator('button').evaluate((button) => getComputedStyle(button.firstElementChild!, '::before').animationName),
    'none',
  );
  assert.equal(await page.locator('[data-testid="app-text-transition-container"]').textContent(), '159');
  console.log('reduced motion: no label movement; native count updates');
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
