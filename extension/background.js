import { analyze, boundsOnScreen, shareOnDisplays } from './detect.js';

const WINDOW_TYPES = ['normal', 'popup', 'app', 'panel'];
const FILTER = { windowTypes: WINDOW_TYPES };
const STARTUP_GRACE_MS = 15_000;

// The worker can be stopped at any time, so history lives in session storage
// (memory only, cleared when the browser closes). Updates run one at a time.
let queue = Promise.resolve();
function withState(change) {
  const job = queue.then(async () => {
    const { state } = await chrome.storage.session.get('state');
    const current = { order: [], opened: {}, ignored: [], startedAt: 0, ...state };
    const result = await change(current);
    await chrome.storage.session.set({ state: current });
    return result;
  });
  queue = job.catch(() => {});
  return job;
}

function noteFocus(state, id) {
  state.order = [id, ...state.order.filter((x) => x !== id)];
  if (state.opened[id]) state.opened[id].everFocused = true;
}

async function scan() {
  const [windows, displays, groups, platform, incognitoAllowed, state] = await Promise.all([
    chrome.windows.getAll({ populate: true, ...FILTER }),
    chrome.system.display.getInfo(),
    chrome.tabGroups.query({ collapsed: true }),
    chrome.runtime.getPlatformInfo(),
    chrome.extension.isAllowedIncognitoAccess(),
    withState((s) => {
      return structuredClone(s);
    }),
  ]);
  const { results, reliable } = analyze({
    windows,
    displays,
    groups,
    os: platform.os,
    history: state,
  });
  const byId = new Map(results.map((r) => [r.id, r]));
  const list = windows.map((w) => ({
    ...byId.get(w.id),
    ignored: state.ignored.includes(w.id),
    type: w.type,
    incognito: w.incognito,
    tabs: (w.tabs ?? []).map((t) => ({
      id: t.id,
      title: t.title || t.pendingUrl || t.url || 'Untitled',
      url: t.url || t.pendingUrl || '',
      active: t.active,
      audible: Boolean(t.audible),
    })),
  }));
  await showBadge(list.filter((w) => w.level === 'hidden' && !w.ignored).length);
  return { windows: list, reliable, incognitoAllowed };
}

async function showBadge(count) {
  await Promise.all([
    chrome.action.setBadgeText({ text: count ? String(count) : '' }),
    chrome.action.setBadgeBackgroundColor({ color: '#C2341D' }),
    chrome.action.setBadgeTextColor({ color: '#FFFFFF' }),
    chrome.action.setTitle({
      title: count
        ? `${count} hidden ${count === 1 ? 'window' : 'windows'} found`
        : 'No hidden windows found',
    }),
  ]);
}

let timer;
function scanSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => scan().catch(console.error), 250);
}

async function reveal(id) {
  let win = await chrome.windows.get(id);
  if (win.state === 'minimized') {
    await chrome.windows.update(id, { state: 'normal' });
    win = await chrome.windows.get(id);
  }
  const displays = await chrome.system.display.getInfo();
  const tooSmall = win.width < 200 || win.height < 200;
  const misplaced = displays.length > 0 && shareOnDisplays(win, displays) < 0.9;
  if (displays.length && win.state === 'normal' && (tooSmall || misplaced)) {
    const target = displays.find((d) => d.isPrimary) ?? displays[0];
    await chrome.windows.update(id, boundsOnScreen(win, target.workArea));
  }
  await chrome.windows.update(id, { focused: true });
}

const actions = {
  scan: () => scan(),
  reveal: ({ id }) => reveal(id),
  close: ({ id }) => chrome.windows.remove(id),
  showTab: async ({ id, windowId }) => {
    await chrome.tabs.update(id, { active: true });
    await reveal(windowId);
  },
  expand: async ({ id, windowId }) => {
    await chrome.tabGroups.update(id, { collapsed: false });
    await reveal(windowId);
  },
  ignore: ({ id, on }) =>
    withState((s) => {
      s.ignored = s.ignored.filter((x) => x !== id);
      if (on) s.ignored.push(id);
    }),
};

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(actions, message?.type)) return;
  Promise.resolve(actions[message.type](message))
    .then(
      (value) => respond({ value }),
      (error) => respond({ error: error.message }),
    )
    .finally(scanSoon);
  return true;
});

chrome.windows.onCreated.addListener((win) => {
  withState((s) => {
    // Session restore opens many windows without focusing them; that is not suspicious.
    if (Date.now() - s.startedAt > STARTUP_GRACE_MS) s.opened[win.id] = { everFocused: win.focused };
    if (win.focused) noteFocus(s, win.id);
  });
  scanSoon();
}, FILTER);

chrome.windows.onFocusChanged.addListener((id) => {
  if (id !== chrome.windows.WINDOW_ID_NONE) withState((s) => noteFocus(s, id));
  scanSoon();
}, FILTER);

chrome.windows.onRemoved.addListener((id) => {
  withState((s) => {
    s.order = s.order.filter((x) => x !== id);
    s.ignored = s.ignored.filter((x) => x !== id);
    delete s.opened[id];
  });
  scanSoon();
}, FILTER);

chrome.windows.onBoundsChanged.addListener(scanSoon);
chrome.system.display.onDisplayChanged.addListener(scanSoon);
chrome.tabGroups.onUpdated.addListener(scanSoon);

// Minimizing has no event of its own, so re-check once a minute as a fallback.
chrome.alarms.onAlarm.addListener(scanSoon);
chrome.alarms.get('rescan').then((a) => a || chrome.alarms.create('rescan', { periodInMinutes: 1 }));

chrome.runtime.onStartup.addListener(() =>
  withState((s) => {
    s.startedAt = Date.now();
    s.opened = {};
  }),
);

chrome.runtime.onInstalled.addListener(async () => {
  const focused = (await chrome.windows.getAll(FILTER)).find((w) => w.focused);
  if (focused) await withState((s) => noteFocus(s, focused.id));
  scanSoon();
});
