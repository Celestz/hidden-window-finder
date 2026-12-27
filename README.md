# Hidden Window Finder

A Chrome extension that finds windows and tabs you can't see, and brings them back. It uses only
Chrome's own APIs, so the same folder is meant to work on Windows, macOS and Linux, and in other Chromium
browsers (Edge, Brave) at version 123 or later.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin it from the puzzle-piece menu so you can see the badge.

Open it from the toolbar or with `Alt+Shift+H`. To include Incognito windows, open the extension's
**Details** page and turn on **Allow in Incognito**. Each Chrome profile needs its own install.

## What it reports

| Section | Finding |
| --- | --- |
| **Hidden** (counted on the red badge) | Less than 10% on any screen; under 200 pixels on a side; a pop-up behind another window; opened minimized and never shown |
| **Worth a look** (not counted) | Minimized; behind another window; mostly off screen; tabs in a collapsed group |

Every other window is listed under **Visible**, so you can account for everything.
**Show window** restores, resizes and moves a window onto your main screen as needed.
**Ignore** lasts until that window or the browser closes.

## What it can't see

- Headless Chrome, other Chrome profiles, other browsers and other apps. Extensions are confined to their own profile.
- Whether a window is missing from the taskbar or Dock, or is on another virtual desktop or macOS Space.
- True stacking order. "Behind another window" is worked out from which window you focused last, so
  it can be wrong, and it needs you to have switched windows since installing.
- Window positions on Linux under Wayland. The popup says so when it detects this; the minimized, tiny
  and collapsed-group checks still work.

## Privacy

It makes no network requests and cannot read page content. The `tabs` permission is used to show tab titles and
addresses. Window history is kept in memory and cleared when the browser closes.

## Development

```
npm test              # detection logic, including simulated multi-monitor, macOS and Linux layouts
npm run test:browser  # opens an installed Chrome with a throwaway profile for a few seconds
npm run icons         # regenerate the icons
```

There are no dependencies. Set `CHROME_PATH` if Chrome isn't in the usual place.
