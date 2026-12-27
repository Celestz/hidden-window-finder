import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, area, boundsOnScreen, shareOnDisplays } from '../extension/detect.js';

const display = (left, top, width, height) => ({ bounds: { left, top, width, height } });
const HD = [display(0, 0, 1920, 1080)];
let nextId = 1;
const win = (o = {}) => ({
  id: nextId++, type: 'normal', state: 'normal', focused: false, alwaysOnTop: false,
  left: 100, top: 100, width: 1000, height: 700, tabs: [], ...o,
});
const run = (windows, o = {}) =>
  analyze({ windows, displays: HD, history: { order: [], opened: {} }, ...o });
const codes = (r, i = 0) => r.results[i].reasons.map((x) => x.code);

test('area handles overlapping rectangles without double counting', () => {
  const r = (left, top, right, bottom) => ({ left, top, right, bottom });
  assert.equal(area(r(0, 0, 10, 10), [r(0, 0, 6, 10), r(4, 0, 10, 10)]), 100);
  assert.equal(area(r(0, 0, 10, 10), [r(0, 0, 10, 10)], [r(5, 0, 20, 10)]), 50);
  assert.equal(area(r(0, 0, 10, 10), [r(50, 50, 60, 60)]), 0);
});

test('ordinary focused window is visible', () => {
  assert.equal(run([win({ focused: true })]).results[0].level, 'visible');
});

test('off-screen window is hidden', () => {
  const r = run([win({ left: 5000, top: 5000 })]);
  assert.equal(r.results[0].level, 'hidden');
  assert.deepEqual(codes(r), ['offscreen']);
});

test('window left on an unplugged monitor is hidden; same spot with it connected is fine', () => {
  const w = win({ left: 2200 });
  assert.deepEqual(codes(run([w])), ['offscreen']);
  assert.deepEqual(codes(run([w], { displays: [...HD, display(1920, 0, 1920, 1080)] })), []);
});

test('monitors to the left or above use negative coordinates', () => {
  const displays = [...HD, display(-1440, -300, 1440, 900), display(0, -1080, 1920, 1080)];
  assert.deepEqual(codes(run([win({ left: -1300, top: -200 })], { displays })), []);
  assert.deepEqual(codes(run([win({ left: 100, top: -900 })], { displays })), []);
});

test('window spanning two monitors counts as fully on screen', () => {
  const displays = [...HD, display(1920, 0, 1920, 1080)];
  assert.equal(shareOnDisplays(win({ left: 1420 }), displays), 1);
});

test('mirrored displays do not count twice', () => {
  assert.equal(shareOnDisplays(win({ left: 1420 }), [...HD, ...HD]), 0.5);
});

test('maximized window on Windows overhangs the screen by 8px and is visible', () => {
  const r = run([win({ state: 'maximized', left: -8, top: -8, width: 1936, height: 1048, focused: true })]);
  assert.equal(r.results[0].level, 'visible');
});

test('minimized window with -32000 placeholder bounds is only "minimized"', () => {
  const r = run([win({ state: 'minimized', left: -32000, top: -32000, width: 160, height: 28 })]);
  assert.equal(r.results[0].level, 'check');
  assert.deepEqual(codes(r), ['minimized']);
});

test('window opened minimized and never focused is hidden', () => {
  const w = win({ state: 'minimized' });
  const r = run([w], { history: { order: [], opened: { [w.id]: { everFocused: false } } } });
  assert.deepEqual(codes(r), ['opened-minimized']);
  assert.equal(r.results[0].level, 'hidden');
});

test('tiny window is hidden, but a small always-on-top one is not', () => {
  assert.deepEqual(codes(run([win({ width: 120, height: 150 })])), ['tiny']);
  assert.deepEqual(codes(run([win({ width: 190, height: 150, alwaysOnTop: true })])), []);
});

