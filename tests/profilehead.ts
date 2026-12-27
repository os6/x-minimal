// Offline check of the release build: bun run build && bun tests/profilehead.ts
// Set CHROMIUM_EXECUTABLE to use a locally installed Chromium.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const ext = resolve(import.meta.dir, '../.output/chrome-mv3');
const ctx = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const fixture = `<!doctype html><html data-app-env="prod"><meta charset="utf-8">
<style>
  body { margin:0 } main { margin:auto }
  .sticky { position:sticky; background:#eee; z-index:20; height:50px; top:53px }
  .top-0 { top:0; height:53px; z-index:30; display:flex; align-items:center }
  .flex-1 { flex:1 } .actions { flex:none }
  .profile { height:500px } .profile img { width:80px }
  [role=tablist] { display:flex } .divider { border-bottom:1px solid red }
</style><body><main>
<div class="sticky top-0">
  <button aria-label="返回"><svg width="16" height="16"></svg></button>
  <div class="flex-1"><div><span><div dir="auto">Same Name</div></span></div><div class="text-subtext2">32 posts</div></div>
  <span class="actions"><button aria-label="关注 @Owner">关注</button></span>
</div>
<div class="profile [--profile-avatar-size:104px]">
  <a href="/Owner/photo"><img alt="@Owner" src="https://pbs.twimg.com/a.jpg"></a>
  <h1>Same Name</h1><span dir="ltr">@Owner</span>
</div>
<div class="sticky" data-orientation="horizontal"><div class="divider"></div></div>
<section style="height:3000px"><button style="margin-top:500px">Follow @Suggested</button></section>
</main></body></html>`;

try {
  await ctx.route('**/*', (r) => r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: fixture })
    : r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>' }));
  await ctx.addCookies([{ name: 'twid', value: 'fixture', url: 'https://x.com/' }]);
  const p = ctx.pages()[0]!;
  p.setDefaultTimeout(5000);
  await p.goto('https://x.com/owner');
  const bar = p.locator('.top-0');
  const back = bar.locator('[aria-label="返回"]');
  const follow = bar.locator('.actions button');
  const name = bar.locator('.flex-1');
  const handle = () => name.evaluate((n) => getComputedStyle(n, '::after').content);
  await p.waitForSelector('[data-rx-phandle="@Owner"]');
  assert.equal(await handle(), '"@Owner"');
  assert.doesNotMatch(await bar.innerText(), /32 posts/);
  assert.equal(await back.evaluate((b) => b.getBoundingClientRect().width), 40);
  await p.locator('.divider').evaluate((el) => el.innerHTML = '<div role="tablist"><button role="tab">Posts</button></div>');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.divider')!).borderBottomColor === 'rgba(0, 0, 0, 0)');
  for (const [width, y, dir] of [[1024, 1050, 'down'], [360, 970, 'up']] as const) {
    await p.setViewportSize({ width, height: 760 });
    await p.evaluate((y) => scrollTo(0, y), y);
    await p.waitForFunction((d) => document.documentElement.dataset.rxScroll === d, dir);
    await p.waitForTimeout(300); // Let the old header's 240ms slide finish.
    const top = (await bar.boundingBox())!;
    const tabs = (await p.locator('[data-orientation]').boundingBox())!;
    assert.equal(top.y, 0);
    assert.equal(top.y + top.height, tabs.y);
    assert.ok(await bar.evaluate((h) => h.contains(document.elementFromPoint(innerWidth / 2, 20))));
    await follow.click({ trial: true });
    await back.click({ trial: true });
  }

  // Same display name, reused DOM, new photo and a late follow button.
  await p.evaluate(() => history.pushState({}, '', '/Other'));
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.actions button')!).visibility === 'hidden');
  await p.evaluate(() => {
    document.querySelector('.profile a')!.setAttribute('href', '/Other/photo');
    document.querySelector('img')!.alt = '@Other';
  });
  await p.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
  assert.equal(await handle(), 'none');
  assert.equal(await back.evaluate((el) => getComputedStyle(el).backgroundImage), 'none');
  await p.evaluate(() => {
    document.querySelector('img')!.src = 'https://pbs.twimg.com/b.jpg';
    document.querySelector('.profile span')!.textContent = '@Other';
  });
  await p.waitForSelector('[data-rx-phandle="@Other"]');
  assert.equal(await follow.isVisible(), false);
  await follow.evaluate((el) => el.setAttribute('aria-label', 'Follow @Other'));
  await follow.click({ trial: true });
  await p.locator('img').evaluate((el) => el.setAttribute('src', 'https://pbs.twimg.com/c.jpg'));
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.top-0 button')!).backgroundImage.includes('c.jpg'));

  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
  const enable = (enabled: boolean) => sw.evaluate(async (enabled) => {
    const key = 'rx:settings';
    const old = await chrome.storage.local.get(key);
    await chrome.storage.local.set({ [key]: { ...old[key], v: 10, enabled } });
  }, enabled);
  await enable(false);
  await p.waitForSelector('[data-rx-phead]', { state: 'detached' });
  assert.equal(await handle(), 'none');
  assert.match(await bar.innerText(), /32 posts/);
  assert.equal(await bar.evaluate((el) => el.style.getPropertyValue('--rx-pavatar')), '');
  await enable(true);
  await p.waitForSelector('[data-rx-phandle="@Other"]');
  await p.evaluate(() => history.pushState({}, '', '/Other/status/123'));
  await p.waitForSelector('[data-rx-phead]', { state: 'detached' });
  await p.evaluate(() => scrollBy(0, 200));
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.top-0')!).opacity === '0');
  console.log('profilehead: ok');
} finally {
  await ctx.close();
}
