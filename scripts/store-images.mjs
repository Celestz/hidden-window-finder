// Store listing images: 1280x800 screenshots and the 440x280 promo tile, built from docs/*.png.
import { readFileSync, writeFileSync } from 'node:fs';
import { launch } from './chrome.mjs';

const img = (path) =>
  `data:image/png;base64,${readFileSync(new URL(`../${path}`, import.meta.url)).toString('base64')}`;
const shot = (file, title, text, dark) => `<style>
  body{margin:0;width:1280px;height:800px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;padding:0 96px;
    font-family:system-ui,sans-serif;background:${dark ? '#10233d' : '#dfe9f6'};color:${dark ? '#fff' : '#10233d'}}
  div{width:500px} h1{margin:0 0 20px;font-size:52px;line-height:1.12;letter-spacing:-.02em;text-wrap:balance} p{margin:0;font-size:24px;line-height:1.45}
  img{width:470px;border-radius:10px;box-shadow:0 12px 40px #0b1a2e40}</style>
  <div><h1>${title}</h1><p>${text}</p></div><img src="${img(`docs/${file}.png`)}">`;
const pages = {
  'screenshot-1': [1280, 800, shot('found-light', 'See the windows you can’t see', 'Pop-ups behind other windows, windows off every screen, and more.')],
  'screenshot-2': [1280, 800, shot('close-light', 'Bring them back, or close them', 'Closing takes a second click, so nothing goes by accident.')],
  'screenshot-3': [1280, 800, shot('found-dark', 'Know why each one was flagged', 'Every open window is listed. Nothing leaves your browser.', true)],
  'promo-440x280': [440, 280, `<style>body{margin:0;width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:#dfe9f6;color:#10233d;font:650 30px system-ui,sans-serif;letter-spacing:-.01em}img{width:140px;margin-bottom:4px}</style>
    <img src="${img('extension/icons/128.png')}">Hidden Window Finder`],
};

const chrome = await launch(['--headless=new']);
try {
  const { targetInfos } = await chrome.send('Target.getTargets');
  const s = await chrome.attach(targetInfos.find((t) => t.type === 'page').targetId);
  for (const [name, [width, height, html]] of Object.entries(pages)) {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, s);
    await chrome.evaluate(s, `(async () => { document.body.innerHTML = ${JSON.stringify(html)};
      await Promise.all([...document.images].map((i) => i.decode())); })()`);
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, s);
    writeFileSync(new URL(`../store/${name}.png`, import.meta.url), Buffer.from(data, 'base64'));
  }
} finally {
  await chrome.close();
}
