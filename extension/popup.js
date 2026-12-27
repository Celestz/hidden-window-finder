const $ = (id) => document.getElementById(id);
const open = new Set(); // windows whose tab list is expanded
let confirming = null; // window id waiting for a second click on Close
let lastShown = '';
let latest;

// Page titles are untrusted, so everything is written with textContent.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function siteOf(url) {
  try {
    const u = new URL(url);
    return u.host || u.href;
  } catch {
    return url;
  }
}

async function send(message) {
  const reply = await chrome.runtime.sendMessage(message);
  if (reply?.error) throw new Error(reply.error);
  return reply?.value;
}

async function act(message) {
  try {
    await send(message);
    await refresh();
  } catch (error) {
    $('detail').textContent = `That didn't work: ${error.message}`;
    $('detail').className = 'error';
  }
}

function button(label, key, onclick, className = '') {
  const b = el('button', { type: 'button', textContent: label, className, onclick });
  b.dataset.key = key;
  return b;
}

function card(win) {
  const main = win.tabs.find((t) => t.active) ?? win.tabs[0];
  const name = main?.title ?? 'Window with no tabs';
  const facts = [
    main && siteOf(main.url),
    win.incognito && 'Incognito',
    win.tabs.some((t) => t.audible) && 'Playing sound',
  ].filter(Boolean);

  const buttons = el('div', { className: 'buttons' });
  buttons.append(
    button('Show window', `show-${win.id}`, () => act({ type: 'reveal', id: win.id }),
      win.level === 'hidden' && !win.ignored ? 'primary' : ''),
  );
  for (const g of win.collapsed) {
    buttons.append(
      button(`Expand ${g.title}`, `group-${g.id}`, () =>
        act({ type: 'expand', id: g.id, windowId: win.id })),
    );
  }
  if (win.level !== 'visible') {
    const sure = confirming === win.id;
    buttons.append(
      button(
        sure ? `Close ${plural(win.tabs.length, 'tab')}?` : 'Close window',
        `close-${win.id}`,
        () => {
          if (sure) {
            confirming = null;
            act({ type: 'close', id: win.id });
          } else {
            confirming = win.id;
            render(latest);
          }
        },
        sure ? 'confirm' : '',
      ),
    );
  }
  if (win.level === 'hidden') {
    buttons.append(
      button(win.ignored ? 'Stop ignoring' : 'Ignore', `ignore-${win.id}`, () =>
        act({ type: 'ignore', id: win.id, on: !win.ignored })),
    );
  }

  const tabs =
    win.tabs.length > 1 &&
    el(
      'details',
      {
        open: open.has(win.id),
        ontoggle: (e) => (e.target.open ? open.add(win.id) : open.delete(win.id)),
      },
      el('summary', { textContent: plural(win.tabs.length, 'tab') }),
      el(
        'ul',
        { className: 'tabs' },
        ...win.tabs.map((t) => {
          const b = button(`${t.audible ? 'Playing sound: ' : ''}${t.title}`, `tab-${t.id}`, () =>
            act({ type: 'showTab', id: t.id, windowId: win.id }));
          b.title = t.url;
          return el('li', {}, b);
        }),
      ),
    );

  return el(
    'article',
    {},
    el('div', { className: 'title', textContent: name, title: name }),
    el('div', { className: 'site', textContent: facts.join(', '), title: main?.url ?? '' }),
    win.reasons.length > 0 &&
      el(
        'ul',
        { className: 'reasons' },
        ...win.reasons.map((r) => el('li', { className: r.level, textContent: r.text })),
      ),
    buttons,
    tabs,
  );
}

function render(data) {
  latest = data;
  const { windows, reliable, incognitoAllowed } = data;
  const hidden = windows.filter((w) => w.level === 'hidden' && !w.ignored);
  const check = windows.filter((w) => w.level === 'check');
  const ignored = windows.filter((w) => w.level === 'hidden' && w.ignored);
  const visible = windows.filter((w) => w.level === 'visible');
  const tabCount = windows.reduce((n, w) => n + w.tabs.length, 0);

  $('summary').textContent = hidden.length
    ? `${plural(hidden.length, 'hidden window')} found`
    : 'No hidden windows found';
  $('detail').className = '';
  $('detail').textContent = `Checked ${plural(windows.length, 'window')} and ${plural(tabCount, 'tab')} in this profile.`;

  const focusKey = document.activeElement?.dataset?.key;
  $('list').replaceChildren(
    ...[
      ['Hidden', hidden],
      ['Worth a look', check],
      ['Visible', visible],
      ['Ignored', ignored],
    ]
      .filter(([, items]) => items.length)
      .map(([label, items]) =>
        el('section', {}, el('h2', { textContent: label }), ...items.map(card))),
  );
  if (focusKey) document.querySelector(`[data-key="${focusKey}"]`)?.focus();

  $('notes').replaceChildren(
    ...[
      !reliable &&
        'Your desktop doesn’t tell Chrome where its windows are, so off-screen and covered windows can’t be detected here.',
      !incognitoAllowed &&
        'Incognito windows aren’t checked. To include them, turn on “Allow in Incognito” in this extension’s details page.',
    ]
      .filter(Boolean)
      .map((textContent) => el('p', { textContent })),
  );
}

async function refresh() {
  const data = await send({ type: 'scan' });
  const key = JSON.stringify(data);
  if (key === lastShown) return;
  lastShown = key;
  render(data);
}

refresh().catch((error) => {
  $('summary').textContent = 'Couldn’t check windows';
  $('detail').textContent = error.message;
});
setInterval(() => refresh().catch(() => {}), 1000);
