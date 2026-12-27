// Pure detection logic: no chrome.* calls, so it can be unit tested for any OS.

export const LIMITS = {
  offscreen: 0.1, // less than this share on a display: hidden
  partly: 0.4, // less than this share on a display: worth a look
  tinySide: 200, // px, either side
  uncovered: 0.05, // share still showing when a window counts as covered
};

const rectOf = (o) => ({
  left: o.left,
  top: o.top,
  right: o.left + o.width,
  bottom: o.top + o.height,
});

const hasBounds = (w) =>
  [w.left, w.top, w.width, w.height].every(Number.isFinite) && w.width > 0 && w.height > 0;

/** Area of `target` that is inside any of `inside` and outside all of `outside`. */
export function area(target, inside, outside = []) {
  const all = [target, ...inside, ...outside];
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const cuts = (a, b) =>
    [...new Set(all.flatMap((r) => [r[a], r[b]]).map((v) => clamp(v, target[a], target[b])))].sort(
      (x, y) => x - y,
    );
  const xs = cuts('left', 'right');
  const ys = cuts('top', 'bottom');
  const has = (r, x, y) => x > r.left && x < r.right && y > r.top && y < r.bottom;
  let sum = 0;
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < ys.length; j++) {
      const x = (xs[i - 1] + xs[i]) / 2;
      const y = (ys[j - 1] + ys[j]) / 2;
      if (inside.some((r) => has(r, x, y)) && !outside.some((r) => has(r, x, y))) {
        sum += (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1]);
      }
    }
  }
  return sum;
}

/** Share (0 to 1) of a window that falls on any connected display. */
export function shareOnDisplays(win, displays) {
  return area(rectOf(win), displays.map((d) => rectOf(d.bounds))) / (win.width * win.height);
}

/**
 * Linux under Wayland does not tell apps where their windows are, so Chrome
 * reports the same origin for all of them. Position checks would then be noise.
 */
export function positionsReliable(windows, os) {
  if (os !== 'linux') return true;
  const placed = windows.filter((w) => w.state !== 'minimized' && hasBounds(w));
  return placed.length < 2 || placed.some((w) => w.left !== 0 || w.top !== 0);
}

/**
 * @param windows  chrome.windows.getAll({populate: true}) result
 * @param displays chrome.system.display.getInfo() result
 * @param history  {order: windowIds, most recently focused first; opened: {id: {everFocused}}}
 * @param groups   chrome.tabGroups.query({collapsed: true}) result
 * @param os       chrome.runtime.getPlatformInfo().os
 */
export function analyze({ windows, displays, history, groups = [], os = '' }) {
  const { order = [], opened = {} } = history ?? {};
  const reliable = positionsReliable(windows, os);
  const screens = displays.map((d) => rectOf(d.bounds));
  const rank = (id) => {
    const i = order.indexOf(id);
    return i === -1 ? Infinity : i;
  };

  const results = windows.map((win) => {
    const reasons = [];
    const add = (level, code, text) => reasons.push({ level, code, text });
    const minimized = win.state === 'minimized';

    if (minimized) {
      // Minimized windows report placeholder bounds (-32000 on Windows), so stop here.
      if (opened[win.id]?.everFocused === false) {
        add('hidden', 'opened-minimized', 'Opened minimized and never shown to you');
      } else {
        add('check', 'minimized', 'Minimized');
      }
    } else if (hasBounds(win)) {
      if (!win.alwaysOnTop && (win.width < LIMITS.tinySide || win.height < LIMITS.tinySide)) {
        add('hidden', 'tiny', `Very small (${win.width} × ${win.height} pixels)`);
      }

      if (reliable && screens.length) {
        const share = shareOnDisplays(win, displays);
        if (share < LIMITS.offscreen) {
          add('hidden', 'offscreen', share === 0 ? 'Outside every screen' : 'Almost entirely off screen');
        } else {
          if (share < LIMITS.partly) add('check', 'partly-offscreen', 'Mostly off screen');

          // Chrome exposes no stacking order, so "focused more recently" stands in for "in front".
          const inFront = windows.filter(
            (o) =>
              o.id !== win.id &&
              o.state !== 'minimized' &&
              o.state !== 'fullscreen' && // has its own Space on macOS
              hasBounds(o) &&
              rank(o.id) < rank(win.id),
          );
          if (!win.focused && !win.alwaysOnTop && win.state !== 'fullscreen' && inFront.length) {
            const rect = rectOf(win);
            const onScreen = area(rect, screens);
            const showing = area(rect, screens, inFront.map(rectOf));
            if (showing / onScreen <= LIMITS.uncovered) {
              add(
                win.type === 'popup' ? 'hidden' : 'check',
                'covered',
                win.type === 'popup' ? 'Pop-up behind another window' : 'Behind another window',
              );
            }
          }
        }
      }
    }

    const collapsed = groups
      .filter((g) => g.windowId === win.id)
      .map((g) => ({
        id: g.id,
        title: g.title || 'Unnamed group',
        count: (win.tabs ?? []).filter((t) => t.groupId === g.id).length,
      }));
    if (collapsed.length) {
      const n = collapsed.reduce((s, g) => s + g.count, 0);
      add('check', 'collapsed-group', `${n} ${n === 1 ? 'tab' : 'tabs'} in a collapsed group`);
    }

    const level = reasons.some((r) => r.level === 'hidden')
      ? 'hidden'
      : reasons.length
        ? 'check'
        : 'visible';
    return { id: win.id, level, reasons, collapsed };
  });

  return { results, reliable };
}

/** Bounds that put a window fully on the given work area at a usable size. */
export function boundsOnScreen(win, workArea) {
  const fit = (size, min, max) => Math.round(Math.min(size >= LIMITS.tinySide * 2 ? size : min, max));
  const width = fit(win.width, 900, workArea.width * 0.9);
  const height = fit(win.height, 650, workArea.height * 0.9);
  return {
    left: Math.round(workArea.left + (workArea.width - width) / 2),
    top: Math.round(workArea.top + (workArea.height - height) / 2),
    width,
    height,
  };
}
