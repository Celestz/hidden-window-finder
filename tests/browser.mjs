// End-to-end check in an installed Chrome, using a throwaway profile. Windows open briefly.
// Usage: node tests/browser.mjs [screenshot-folder]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from '../scripts/chrome.mjs';

const shots = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = await launch();
const giveUp = setTimeout(async () => {
  console.error('FAIL timed out after 50s');
  await chrome.close();
  process.exit(1);
}, 50_000);

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 6).join('\n     ')}`);
  }
}
async function until(fn, what) {
  let last;
  for (let i = 0; i < 25; i++) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e.message;
    }
    await sleep(150);
  }
  throw new Error(`Never happened: ${typeof what === 'function' ? await what() : what} (last: ${JSON.stringify(last)})`);
}

try {
  const { id: ext } = await chrome.send('Extensions.loadUnpacked', {
    path: fileURLToPath(new URL('../extension', import.meta.url)),
  });
  const targets = async () => (await chrome.send('Target.getTargets')).targetInfos;
  const page = await chrome.attach((await targets()).find((t) => t.type === 'page').targetId);
  // The popup page runs as a tab so it can be driven; it has the same chrome.* access.
  const { targetId } = await chrome.send('Target.createTarget', { url: `chrome-extension://${ext}/popup.html` });
  const ui = await chrome.attach(targetId);
  const js = (code) => chrome.evaluate(ui, `(async () => { ${code} })()`);
  await until(() => js(`return document.querySelectorAll('article').length > 0`), 'popup renders');

  const main = await js(`return (await chrome.windows.getCurrent()).id`);
  await js(`await chrome.windows.update(${main}, {state: 'maximized', focused: true})`);
  const scan = async () =>
    (await js(`return await chrome.runtime.sendMessage({type: 'scan'})`)).value;
  const entry = async (id) => (await scan()).windows.find((w) => w.id === id);
  const has = (id, code) =>
    until(async () => (await entry(id))?.reasons.some((r) => r.code === code), async () => `${id} is ${code}; got ${JSON.stringify(await entry(id))}`);
  const onlyNewWindow = async (open) => {
    const before = new Set((await scan()).windows.map((w) => w.id));
    await open();
    return until(async () => (await scan()).windows.find((w) => !before.has(w.id))?.id, 'new window appears');
  };
  const create = (o) => js(`return (await chrome.windows.create(${JSON.stringify(o)})).id`);
  const refocusMain = () => js(`await chrome.windows.update(${main}, {focused: true})`);
  const say = (type, more) => js(`return await chrome.runtime.sendMessage(${JSON.stringify({ type, ...more })})`);

  const found = {};
  await check('normal window is not flagged', () =>
    until(async () => (await entry(main)).level === 'visible', 'main visible'));

  await check('website pop-under is found', async () => {
    found.under = await onlyNewWindow(() =>
      chrome.evaluate(page, `void window.open('about:blank', 'u', 'popup,width=600,height=400,left=200,top=200')`));
    await refocusMain();
    await has(found.under, 'covered');
  });
  await check('tiny website popup is found', async () => {
    found.tiny = await onlyNewWindow(() =>
      chrome.evaluate(page, `void window.open('about:blank', 't', 'popup,width=100,height=100,left=300,top=300')`));
    await has(found.tiny, 'tiny');
  });
  await check('off-screen window is found', async () => {
    found.off = await create({ url: 'about:blank#off', type: 'popup', width: 700, height: 500 });
    const { targetInfos } = await chrome.send('Target.getTargets');
    const t = targetInfos.find((x) => x.url === 'about:blank#off');
    const { windowId } = await chrome.send('Browser.getWindowForTarget', { targetId: t.targetId });
    await chrome.send('Browser.setWindowBounds', { windowId, bounds: { left: -9000, top: -9000 } });
    await has(found.off, 'offscreen');
  });
  await check('window opened minimized is found', async () => {
    found.min = await create({ url: 'about:blank', state: 'minimized' });
    await has(found.min, 'opened-minimized');
  });
  await check('window you minimized is only "worth a look"', async () => {
    found.mine = await create({ url: 'about:blank', focused: true });
    await until(() => js(`return (await chrome.storage.session.get('state')).state.order.includes(${found.mine})`), 'focus recorded');
    await js(`await chrome.windows.update(${found.mine}, {state: 'minimized'})`);
    await has(found.mine, 'minimized');
    assert.equal((await entry(found.mine)).level, 'check');
  });
  await check('collapsed tab group is found', async () => {
    found.group = await js(`
      const t = await chrome.tabs.create({windowId: ${main}, url: 'about:blank', active: false});
      const g = await chrome.tabs.group({tabIds: [t.id], createProperties: {windowId: ${main}}});
      await chrome.tabGroups.update(g, {collapsed: true, title: 'Research'});
      return g;`);
    await has(main, 'collapsed-group');
  });
  await refocusMain();
  await has(found.tiny, 'covered').catch(() => {});
  await check('badge shows the number of hidden windows', () =>
    until(async () => (await js(`return await chrome.action.getBadgeText({})`)) === '4', 'badge is 4'));

  if (shots) {
    await chrome.send('Page.bringToFront', {}, ui);
    for (const mode of ['light', 'dark']) {
      await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] }, ui);
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 1100, deviceScaleFactor: 1, mobile: false }, ui);
      await js(`document.body.style.maxHeight = 'none'`);
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, ui);
      writeFileSync(`${shots}/${mode}.png`, Buffer.from(data, 'base64'));
    }
    await chrome.send('Emulation.clearDeviceMetricsOverride', {}, ui);
  }

  // The popup redraws once a second, so wait for the button to exist.
  const click = (key) =>
    until(() => js(`const b = document.querySelector('[data-key="${key}"]'); b?.click(); return Boolean(b)`), `button ${key}`);
  await check('Ignore button clears a window from the badge', async () => {
    await click(`ignore-${found.tiny}`);
    await until(async () => (await js(`return await chrome.action.getBadgeText({})`)) === '3', 'badge is 3');
  });
  await check('Close needs a second click, then closes', async () => {
    await click(`close-${found.under}`);
    assert.equal(await js(`return document.querySelector('[data-key="close-${found.under}"]').textContent`), 'Close 1 tab?');
    assert.ok(await entry(found.under));
    await click(`close-${found.under}`);
    await until(async () => !(await entry(found.under)), 'window closed');
  });
  for (const key of ['off', 'tiny', 'min', 'mine']) {
    await check(`Show window rescues: ${key}`, async () => {
      const r = await say('reveal', { id: found[key] });
      assert.equal(r?.error, undefined);
      await until(async () => (await entry(found[key])).level === 'visible', async () => `${key} visible; got ${JSON.stringify(await entry(found[key]))}`);
    });
  }
  await check('Expand opens the collapsed group', async () => {
    await say('expand', { id: found.group, windowId: main });
    assert.equal(await js(`return (await chrome.tabGroups.get(${found.group})).collapsed`), false);
  });
  await check('rescued pop-up now behind other windows is the only one left', async () => {
    const left = (await scan()).windows.filter((w) => w.level === 'hidden' && !w.ignored);
    assert.deepEqual(left.map((w) => [w.id, w.reasons.map((r) => r.code).join()]), [[found.off, 'covered']]);
  });
  await check('badge clears once nothing is hidden', async () => {
    await say('close', { id: found.off });
    await until(async () => (await js(`return await chrome.action.getBadgeText({})`)) === '', 'badge empty');
  });
} catch (e) {
  failed++;
  console.log('FAIL setup:', e.message);
} finally {
  clearTimeout(giveUp);
  await chrome.close();
}
console.log(failed ? `\n${failed} failed` : '\nAll browser checks passed');
process.exit(failed ? 1 : 0);
