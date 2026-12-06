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

## 2026-11-26 / 2026-11-28 — Chris (UK, Windows 11)

Emailed after getting the app working, then again with a full account of what
he did. An unusually good report: he ran JX-3P **Verify**, not a blind Load,
so his results separate a level failure from a data failure.

**His JX-3P is out for service until Jan 2027, so he cannot re-test anything
before then.** Any follow-up has to be reproduced on Daniel's own Windows box.

**1. Input/output format mismatch caused BIT ERRORS on send. OPEN.**

What he did, in his words: default plug-and-play Win11 settings. Save to the
app worked and all his custom patches appeared in the library. He then sent
them back with the JX's **Verify** option. "The LEDs on the synth stepped
through C/D and 1-16 correctly, but then flashed LEDs 11-16 to show the
verification had failed. Since the LEDs had correctly stepped, the volumes and
formats must have been correct, but it looked like there was some minor data
error - maybe just a one bit error somewhere." He repeated the whole
Save/Verify cycle and got the same result. Then: "I reviewed the Win11 settings
and saw that there was a mismatch between the input and output formats... I set
the output/speaker to exactly match the input and repeated the Save/Verify
process. This time it worked perfectly."

**This is a DATA error, not a level error, and his stepping LEDs prove it.** A
quiet or halved send does not step cleanly through all 32 slots — it drops out.
His stepped correctly through C/D and 1–16 and then failed integrity. So this
is NOT trap #39 (the output-volume problem) and NOT the amplitude failure that
the 0.9.0 low-output warning and hint address. Different cause, same-looking
symptom from the user's side.

It is the **same class as the v0.8.5 capture bug** — resampling introduces FSK
timing jitter, jitter flips bits — but on the SEND side. The send WAV is always
16-bit mono 44.1 kHz (`WAVE_SAMPLE_RATE` in the jx3p codec; the encoder's
one-cycle waveforms were sampled from a real JX at 44.1 k, so the rate is not a
setting), and the app plays it through a plain HTML audio element, so Windows
resamples every send on every machine. Resampling per se therefore cannot be
the whole story — Daniel's own Win 11 box, same recommended cable, has always
worked. What changed for Chris was the format PAIR, which changes the
conversion path the OS takes, and on a single USB device whose two halves were
running at different formats, plausibly how many conversions happen.

Not proven. **Two things worth doing** before shipping any advice naming a
specific rate:
- Reproduce it on Daniel's Windows box by deliberately mismatching the halves.
- Add a mismatch check. The app already reads the capture rate; the output rate
  is available from `AudioContext.sampleRate` (`uiCtx` in app.js already builds
  one). A Windows warning when the two differ is implementable without touching
  the codec.

**Verify is the real lesson here.** The JX's own Verify caught a one-bit error
that a blind Load would have written silently. Nothing in the app or the online
help mentions it. See the Documentation item below.

**2. First run could not create the Python environment. FIXED in 0.9.0 —
VERIFIED on packaged macOS AND on Windows under `C:\Program Files`,
2026-11-28.** The Windows run is the one that matters, since that is Chris's
exact situation: a CI-built installer into Program Files, launched as a normal
user with no Administrator step. Capture decoded 32/32 patches, send and
Verify both clean.

Verification, for the record, because the fix had never been run anywhere
until this morning: built an unsigned DMG on Electron 35.7.5, installed it to
/Applications, captured from the JX. Decode success, 32 patches, and the
environment appeared at
`~/Library/Application Support/jp-patches/jx3p-venv`. Then deleted that
directory and captured again to test the cold path every updating user will
hit: it rebuilt itself and decoded, success, 32 patches. **The one-time
rebuild does not break the first capture after an update.**

One attempt in between did not reach the capture log and was never explained.
The cold path has since been exercised deliberately and works, so it is
recorded here and not chased.



Exact errors, in order. First:
`C:\Program Files\JP Patches\resources\jx3p\.venv: Access is denied. (os error 5)`
He manually created the folder and re-ran, which got him:
`Failed to open file C:\Program Files\JP Patches\resources\jx3p\.venv\CACHEDIR.TAG: Access is denied. (os error 5)`
Then: "I shut down the app and re-opened it using the 'run as administrator'
option. This time, everything was good... After running as administrator once,
the app can be re-opened in normal mode and works happily."

His own diagnosis was right: "It just needed the right permission level to
create the missing directory within the protected Program Files folder. I
assume it would have worked if I had installed it in a different (unprotected)
area of the PC."

