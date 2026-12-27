import { writeFileSync } from 'node:fs';
import { launch } from './chrome.mjs';

// A dashed window behind a solid one. The 16px version drops detail to stay legible.
// The Chrome Web Store wants 96px of artwork centred in the 128px icon.
const svg = (small, view = '0 0 32 32') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" width="100%" height="100%">
  <rect x="${small ? 2 : 2.5}" y="${small ? 2 : 3.5}" width="20" height="17" rx="3" fill="#FFE3DC" stroke="#C2341D"
    stroke-width="${small ? 4 : 2.5}" ${small ? '' : 'stroke-dasharray="4.2 2.6"'}/>
  <rect x="10" y="12" width="20" height="17" rx="3" fill="#1558B0"/>
  <rect x="13" y="${small ? 18 : 17.5}" width="14" height="${small ? 8 : 8.5}" rx="1" fill="#FFFFFF"/>
</svg>`;

const chrome = await launch(['--headless=new']);
try {
  const { targetInfos } = await chrome.send('Target.getTargets');
  const s = await chrome.attach(targetInfos.find((t) => t.type === 'page').targetId);
  await chrome.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, s);
  for (const size of [16, 32, 48, 128]) {
    await chrome.send('Emulation.setDeviceMetricsOverride',
      { width: size, height: size, deviceScaleFactor: 1, mobile: false }, s);
    await chrome.evaluate(s,
      `document.documentElement.style.cssText='margin:0;overflow:hidden';document.body.style.cssText='margin:0;width:${size}px;height:${size}px;line-height:0';document.body.innerHTML=${JSON.stringify(svg(size === 16, size === 128 ? '-5.33 -5.33 42.67 42.67' : undefined))}`);
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, s);
    writeFileSync(new URL(`../extension/icons/${size}.png`, import.meta.url), Buffer.from(data, 'base64'));
  }
} finally {
  await chrome.close();
}
