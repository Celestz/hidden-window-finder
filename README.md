<img src="extension/icons/128.png" width="64" alt="">

# Hidden Window Finder

A Chrome extension that finds windows and tabs you can't see, and brings them back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/found-dark.png">
  <img src="docs/found-light.png" width="415" alt="The popup reporting two hidden windows: a pop-up behind another window, and a window outside every screen. Each has Show window, Close window and Ignore buttons.">
</picture>

Sites can open pop-ups behind the window you're using, and windows can end up on a monitor you've since unplugged.
A red badge on the toolbar icon counts the ones you can't see. Open the popup to see what each one is and why it was flagged.

It uses only Chrome's own APIs, with nothing specific to one operating system. It has been run on Windows with
Chrome 159. macOS and Linux are covered by simulated window layouts in the tests, but haven't been tried on real machines yet.

## Install

You need Chrome 123 or later, or another Chromium browser of the same age such as Edge or Brave.

1. Download this repository (**Code > Download ZIP**) and unzip it, or clone it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin it from the puzzle-piece menu so you can see the badge.

Open it from the toolbar or with `Alt+Shift+H`. Each Chrome profile needs its own install.

To include Incognito windows, open the extension's **Details** page and turn on **Allow in Incognito**.

## What it finds

**Hidden** windows are counted on the badge:

| Finding | Meaning |
| --- | --- |
| Outside every screen, or almost entirely off screen | Less than 10% of the window is on any display |
| Very small | Under 200 pixels on either side |
| Pop-up behind another window | A pop-up fully covered by windows you used more recently |
| Opened minimized and never shown to you | It started minimized and has never had focus |

**Worth a look** is for things you may well have done yourself, so they aren't counted: windows you minimized, ordinary windows
behind others, windows mostly off screen, and tabs in collapsed groups.

Everything else is listed under **Visible**, so you can account for every window.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/clear-dark.png">
  <img src="docs/clear-light.png" width="400" alt="The popup when nothing is hidden: one visible window with two tabs.">
</picture>

## What you can do about it

- **Show window** restores the window, and moves or resizes it onto your main screen if it needs it.
- **Close window** asks first: the button changes to show how many tabs will close, and a second click closes them.
- **Ignore** takes a window off the badge until that window or the browser closes.
- **Expand** opens a collapsed tab group.

<img src="docs/close-light.png" width="415" alt="After one click, the Close window button reads: Close 1 tab?">

## What it can't see

- **Anything outside its own Chrome profile:** headless Chrome, other profiles, other browsers and other apps.
- **The taskbar, Dock and virtual desktops:** Chrome doesn't tell extensions whether a window is missing from the taskbar or on another desktop or macOS Space.
- **True stacking order:** "behind another window" is worked out from which window you used last. It can be wrong, and it needs you to have switched windows since installing.
- **Window positions on Linux with Wayland:** off-screen and behind-window checks may not work. The popup says so when it detects this. The other checks still work.

## Permissions and privacy

The extension makes no network requests and can't read page content. Everything stays in your browser.
See the [privacy policy](PRIVACY.md).

| Permission | Why it's needed |
| --- | --- |
| `tabs` | Show the title and address of each tab |
| `tabGroups` | Find and expand collapsed groups |
| `system.display` | Know where your screens are |
| `storage` | Remember which windows you've used, in memory only, until the browser closes |
| `alarms` | Check again once a minute, since Chrome doesn't announce every change |

## Development

There are no dependencies to install. You need Node.js and Chrome.

```
npm test               # detection logic, including simulated monitor, macOS and Linux layouts
npm run test:browser   # hides and rescues real windows in a throwaway Chrome profile
npm run screenshots    # retake the images in docs/
npm run icons          # redraw the icons
npm run store-images   # rebuild the Chrome Web Store images in store/
```

Set `CHROME_PATH` if Chrome isn't in its usual place.

| File | Role |
| --- | --- |
| `extension/detect.js` | Decides what counts as hidden. No Chrome calls, so it can be tested on its own |
| `extension/background.js` | Tracks windows, updates the badge and carries out the popup's actions |
| `extension/popup.js` | Draws the popup |