His suggestions were to create the venv at install time, or document the
run-as-administrator step. **Both are superseded by the actual fix** (trap #40):
the environment now goes in userData, so there is nothing to create at install
time and no administrator step to document. His workaround also had a hidden
cost on his version — every auto-update replaces the app folder and deletes the
environment, so he would have hit it again on each update.

**3. Memory Protect bit him. ALREADY ADDRESSED in 0.9.0.**

A full Load of sequencer data failed "until I realised I had left the memory
protection switch on!" This is trap #21 — the JX accepts the audio, completes
the load, reports nothing, saves nothing. 0.9.0 adds the Memory-Protect
check-in on the done state (`13d7958`). Independent confirmation that the
feature was worth building.

**4. library.json is one file and will grow. OPEN — his suggestion.**

He verified the file himself: "For my custom patches, the recorded values
correspond exactly with the settings on the synth." His patches are genuinely
valuable to him — "some were even used on a published LP" — so he is backing
the file up to cloud, USB, and paper.

His suggestion: split it. "It currently has everything: patches, sequences,
history, settings, logs, etc. Over time for an active user, that could become a
huge file. As a minimum, I would move the 'captureLog' section into a separate
file (capturelog.json?). That would keep the relatively static library separate
from the day-to-day logging data. It's not necessary - the app will work fine
with the consolidated file - but it might be a nice enhancement."

Worth taking seriously: `captureLog` grows by one entry per capture forever and
is diagnostic data, while everything else in the file is the user's irreplaceable
work. The two have different backup needs, which is his real point.

**5. Documentation — praise, plus he wrote his own notes.**

"Your online help and the step-by-step diagrams in the app during each
load/save are great. Much better than I normally see for apps, and even for
professional software."

He then made his own combined set-up and procedure notes, "not 100% tested,
especially for the sequencer parts," and attached them for Daniel to use
however he wants. Saved as
[`docs/user-notes/chris-jx3p-procedures-2026-11-28.pdf`](user-notes/chris-jx3p-procedures-2026-11-28.pdf).
It is the closest thing to a usability test the project has, and five things
in it are worth acting on — see below.

### What his notes reveal

**a. He is on the cable the site recommends.** "MOSWAG USB-C to Dual 6.35mm
Audio Cable (appears in Windows as KT USB Audio)" — the same MOSWAG the
index page links (`B0G43JQJXT`) — and the one Daniel runs on both his own
rigs. MOSWAG is the brand on the sleeve; "KT USB Audio" is what the chipset
reports over USB, which is why CLAUDE.md and trap #39 call it the KT cable.
One product, two names, same device on both platforms.

**This raises the stakes on finding 1.** It is not one person's odd hardware.
Every Windows user who follows the site's recommendation is on Chris's exact
cable, and the Windows default is apparently a format mismatch between its two
halves, since that is what he got out of the box with "default plug-and-play
Win11 settings." His bit error may be the default experience on Windows.

Since Daniel runs the same cable on a Windows box that has never shown this,
the first free experiment was to read his own formats.

**Result, read off Daniel's Mac 2026-11-28 — "they must match exactly" is
WRONG, and this narrows the finding usefully:**

| | KT USB Audio 1 (in) | KT USB Audio 2 (out) |
|---|---|---|
| Rate | 48,000 Hz | 48.0 kHz |
| Depth | 16-bit Integer | **24-bit Integer** |
| Channels | 1 ch | **2 ch** |
| Volume | 1.0 / 0.0 dB | 1.0 / 0.0 dB both |

His bit depth and channel count do NOT match and his sends work. So neither
is the cause. The only thing the two halves share is the **sample rate**, and
that is also the only property that can affect FSK timing — a depth or channel
conversion does not move a zero crossing, a rate conversion does.

So the finding is almost certainly **sample rate**, not "format", and Chris
fixed his by matching the rate as a side effect of matching everything. What
is NOT yet explained is the direction: the app's WAV is 44.1 kHz, so Daniel's
48 kHz output IS being resampled, and works. A naive reading of the v0.8.5
mechanism would predict the opposite.

**Baseline Verify on Daniel's Mac, 2026-11-28: PASSED.** Capture from the JX,
apply, then send the same data back with Tone Verify (15). Both banks stepped
1–16 cleanly and settled. So his 16-bit/1ch input against 24-bit/2ch output is
genuinely bit-accurate, not merely unnoticed — depth and channel mismatch are
ruled out by a real integrity check, not an assumption.

**Procedure trap worth knowing:** the first Verify attempt that day FAILED
(11–16 flashing) and meant nothing. Verify compares against what is in the
synth's memory right now, and the bank being sent was an older library entry,
so a mismatch was the correct answer. **Verify is only meaningful on data
captured from that synth in the same session.** Any Verify feature built into
the app has to make that impossible to get wrong.

**Rate experiment on the Mac, 2026-11-28: ALSO PASSED. macOS cannot reproduce
this.** KT USB Audio 2 was set to 44.1 kHz (so the output rate MATCHES the WAV
and nothing is resampled at all), everything else unchanged, same Verify: both
banks stepped clean and settled on A1.

So on macOS, every combination we can set verifies bit-accurate:

| Output | Result |
|---|---|
| 48 kHz, 24-bit, 2 ch (resampled from the WAV's 44.1) | PASS |
| 44.1 kHz, 24-bit, 2 ch (no resampling) | PASS |

with the input fixed at 48 kHz / 16-bit / 1 ch throughout. Depth, channels and
rate all mismatched at some point and none of it mattered. CoreAudio's
conversion is clean enough either way.

**Then the same tests ran on the Vivobook (Windows 11, CI build of `ca94232`,
installed to `C:\Program Files`), 2026-11-28. Verify passed every time.**

| Windows output format | Verify |
|---|---|
| 32-bit, 48000 Hz (as found) | PASS |
| 24-bit, 44100 Hz | PASS |

with the input fixed at 1 ch / 16-bit / 48000 Hz, volume 100 on both, and
audio enhancements left ON at Device Default Effects. So on Daniel's Windows
box the bit depths differ (16 in, 32 out), the enhancements are on, the rate
can be mismatched — and every send is still bit-accurate.

**So the finding is NOT reproducible.** Two Macs and one Windows machine, on
the same recommended cable, cannot be made to fail by any format combination
available in the OS. Whatever Chris hit is specific to his machine — his
cable unit, his driver, or something not visible in these settings.

**Where that leaves it: no code change is justified.** A format-mismatch
warning would fire on three machines that are demonstrably fine and catch
nothing we can demonstrate. His own fix worked for him, which is what matters
for him; a second report from someone else is what would make this actionable.
Chris cannot re-test before January.

**Noticed while testing, unverified:** the Send modal picked
`Communications - Speakers (KT USB Audio)` as the output, and the capture log
shows `Communications - Headset (KT USB Audio)` as the input. Those are the
Windows *communications* endpoints, the siblings trap #34 warns about, not the
plain ones. Both worked here. Worth knowing the app lands on them by default
if this ever comes up again.

**This also settles the design question.** A format-mismatch warning must be
Windows-only. Shipped cross-platform it would fire on Daniel's Mac at every
launch, on a machine that is demonstrably fine — exactly the kind of warning
Chris already tells people to ignore (item e).

**Procedure note for whoever runs this next:** the JX drops out of tape mode
after every run. Press [TAPE MEMORY] > [15] immediately before each Play, and
confirm Tape Memory is lit. An unarmed synth ignores the audio completely and
sits on A1, which looks exactly like a pass. That cost us one false result
here.

**b. His working settings, for the record.** Input: 16-bit 48000 Hz, volume
100%, enhancements Off. Output: 16-bit 48000 Hz ("NB: MUST match Input
setting"), advanced settings Off/Disabled, playback volume **75%**. The 75% is
evidence against any remaining amplitude theory for finding 1 — he is not
running hot and it works.

**c. He built a Verify workflow the app knows nothing about.** The JX has Tone
Verify (button 15) and Sequencer Verify (button 12) — a send the synth checks
against its memory WITHOUT overwriting it. Chris uses it as a safety step
before every real Load, and as the proof that a capture was bit-accurate. The
app only ever directs users to Load (16 / 13). Nothing in the app or the online
help mentions Verify exists. **This is the single biggest idea in his notes:** a
Verify mode in the Send modal would give users a non-destructive integrity
check, and it is the only reason his finding 1 was catchable at all.

**d. Two different LED failure signatures, and we only documented one.**
- LEDs **11–16 flashing in sequence** = tape-load/verify data error (trap #35).
- **ALL 16 LEDs on together**, at the moment Load is pressed = Memory Protect
  is still on. Chris: "If ALL 16 LEDs flash on together, you forgot step 2.
  Press Tape Memory button to cancel, and start procedure again."

That second one **qualifies trap #21**, which says Memory Protect is
"undetectable in tape mode (no return channel)." True for the APP — but not for
the user, who gets a clear signal on the panel before any audio plays.

**CONFIRMED on Daniel's JX, 2026-11-28.** All 16 lit at once, then the panel
returned to patch 1 with Tape Memory still solid — the JX refuses at the button
press, before any audio. Chris's observation stands. Fold the LED signature
into the 0.9.0 Memory-Protect check-in copy, which currently cannot point at
anything the user can see.

**e. He tells users to ignore one of our warnings.** Twice: "Verify the app
shows data being received (ignore warning about 'signal is quiet')." That
warning fires on a normal, successful Windows capture (trap #32 — Windows input
runs quieter than the Mac rigs). A warning that correct usage trains people to
ignore is worse than no warning. Either suppress it on Windows when the
frequency gate says the dump is being received fine, or reword it so it does
not read as a problem.

Also in his notes, minor: he keeps Memory Protect ON during every Save "to
prevent any accidental boo-boos" — a safety habit we never suggest. And the
"Loading Sequences" list is misnumbered, starting at 2.

---

## 2026-11-29 — Chris, after running v0.9.0

Confirmed the fix himself: "`.venv` is no longer in the Program Files folders;
there is now a `jx3p-venv` in the AppData section. So that should survive
future updates." He has not reconnected the synth yet, so the Memory Protect
and quiet-signal copy are still unseen by him.

On the Verify link: "very useful, especially for anyone who is trying to fly
the synth without a copy of the Roland manual." That is the argument for
documenting the JX's own features inside the app, not only ours.

**His format finding is probably closed.** He cannot recall or recreate his
original cable settings and will try again later in the week, so the
before-state is likely gone. Treat it as closed unless a second user reports
the same thing.

**He asked how the audio path works**, reasoning that "if there are
intermediate files, then I could imagine that a formatting incompatibility
might flip the odd bit the wrong way. It would still be a valid data structure
in the audio stream, but the JX-3P would see the mismatch at the bit level."

There ARE intermediate WAVs in both directions:
- **Capture:** audio comes into memory through Web Audio (`getUserMedia` →
  ScriptProcessor → Float32 chunks), is concatenated and trimmed in the
  renderer, converted to 16-bit PCM, and written to a temp WAV (`record-to-wav`
  in main.js) at the capture device's NATIVE rate. `jx3p wav-to-json` decodes
  that file.
- **Send:** `jx3p json-to-wav` writes a temp WAV, always 16-bit mono 44.1 kHz,
  and an HTML `<audio>` element plays that file out the cable.

But the files are not where a format mismatch could bite, because JP writes
both of them itself to a fixed spec. The conversion outside our control is at
playback, in the OS mixer, between our 44.1 kHz file and whatever rate the
output device is set to. That is the real candidate, and it is exactly what
the 28 Nov tests could not make fail on three machines.

**On the log file** — satisfied by the 30-entry cap: "If the app prunes the
logs so that only the last 30 entries are kept then that is completely fine.
There is no need to carve it off into a separate file." His reason for raising
it is worth keeping: he once had to rescue a customer's app whose log file had
grown past 1 GB and was slowing everything down. The instinct was right even
though the cap was already there.

**Four feature ideas, all his** — written up in `future-features.md`:

1. **Backup and restore**, or export/import, covering the whole library.
   With a warning from experience: "Users like to tinker with exported files if
   they can and nearly always manage to break them in the process." He
   recommends a checksum over field-by-field validation, to reject hand-edited
   files outright: "the best place to edit the patches and sequences is in the
   app."
2. **An About box.** He could not find the version number before upgrading.
   **This is a real gap on Windows:** `{ role: 'about' }` only exists under the
   macOS app menu, so Windows has no About anywhere — its Help menu has just
   "JP Patches on GitHub" and "Check for Updates…". Daniel hit the same thing
   on the Vivobook the day before, independently.
3. **Settings in a menu** rather than only the cogwheel. He did not notice the
   cogwheel for his first few sessions.
4. **A "recent events" window** showing the capture log: date and time, tone or
   sequence, and success or the error message. His own words: ultra-low
   priority, but the data is already there.

---

## 2026-12-04 — Chris, after a clean install and a full test

He uninstalled the app AND AppData, reinstalled v0.9.0 from the downloaded
installer, and chose "anyone who uses this computer" so it landed in Program
Files. This is the first end-to-end test of the venv fix from scratch on the
machine it was written for.

**The venv fix is confirmed clean.** No venv at install time; created on the
first JX-3P load, as designed; **no Administrator step needed.** His original
bug is closed.

**The format finding is CLOSED.** With the cable's default Windows settings
restored — including the mismatched bit depths and rates — it works. "I cannot
see any difference from when it failed for me before, but it's definitely
working now. So we can park that issue." Getting back to those defaults cost
him over an hour. His defaults, for the record:

| | Input (Headset, KT USB Audio) | Output (Speakers, KT USB Audio) |
|---|---|---|
| Format | 1 ch, 16-bit, 48000 Hz | 32-bit, 48000 Hz |
| Options | Audio Enhancement: Voice clarity; Voice Focus: Automatic | Spatial sound: off |
| Choices offered | **this is the only one available** | many |

Two things worth keeping from that table. His input format is not a choice —
Windows offers exactly one. And the input has **Voice clarity + Voice Focus
ON by default**, which is the class of processing that destroys FSK; it works
anyway, which is a mild surprise given trap #26.

**One new data point, probably noise.** With Voice Clarity turned OFF he got a
single decode failure; re-running the Save unchanged worked. His own read:
"Maybe I was just unlucky the first time around. And a reminder to always
Verify after saving!" One failure, not reproducible, nothing to act on.

**The quiet-signal fix works.** "The message appears when you start a Save but
disappears after the 'init' phase is completed." That is exactly the `fskSeen`
latch doing its job. And the number behind it: **his input peaks at 7–11%**
with the cable at 100% volume — i.e. 0.07–0.11, permanently under the 0.15
quiet threshold. That is trap #32 measured on a third machine, and it is why
the old warning fired on every successful Windows capture.

### Two things to act on

**1. The Memory Protect message appears far too late. REAL, and his best catch.**

> "I saw the new 'memory protect on' message. It came up at the end of the Load
> process IIRC. But the synth's LEDs all light up as soon as you press the
> Tone/Sequence Load button, so there is no need to hit Play in the app. Maybe
> changing when the onscreen message is shown would save the user from having
> to wait while the app runs through the whole playback sequence?"

He is right, and this is a design miss in what shipped. The JX refuses at the
button press, before any audio. The user can see all 16 LEDs light the moment
they press Load — and then sits through ~35 seconds of playback before the app
mentions it. The message is correct and useless where it sits.

Fix: say it in the step-2 instructions, where the user is looking while they
arm the synth, not only on the done state. The done-state line can stay as a
backstop.

**2. The app's home screen still advertises the last blog post.**

> "My only observation is that your last blog post is shown on the app home
> screen when the app first opens. Perhaps a new post (e.g. v0.9 released)
> might be less contentious?"

The Notes notice (v0.8.9) shows the most recent post until dismissed. The most
recent post is "For fuck's sake!". He is being polite about a new user's first
impression of the app being that headline. The fix is not code — it is writing
a v0.9.0 post, which displaces it.

**His closing line**, worth keeping where it will be found again: "for a hobby
project you have turned in a polished piece of work. It's a niche usage area,
but I would be completely lost without it."

## 2026-12-06 — Chris, after v0.9.2

"v0.9.2 installed and running beautifully. I checked out all the new features
and everything is working perfectly."

**Two paths that had never been exercised are now confirmed by a user, not by
us.** Both were on the untested list when 0.9.1 shipped.

**1. The backup checksum refusal works.** He edited a backup file in a text
editor and tried to restore it. The app rejected it with an explanatory
message. That is `describeBackupProblem` doing exactly what it was written for
— and it was chosen over field-by-field validation on his own advice back in
November. The one path nobody could test without deliberately corrupting a
file has now been tested by the person who suggested the design.

**2. Recent Tape Memory Captures reports failures.** His Friday Save error
shows in the log as `all-null`, in red, alongside the successful decodes. His
words: "that turned out to be useful — it shows up in the 'Recent captures'
log, so I can confirm that errors are reported." Screenshot attached to the
chat of 6 Dec: four Sequence rows and three Tones rows from 4 Dec, with the
15:37 failure in red between two successes.

**What he uses backup/restore for.** "The backup/restore in particular is
going to make my 'triple backup copy' strategy a lot easier." Worth
remembering when that feature is next touched — there is at least one user
keeping three copies, so anything that changes the file format or the restore
path costs him real work.

He also thanked Daniel for the mention in the blog post.

**Nothing to action.** No bugs, no requests. Logged because the two confirmed
paths were genuinely unverified before this, and because the triple-backup
habit is a design constraint worth knowing.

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
