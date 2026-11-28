# User feedback log

What actual users have reported, and what came of it. Internal — excluded
from the site (see trap #38).

Why this file exists: before it, user reports survived only as a CLAUDE.md
trap once they became a rule, or as a code comment at the fix. Reports that
did NOT produce a fix left no trace at all, so a second report of the same
thing looked like the first.

**Add an entry when a real user reports something**, fixed or not. An open
entry with no fix is the valuable kind — it is the second data point that
turns one person's odd setup into a real bug.

Not logged here: Daniel's own findings on his own two rigs (those go to
CLAUDE.md traps), and lending requests (relay-filed GitHub issues).

---

## 2026-11-26 — Chris (UK, Windows 11)

Emailed after getting the app working. Three items.

**1. Output format had to match the input format, or sends failed. OPEN.**
His words: Windows pins the input to 16-bit 48 kHz, and the output must match
exactly or sends fail. Setting the output to match fixed it for him.

Unexplained. The send WAV is always 16-bit mono 44.1 kHz (`WAVE_SAMPLE_RATE`
in the jx3p codec — the encoder's one-cycle waveforms were sampled from a real
JX at 44.1 k, so the rate is not a setting), and the app plays it through a
plain HTML audio element, so Windows resamples every send on every machine.
Daniel's own Win 11 box, same recommended cable, has never shown this. So the
difference is in the per-machine settings or the device half, not the cable
model.

Related, already in main for 0.9.0: the static low-output hint on Windows
(`2b8a5b5`) and the output-volume warning (`651fca0`, trap #39). Those address
the AMPLITUDE failure, which looks identical from the user's side — a send the
JX receives and rejects. Possibly the same underlying report.

**Needs a second report before acting.** Do not ship advice naming a specific
sample rate off one machine.

**2. First run failed to create the Python environment. FIXED in 0.9.0.**
His words: "'.venv' folder could not be created, CACHEDIR.TAG could not be
found, etc. These were down to Win11 permissions because I have the app
installed in C:\Program Files. Restarting the app while running as
Administrator fixed this. Subsequent launches of the app as a 'normal' user
are ok after those core folders and files were initially created."

Root cause and fix: trap #40. The environment was being built inside the app's
install directory; it now goes in userData. His Administrator workaround also
had a hidden cost on his version — every auto-update replaced the app folder
and deleted the environment, so he would have hit it again on each update.

**3. Asked where the library data is stored.** A question, not a bug. Answer:
`%APPDATA%\jp-patches\library.json` on Windows,
`~/Library/Application Support/jp-patches/library.json` on macOS. Worth
considering whether that belongs on a public page.

---

## 2026-06-14 — unnamed user

A WAV would not decode. Cause: a metronome click had been accidentally mixed
in during a Logic export. Removing the click fixed it.

Produced the `UNREADABLE_WAV` hint in `renderer/app.js` — extra audio mixed in,
or lossy re-encoding, keeps the sound but breaks the FSK timing. Lossy
re-encoding (MP3) does the same thing.

---

## Where the rest of it lives

Nothing before June 2026 was recorded. Other channels, not mirrored here:

- Daniel's email (the /feedback/ form posts straight to him via Web3Forms).
- The Web3Forms dashboard — the only archive of form submissions.
- GitHub issues on JP-Patches-App. Mostly relay-filed lending requests, but a
  user-filed one would land there too.
