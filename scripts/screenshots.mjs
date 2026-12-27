// Captures the README screenshots: the real toolbar popup, over sample sites served locally.
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './chrome.mjs';

const TITLES = {
  'news.example': 'Morning headlines',
  'mail.example': 'Inbox',
  'docs.example': 'Trip plan',
  'ads.example': 'You have won a prize!',
  'track.example': 'Loading…',
  'music.example': 'Focus playlist',
};
const server = createServer((req, res) => {
  const host = req.headers.host.split(':')[0];
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>${TITLES[host] ?? host}</title><h1>${TITLES[host] ?? host}</h1>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) {
  for (let i = 0; i < 40; i++) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`Never happened: ${what}`);
}

const chrome = await launch([
  // Sharper than 1x, while a 1080p screen still fits the popup at its full 600px height.
  '--force-device-scale-factor=1.4',
  `--host-resolver-rules=MAP *.example 127.0.0.1:${server.address().port}`,
  '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
]);
const giveUp = setTimeout(async () => {
  console.error('Timed out');
  await chrome.close();
  process.exit(1);
}, 25_000);

try {
  const { id: ext } = await chrome.send('Extensions.loadUnpacked', {
    path: fileURLToPath(new URL('../extension', import.meta.url)),
  });
  const targets = async () => (await chrome.send('Target.getTargets')).targetInfos;
  const worker = await until(
    async () => (await targets()).find((t) => t.type === 'service_worker' && t.url.includes(ext)),
    'worker starts',
  );
  const sw = await chrome.attach(worker.targetId);
  const js = (code) => chrome.evaluate(sw, `(async () => { ${code} })()`);
  await until(() => js(`return Boolean(globalThis.chrome?.windows)`), 'worker is ready');

  const main = await js(`
    const w = (await chrome.windows.getAll({populate: true}))[0];
    await chrome.tabs.update(w.tabs[0].id, {url: 'http://news.example/'});
    await chrome.tabs.create({windowId: w.id, url: 'http://mail.example/', active: false});
    await chrome.windows.update(w.id, {state: 'maximized', focused: true});
    return w.id;`);
  const pageTarget = await until(
    async () => (await targets()).find((t) => t.url === 'http://news.example/'), 'news loads');
  const page = await chrome.attach(pageTarget.targetId);
  await chrome.evaluate(page, `void window.open('http://ads.example/', 'a', 'popup,width=600,height=400,left=200,top=200')`);
  await until(async () => (await targets()).some((t) => t.url === 'http://ads.example/'), 'ad opens');

  const off = await js(`return (await chrome.windows.create({url: 'http://track.example/', type: 'popup', width: 700, height: 500})).id`);
  const offTarget = await until(
    async () => (await targets()).find((t) => t.url === 'http://track.example/'), 'tracker loads');
  const { windowId } = await chrome.send('Browser.getWindowForTarget', { targetId: offTarget.targetId });
  await chrome.send('Browser.setWindowBounds', { windowId, bounds: { left: -9000, top: -9000 } });

  const mine = await js(`return (await chrome.windows.create({url: 'http://music.example/', focused: true})).id`);
  await until(() => js(`return (await chrome.storage.session.get('state')).state.order.includes(${mine})`), 'focus noted');
  await js(`await chrome.windows.update(${mine}, {state: 'minimized'})`);

  async function shoot(name, { mode, before }) {
    await js(`await chrome.windows.update(${main}, {focused: true})`);
    await sleep(600);
    await js(`await chrome.action.openPopup({windowId: ${main}})`);
    const popup = await until(async () => (await targets()).find((t) => t.url.endsWith('/popup.html')), 'popup opens');
    const s = await chrome.attach(popup.targetId);
    await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] }, s);
    await until(() => chrome.evaluate(s, `document.querySelectorAll('article').length > 0`), 'popup renders');
    if (before) await chrome.evaluate(s, before);
    await sleep(400);
    const size = await chrome.evaluate(s, `({width: innerWidth, height: innerHeight})`);
    const layout = await chrome.evaluate(s, `(() => {
      const d = document.documentElement, b = document.body;
      return {html: [d.clientWidth, d.scrollWidth, d.clientHeight, d.scrollHeight],
              body: [b.clientWidth, b.scrollWidth, b.clientHeight, b.scrollHeight]};
    })()`);
    const { data } = await chrome.send('Page.captureScreenshot',
      { format: 'png' }, s);
    writeFileSync(new URL(`../docs/${name}.png`, import.meta.url), Buffer.from(data, 'base64'));
    console.log(name, size, JSON.stringify(layout), 'badge:', await js(`return await chrome.action.getBadgeText({})`));
    await chrome.evaluate(s, `window.close()`).catch(() => {});
    await until(async () => !(await targets()).some((t) => t.url.endsWith('/popup.html')), 'popup closes');
  }

  await shoot('found-light', { mode: 'light' });
  await shoot('found-dark', { mode: 'dark' });
  await shoot('close-light', { mode: 'light', before: `document.querySelector('[data-key^="close-"]').click()` });
  await js(`for (const w of await chrome.windows.getAll()) if (w.id !== ${main}) await chrome.windows.remove(w.id)`);
  await until(() => js(`return (await chrome.action.getBadgeText({})) === ''`), 'badge clears');
  await shoot('clear-light', { mode: 'light' });
  await shoot('clear-dark', { mode: 'dark' });
} finally {
  clearTimeout(giveUp);
  await chrome.close();
  server.close();
}