test('pop-under: popup opened, then its opener refocused on top', () => {
  const main = win({ focused: true, left: 0, top: 0, width: 1920, height: 1040 });
  const pop = win({ type: 'popup', left: 300, top: 200, width: 600, height: 400 });
  const r = run([main, pop], { history: { order: [main.id, pop.id], opened: {} } });
  assert.equal(r.results[0].level, 'visible');
  assert.equal(r.results[1].level, 'hidden');
  assert.deepEqual(codes(r, 1), ['covered']);
});

test('normal window behind another is only worth a look', () => {
  const a = win({ focused: true, left: 0, top: 0, width: 1920, height: 1040 });
  const b = win();
  assert.equal(run([a, b], { history: { order: [a.id, b.id] } }).results[1].level, 'check');
});

test('popup that is in front, or peeking out, is not covered', () => {
  const main = win({ left: 0, top: 0, width: 1000, height: 1000 });
  const pop = win({ type: 'popup', left: 300, top: 200, width: 600, height: 400 });
  assert.deepEqual(codes(run([main, pop], { history: { order: [pop.id, main.id] } }), 1), []);
  const peek = win({ type: 'popup', left: 700, top: 200, width: 600, height: 400 });
  assert.deepEqual(codes(run([main, peek], { history: { order: [main.id, peek.id] } }), 1), []);
});

test('popup jointly covered by two windows is covered', () => {
  const a = win({ left: 0, top: 0, width: 960, height: 1080 });
  const b = win({ left: 960, top: 0, width: 960, height: 1080 });
  const pop = win({ type: 'popup', left: 700, top: 200, width: 600, height: 400 });
  assert.deepEqual(codes(run([a, b, pop], { history: { order: [a.id, b.id, pop.id] } }), 2), ['covered']);
});

test('no focus history: nothing is claimed to be covered', () => {
  const a = win({ left: 0, top: 0, width: 1920, height: 1080 });
  assert.deepEqual(codes(run([a, win({ type: 'popup', width: 500, height: 400 })]), 1), []);
});

test('Wayland: identical 0,0 positions switch position checks off, on Linux only', () => {
  const a = win({ left: 0, top: 0, focused: true });
  const pop = win({ type: 'popup', left: 0, top: 0, width: 500, height: 400 });
  const history = { order: [a.id, pop.id] };
  const linux = run([a, pop], { history, os: 'linux' });
  assert.equal(linux.reliable, false);
  assert.deepEqual(codes(linux, 1), []);
  assert.deepEqual(codes(run([a, pop], { history, os: 'mac' }), 1), ['covered']);
});

test('X11: real positions keep position checks on', () => {
  const r = run([win({ left: 0, top: 0 }), win({ left: 6000 })], { os: 'linux' });
  assert.equal(r.reliable, true);
  assert.deepEqual(codes(r, 1), ['offscreen']);
});

test('collapsed tab group is reported with its tab count', () => {
  const w = win({ focused: true, tabs: [{ groupId: 7 }, { groupId: 7 }, { groupId: -1 }] });
  const r = run([w], { groups: [{ id: 7, windowId: w.id, title: '' }] });
  assert.equal(r.results[0].level, 'check');
  assert.equal(r.results[0].collapsed[0].count, 2);
});

test('missing bounds or displays never throw', () => {
  assert.equal(run([win({ left: undefined, width: undefined })]).results[0].level, 'visible');
  assert.equal(run([win()], { displays: [] }).results[0].level, 'visible');
});

test('rescued window lands fully inside the work area, on any monitor', () => {
  for (const wa of [
    { left: 0, top: 25, width: 1440, height: 875 },
    { left: -1920, top: 0, width: 1920, height: 1040 },
    { left: 0, top: 0, width: 800, height: 600 },
  ]) {
    for (const size of [{ width: 100, height: 100 }, { width: 5000, height: 4000 }]) {
      const b = boundsOnScreen(size, wa);
      assert.ok(b.left >= wa.left && b.top >= wa.top);
      assert.ok(b.left + b.width <= wa.left + wa.width && b.top + b.height <= wa.top + wa.height);
      assert.ok(b.width >= 400 && b.height >= 400);
    }
  }
});
