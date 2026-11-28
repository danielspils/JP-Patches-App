# v0.9.0 — Notes From a PC User

I received a helpful email from a PC user who was able to use JP Patches, but identified a few issues — one of which is fixed in this release. Let me know if you experience any other oddities (particularly Windows users!). I also squeezed in an update and a few other tidbits.

## SEND FIXES

- Warns when the cable's output volume is turned down, so a send can't fail silently at half amplitude (the September problem).
- A static low-output hint on Windows.
- A failed cable routing now stops the transfer with a message instead of quietly sending out the wrong device.
- Memory Protect check-in on the done screen. It now tells you what to look for: all 16 buttons lighting at once.
- A "Wanna test first?" link explains the JX's own Verify button, which checks your data against the synth without overwriting anything.

## CAPTURE

- The "signal is quiet" message no longer appears once JP can see the dump arriving. On Windows it used to show on every successful capture.

## WINDOWS INSTALL FIXES

- The Python environment no longer builds inside the app's install folder. Fixes the Program Files permission errors, and stops the 30-second first-Send wait coming back after every update.
- Windows build: extracts uv with System32 tar, not Expand-Archive.

## UPDATER UPDATE

Electron is the single platform that allows me to release JP Patches to Mac and PC with one set of code. This is an update to the piece of it that handles auto-updates, from 6.3.9 to 6.8.9, for a security advisory.

## Install

Auto-updates from v0.8.9 on Mac. **System requirement:** macOS 12+ on Apple Silicon (arm64). Windows 10 (64-bit) or later.
