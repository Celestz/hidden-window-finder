# Chrome Web Store listing

**Category:** Tools
**Language:** English

## Description

Finds Chrome windows and tabs you can't see, and brings them back.

Sites can open pop-ups behind the window you're using, and windows can end up on a monitor you've since unplugged. A red badge counts the ones you can't see. Open the popup to see what each one is and why it was flagged.

WHAT IT FINDS
• Windows outside every screen
• Very small windows
• Pop-ups sitting behind another window
• Windows that opened minimized and were never shown to you
• Also listed, but not counted: windows you minimized, windows behind others, and tabs in collapsed groups

WHAT YOU CAN DO
• Show a window: it is restored, and moved or resized onto your main screen if needed
• Close it, with a second click to confirm
• Ignore it, if you meant it to be there

PRIVATE
It makes no network requests and can't read page content. Nothing leaves your browser.

GOOD TO KNOW
It only sees the Chrome profile it's installed in, and Incognito windows only if you allow it. It can't see other programs or virtual desktops. "Behind another window" is worked out from which window you used last, so it can occasionally be wrong. On Linux with Wayland, position checks may not work.

## Privacy tab

**Single purpose:** Find Chrome windows and tabs that the user can't see, and let the user show or close them.

**Permission justifications**
- `tabs`: Shows the title and address of the tabs in each hidden window, so the user can recognise it before showing or closing it.
- `tabGroups`: Finds tabs hidden inside collapsed groups, and expands a group when the user asks.
- `system.display`: Reads the position and size of each screen, to work out whether a window is outside all of them and to move it back.
- `storage`: Keeps window ID numbers in session memory (order of use, which were shown, which are ignored). Cleared when the browser closes.
- `alarms`: Re-checks windows once a minute, because Chrome has no event for a window being minimized.

**Remote code:** No.

**Data usage:** Web history (tab titles and addresses), read locally to show in the popup. Not stored, transmitted, sold or shared.
