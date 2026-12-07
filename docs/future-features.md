# Future features

Single source of truth for features that aren't on the formal roadmap (`library-and-midi-spec.md`) yet. Move items into the spec when they're scoped enough to schedule.

> **Reconciled 2026-06-14.** Many items below had shipped but were still listed as "to build." Everything verified against the code and moved to "Recently shipped" (pointers) if done. What remains under the other headings is genuinely open. The authoritative shipped record is the GitHub Releases page + `CLAUDE.md`.

## Recently shipped (pointer)

- **Auto-calibration — "Calibration Celebration"** (v0.8.2, June 14, 2026). No mandatory Record-from-JX volume calibration; capture at `DEFAULT_CAPTURE_GAIN` + decode-time boost. Root cause + the rejected-sweep lesson live in CLAUDE.md's "Calibration Celebration" theme; decision logic in `renderer/record-flow.js`.
- **User Lending Library** (v0.8.0, June 10–11, 2026) — *was "Community library Phases 1+2".* Borrow + lend patches/sequences in-app and on jx-3p.com, Cloudflare Worker relay, auto-publish + withdraw, hearts/borrow counts. The whole Phase 1 (site) + Phase 2 (in-app browser) + share/lend vision shipped. See CLAUDE.md "User Lending Library".
- **Preserve names/dates across cross-user WAV sharing + paired-patch auto-load** (v0.6.5) — *was "Data interchange".* jPpS chunk v:2 (slotMeta + sequenceMeta, originalName + createdAt); paired-patch auto-loads onto the PG-200 as a non-destructive preview, Write commits it.
- **Audio routing — cable device-pinning + Audio Settings modal** (v0.7.0–v0.7.1) — *was "Audio routing".* `setSinkId` pins transmission; Audio Settings modal is the single source of truth for routing; ghost-device handling; Audio Diagnostics folded in.
- **Sequencer editor** (visualizer v0.5.13, full editing v0.6.0). Piano-roll visualizer + click-to-insert NOTE/REST/TIE, vertical pitch-drag, marquee multi-select, keyboard delete, save-as-new-copy.
- **Cmd+Z / Cmd+Shift+Z in the sequencer editor** (v0.6.0). Every editor mutation snapshots onto the app-wide undo stack (`applySeqUndoOrRedo`, `cloneSeq`, `originalSequenceSnapshots`).
- **▶ Play button — audition a sequence in-app** (v0.6.x). `seqPlayState` step engine with rate control + `:||` repeat toggle in the editor.
- **Record Step-2 two-state animation** (v0.6.4). Capture mode centers the JX-key diagram, then shifts as signal arrives (`.capture-mode` CSS).
- **Library schema versioning + migrations** (`renderer/library-schema.js`). `schemaVersion` + a migration chain that runs at load; the v1→v2 provenance repair is live.
- **Apple Developer ID + notarization** (May 29, 2026). Signed + notarized DMGs ship via `scripts/release.sh`; auto-update works.
- **Capture-pipeline reliability sweep + internal refactor** (v0.5.13). 6 pure-logic modules, global error banner, per-capture telemetry, ESLint+CI+JSDoc. See `release-notes-0.5.13.md`.
- **Record from JX-3P + (then-two-pass) auto-calibration** (v0.5.11) — see `record-from-jx.md` (predates v0.8.2 auto-calibration; the auto-decode flow supersedes its mandatory-calibration default).
- **Record/Send modal hardening + sequence library-send simplification + README audio-setup guidance** (May 24–25, 2026). Live-threshold scaling, per-kind dump budgets, meter hysteresis, shimmer label; the "truncation not jitter" diagnosis (10/10 bit-perfect KT captures); README Option A/B + 44.1/48 kHz guidance.

## Ready to build

- **README screenshots refresh.** Current screenshots predate the vintage cream palette and the Custom Banks redesign. Capture fresh screenshots and embed in the README.

- **Library sync across machines** (Daniel, 2026-06-14). Daniel runs JP Patches on two Macs (upstairs MacBook/JX, downstairs Mac Mini/JX) and wants his library — patches, sequences, custom banks, names — in sync. State lives in `~/Library/Application Support/jp-patches/library.json`. Three approaches, increasing effort/safety:
  - **(a) Cloud-symlink (no code, today).** Point both Macs' `library.json` at a file in iCloud Drive / Dropbox. **Works for *sequential* use** — use one Mac at a time, quit the app, let the cloud sync, then open on the other. **Risk:** running both at once → last-writer clobbers (the app loads the file into memory at launch and writes on change; it doesn't watch for external edits). Also `record.calibratedGain` is per-device (per-machine KT deviceId/gain) — syncing it could carry a wrong gain across machines, though post-v0.8.2 auto-calibration that barely matters. Document the "quit before switching" discipline.
  - **(b) Explicit Export / Import library (small feature, ~1–2 hr, SAFE).** A "File → Export Library…" that writes one portable JSON (optionally excluding device-specific `record`/`zoom`), and "Import Library…" that merges or replaces. Deliberate, no race, carry it via AirDrop/USB/cloud. Recommended first step — gives Daniel sync today without the clobber risk, and is a real user feature.
  - **(c) True background sync (project).** Watch the file, merge on conflict (per-entry, by id + timestamp), handle the device-specific fields. Real work + conflict UX. Only if (b) proves too manual.
  - **Recommendation:** ship (b); it's the safe, low-effort win and useful to all users, not just two-machine owners.

- **Multi-capture reliability mode for Record** (design ready, build only if real-world failures appear). The 10-of-10 KT bit-perfect test showed Record is deterministic with current software, so not needed for v1 — but fully designed. Do 3 (or N) back-to-back captures, merge at the page level (keep the first checksum-valid copy of each page across captures). Merged success after N captures = 1 − (1−p)^N. Toggle in Settings, default off; half-day build, mostly the modal state machine. Ship only if a user reports persistent flakiness on hardware we can't access.

- **Warn when the cable's OS output volume is turned down** (Daniel,
  2026-09-24 — the day it cost a debugging session: KT USB Audio 2 sat at
  −6.5 dB, every send reached the JX at ~half amplitude and was rejected;
  trap #39). The renderer cannot read device volume (no web API) and
  `system_profiler` doesn't report it (checked: rates/channels only), so
  this needs a tiny vendored CoreAudio helper — ~60 lines of Swift reading
  `kAudioDevicePropertyVolumeScalar` + mute for a named output device,
  compiled arm64 at dist time and shipped in extraResources exactly like
  `uv` (precedent for vendored signed binaries exists). Wire-up: on Send-
  modal open, main.js execFiles the helper for the picked cable device; if
  volume < ~0.95 or muted, the modal shows a warning with the actual value
  and points at Audio MIDI Setup. Mac-only first (Windows needs its own
  IAudioEndpointVolume helper — defer). Warning copy needs Daniel's
  approval. Medium effort: helper + build step + signing check + IPC +
  modal line — v0.9.0 material.

- **Memory-Protect check-in after a send** (Daniel, 2026-09-24). Tape has no
  return channel, so the app CANNOT detect the JX's Memory Protect switch —
  protect-ON fails *silently* (the JX accepts the whole load, reports nothing,
  saves nothing; trap #21). A live warning is therefore impossible over tape;
  what's buildable is copy at the moment of confusion: when the transfer
  completes, the Send modal's done-state adds one line — "If the JX accepted
  the load but your patches didn't change, check Memory Protect — the JX
  saves nothing while it's on, and reports nothing." Rejected alternative: a
  must-tick "Protect is off" gate before Play (friction on every send; gets
  ticked blind). MIDI (Phase 3) removes the problem entirely — writes stop
  going over tape. Copy above needs Daniel's approval before shipping.

## User manual content

When JP Patches gets a real user manual (README, in-app help, or `USER_MANUAL.md`), document these sequencer-visualizer nuances so users aren't surprised:

- **REST vs TIE — what the colors and tooltips mean.** From CLAUDE.md pitfall #16 + empirical JX-3P testing. RED = new attack; GREEN = held/tied continuation (REST or polyphonic carry-over); BLUE = single-voice TIE (same pitch tied + re-struck); faint-blue full-column tint = silent step. Polyphonic TIE renders RED but the tooltip reads `tie` (the wire data can't distinguish it from re-playing the chord). Single-voice TIE re-articulates smoothly; polyphonic TIE is a cleaner chord re-strike.
- **6-voice polyphony per step.** The data format has 7 voice slots; the synth plays 6. The editor caps inserts at 6.
- **REST and TIE are "whole-step" events.** Can't add them to a column with other notes — they need an empty step. To rest an existing step, delete its notes first.
- **8 pages × 16 steps = 128 steps max.** Unprogrammed pages render as faint blue tinted columns; the library treats null pages as 16 rests for display.

## Distribution

- **Mac App Store publish.** Paid distribution of the same code-signed/notarized app with auto-updates; listing points users to the free GitHub build. (Developer ID is already done.)

## Audio

- **Patch sound samples.** Record a short fixed-note sample per patch so users can preview without selecting on the synth. Open questions: capture method (manual? auto at save?), storage (base64 in `library.json`? sidecar files?), playback affordance. Probably v2-era — reliable capture wants MIDI to drive the synth.

## Platform

- **Windows port.** ~1–2 days of code (swap `titleBarStyle`, ship Windows `uv.exe`, add `--win` target). Real blocker is testing — no Windows hardware on hand. Worth doing when a Windows-using JX-3P owner volunteers to smoke-test.

- **Adaptive app sizing + larger zoom presets (125/150/200%).** Window is locked at 1140×710, `resizable: false`. Drop the lock, set `minWidth`/`minHeight` + a max-width/aspect constraint so the panel SVG doesn't stretch on big monitors. The larger zoom presets need a screen-bound check + graceful clamp (at 150% on Daniel's 1147×719 screen the 1710×1065 window overflows) and re-center on the active screen. Most CSS uses `100vw` calcs that are correct but visually unverified off 1140 — 2–4 hr of breakpoint testing; the Custom Banks bucket grid is the highest-risk area.

## Blocked

- **MIDI integration (v2).** Full bidirectional CC sync with the JX-3P. Blocked on installing the Series Circuits JX-3P MIDI Upgrade Kit. CC map + architecture in `library-and-midi-spec.md` §Phase 3.

## Setlists

- **Setlists, as JUNO-Xtra has them** (Daniel, 2026-11-04). A gigging musician saves a named list and loads it before a show. Carried over from [[crumar-seven-editor]] via JUNO-Xtra, where it reorders scenes inside the instrument's own bank memory.

  **Read this before building it: JP Patches may already have the feature under a different name.** A saved library *package* IS a named 32-patch C/D arrangement, and the Custom Bank Builder already assembles one by cherry-picking across packages. README.md:120 literally calls that "a setlist for a gig." The JUNO-X needed a separate setlist concept because its scenes live in instrument memory and have to be reordered in place; the JX-3P takes a whole bank as one tape dump, so a package already is the unit a setlist would be.

  So the honest question is not "build setlists" but "what does a setlist do that a package doesn't?" Three candidate gaps, in order of how real they look:

  1. **Only one staging area exists.** `library.customBuckets` is a single `{ active, C[16], D[16] }` object (app.js ~2765). You cannot keep two part-built banks going at once — starting a second wipes the first. Named, multiple buckets would be a genuine addition.
  2. **No gig-shaped framing.** Packages are presented as library snapshots, not as "tonight's show". Same data, different verb. A setlist view would be a filter plus a Send-to-JX button, not new storage.
  3. **No ordering intent.** A setlist implies the order matters because you play down it. A package's slot order is already the bank order, so this may be nothing.

  Decide which of those three is the actual want before writing code. If it is only (2), it is a label and a button, not a feature.

## Library metadata

- **Per-patch event log (Patch History v2).** The Patch History modal today shows static provenance rows (Name / Library / Created / Created by / Hometown / Lent-to-library / Origin — polished v0.8.x). A richer version would carry a chronological event trail per patch (created / renamed / copied / edited) as dated rows. Sketch: each slotMeta entry grows an `events: []`; saves diff against prior state and append `{ when, kind, detail }`; edits log at save time only. Migration seeds existing patches with one synthetic snapshot entry. ~2–3 hr. *Nice-to-have, not a gap — the static modal covers the common need well.*

## Community library

- **Audio previews per sequence** (deferred, decide after submissions land). 10-second MP3 captured at submission time, rendered inline on the site (`<audio>`) + surfaced via the manifest's `audioPreviewUrl` for the in-app explore modal. ~50 KB/file; lets users audition before borrowing.

## Smaller polish

- **Delete-confirm guard for lent items.** Deleting a library item that has a `lending` record also deletes its secret withdraw token — the only self-serve way to pull the published entry from the lending library (discovered 2026-06-11; the orphaned entry is then removable only via `scripts/remove-lend.sh`). Fix: when the trash confirm fires on an item with `item.lending`, add a line — "This also removes your ability to withdraw it from the lending library." ~15 min.

- **App-level Undo/Redo.** The macOS Edit menu's Undo/Redo are omitted because they'd only undo text edits in name fields — not "undo the last knob twist / patch load / custom-bank reorder". A real version needs an action-history stack with an inverse per persistent action (~15 entry points). The sequencer editor already has its own undo (shipped v0.6.0); this is the app-wide generalization. Small-to-medium; worth doing once the v1 surface stops changing weekly.

## Code quality / infrastructure

- **Integration tests for modal flows (JSDOM).** The 469 unit tests cover pure-logic modules; zero cover modal lifecycles. The 2026-05-25 silent-failure bugs (runningPeak/recordBtn ReferenceErrors, swallowed rejections) would have been caught by a thin JSDOM harness that mounts a modal, fakes IPC, simulates a click, and asserts the next state or a surfaced error. ~3–4 hr; highest-leverage missing safety net.

- **AudioWorklet migration.** `ScriptProcessor` (in `setupAudioGraph`, `audio-capture.js`) is deprecated; Chromium will remove it eventually. `AudioWorklet` is the replacement (lower latency, own thread). ~half day, mostly mechanical — but it processes in 128-sample blocks, so the `captured.push(...)` accumulation changes shape. **Now higher-priority:** because ScriptProcessor runs on the main thread, main-thread load during capture (the re-enabled JX→JP record monitor) drops audio samples on a thrifty PC and corrupts random sequence pages (2026-07-05 — the monitor is re-gated OFF on Windows because of this). Moving capture to AudioWorklet makes it immune to that load and **is the fix that re-enables the Windows record monitor** (and hardens capture generally on slow machines). **Electron 45 check, 5 Dec 2026:** `createScriptProcessor` still exists and works in Chrome 156 (Electron 45's Chromium) — verified synthetically and then on real hardware, Mac and Windows. So the deadline has not arrived, but it is one major closer, and this API was the single biggest risk in the 35→45 upgrade. Daniel re-reported the missing Windows monitor the same day, so the user-visible cost is still being paid.

- **More `app.js` extractions.** `app.js` (~9,000+ lines) hot spots: `setupInteraction` (~280 lines of knob/switch/button wiring, untested); `renderPatchList` + family; the `showConfirmModal`/`showSaveSequenceModal`/`showSendToJxFlow` modal infrastructure (could share more builders — see the `record-flow.js` / `buildRecordTimelineSection` extraction pattern). 1–2 hr each; pick the most-edited or most-bug-prone.

- **Capture-lifecycle factory.** `showRecordFromJxModal`'s audio lifecycle is mostly delegated already; the remaining inline bit (~12 lines: AudioContext creation, raf-loop, node cleanup) could fold into a `createCaptureSession({onTick, onAutoStop})` factory. ~3 hr, medium risk (the callback API must surface every inline DOM mutation). Modest gain until `app.js` shrinks further.

- **Property-based testing on the pure-math modules.** `fast-check` random inputs asserting invariants (`gainToSlider(sliderToGain(x)) ≈ x`, `computeFskTrim` trimStart ≥ 0, `paramsFingerprint` order-independence). Catches edge cases hand-written tests miss. Do if a math bug ever escapes — not pre-emptively.

- **Discoverable "What does my tape dump sound like?" affordance** (Daniel, 2026-07-05). Tape Dump Sounds is off by default, so the "What does my tape dump sound like?" line is invisible until a user has already found and enabled the feature — a discovery dead-end. Fix: keep the line **always present but greyed out** when the feature is off, and show a **"Turn this feature on"** sub-link beneath the greyed version that opens the gear/settings menu with the Tape Dump Sounds toggle, so a user can discover *and* enable it in one path. Small UI change; do after the current capture fixes land.

- **Sequence editor doesn't refresh on a new-sequence import** (Daniel, 2026-07-05; Mac + PC). After transferring a sequence to the Library (JX→JP) or dropping a WAV with a new sequence, the sequence **editor keeps showing the *previous* sequence** — the newly-imported one doesn't display until you click to another sequence and back. Behaves like a stale-render/caching issue: the import adds the sequence to the library but doesn't re-point/re-render the editor's active view. Likely fix: on a successful sequence import, set the active-sequence selection to the new entry and force the editor re-render (the click-away-and-back path already does this — call the same refresh on import). ~30–60 min once located.

- **Record progress timeline out of sync** (Daniel, 2026-07-05). The Record-from-JX progress bar / segment indicator runs but drifts from the actual dump. Likely a consequence of Fix 2 (frequency-aware live detection): `firstSignalMs` now fires when bit-0 FSK is *detected* (~0.5 s after data starts, once the rolling window fills) rather than on the amplitude threshold, and the end-of-dump silence window grew to 7 s — so the progress-pacing math (tuned to the old amplitude timing + inter-bank behavior) no longer lines up, especially across the C→D pilot. Re-tune the timeline against the new gate timings (`firstSignalMs`, `activeMs`, `END_OF_DUMP_SILENCE_MS`). Deferred until the Windows capture/audio work is fully wrapped.

- **8-page sections on the sequence capture timeline** (Daniel, 2026-07-05). The Record timeline's single green "Sequence" section could be split into **8 sub-sections** (one per page) that light as each page transfers — matching the gate-anchored tone timeline (Bank C / Divider / Bank D). Needs a **separator detector**: pages are delimited by 48-bit inter-record separators (~54 ms of all-1s), invisible to the main 0.5 s frequency gate. They ARE distinguishable — sequence data never has >11 consecutive 1-bits (the format's `INTERTONE_RUN` rule) while a separator is 48 in a row — so a short-window "long-1-run" counter could find them and count records → pages (8 pages × 2 redundant copies = 16 records). Moderate signal-processing + its own hardware tuning; do NOT fake it with equal-time division (that reintroduces the estimate drift the gate-anchored timeline removed).

- **`dawidd6/action-send-mail` still runs on Node 20** (known leftover, 10 Nov 2026). Every other action in this repo moved to a Node 24 runtime — checkout@v5, setup-node@v5, upload-artifact@v6 — and run 42847050358 confirms Build Windows is clean. `download-report.yml` still prints "Node.js 20 is deprecated … dawidd6/action-send-mail@4226df7". It is pinned to a SHA on purpose (f4fd88f) because it receives the Gmail App Password, which bypasses 2FA and is the recovery address for Apple Developer, Azure, GitHub and Cloudflare. So this is NOT a tag bump: it means reading the action's newer releases, picking one that runs Node 24, and pinning its full 40-character SHA. GitHub is forcing it onto Node 24 for now, so nothing is broken — but that forcing ends eventually.

### From Chris's feedback, 29 Nov 2026 (`docs/user-feedback.md`)

Four ideas from the first user to give a detailed report. Ordered by value per
hour, not by his numbering. None are blocking.

- **About box — real gap on Windows, do this first (~1 hour).** `{ role:
  'about' }` lives in the macOS app menu, which Windows does not have, so a
  Windows user has NO way to see the version number. Chris wanted to check his
  version before updating to 0.9.0 and could not; Daniel hit the identical wall
  on the Vivobook a day earlier, independently. Two people found it in two
  days. Fix: an explicit "About JP Patches" item in the **Help** menu on
  win32 (keep the native macOS one where it is — that is where Mac users look),
  showing version, the jx-3p.com link, and the copyright line. Chris also
  suggests moving "Check for Updates…" in beside it; it is already in the Help
  menu on both platforms, so that part is done.

- **Backup and restore (~half a day, plus the validation decision).** Chris's
  real need, and the reason he raised library.json at all: his patches were
  used on a published LP and he is hand-copying the file to cloud, USB and
  paper. He wants Backup/Restore or Export/Import covering the whole library.

  His warning is the valuable part, and it comes from having cleaned up after
  it: "Users like to tinker with exported files if they can and nearly always
  manage to break them in the process." Two options, and he argues for the
  second:
  - Validate every field on import — parameter ranges (his example: a `noise`
    waveform is legal on DCO-2 but not DCO-1) AND structural consistency (32
    tones in two banks of 16, every tone carrying all its parameters).
  - Or **checksum the export and verify it on import**, rejecting anything
    edited outside the app with a "corrupt file" message.

  Take the checksum. It is a fraction of the work, it cannot drift out of sync
  with the schema the way a hand-written validator would, and the app is where
  patches are meant to be edited anyway. Note it does NOT remove the need for
  the existing import guards — `isDecodeAllDefault` / `allPatchesIdentical` /
  `describeUnsupportedImport` still apply to WAV and JSON imports (trap #25).

- **Settings in a menu as well as the cogwheel (~1 hour).** Chris: "I didn't
  even notice the icon for the first few times I used the app." He suggests
  moving it to the Help menu.

  **Keep the cogwheel.** It sits above the PG-200 display because it belongs to
  the panel, and the panel is the app's whole visual argument; a settings item
  buried in a menu is not more discoverable for someone who already found the
  panel. But his complaint is real and it is about discovery, not placement.
  ADD a menu item that opens the same modal, leave the cogwheel alone. Help is
  the wrong home for it on macOS (it belongs under the app menu); put it where
  each platform expects and have both call the same handler.

- **Recent events window (~2 hours, ultra-low priority).** A small table of
  the capture log: date and time, tone or sequence, decode success or the error.
  The data is already in `library.captureLog` (capped at 30 — see below) and is
  already the first thing asked for when a capture fails, so surfacing it would
  save the "find library.json and paste me the captureLog" round trip. Chris
  rates it lowest himself.

**Closed by this feedback:** splitting `captureLog` into its own file. Chris
withdrew it once he learned the log is capped at 30 entries — "There is no
need to carve it off into a separate file." He had raised it after rescuing a
customer's app whose log had grown past 1 GB. The cap already does what he
wanted.

- **Window too tall for short screens (Windows, pre-existing).** Seen on the
  Vivobook 5 Dec 2026: the Tape Memory Save/Load buttons fall below the bottom
  edge and are clipped by the taskbar. Mechanism: `#left-panel` height is
  `calc(30px + (100vw - 370px) * 620 / 1050)`, so the panel art's height is
  driven by the window's WIDTH. A wide-but-short screen makes the art tall
  enough to push the hardware block off the bottom. Workaround today is
  Ctrl+Minus (View > 75%) or narrowing the window. Real fix: clamp zoom when
  the viewport is short, and persist it across launches. This is the
  long-standing "window slightly too big for small screens" item from the
  Windows port, now reproduced and explained.

- **About dialog title bar reads "jp-patches" on Windows (cosmetic).** Verified
  5 Dec 2026. The dialog's own title bar shows the raw app name. DO NOT fix by
  changing `app.setName('jp-patches')` in main.js:29 — that string builds the
  userData folder path, so changing it orphans every existing library.json.
  Fix by passing an explicit `title: 'JP Patches'` to the `dialog.showMessageBox`
  call in `showAboutDialog()`. macOS never shows this, so it can only be caught
  on Windows.

- **Publishing the win-preview tag silently breaks the Mac download button.**
  Happened for real on 5 Dec 2026. `relay/worker.js:231` sends `/download/mac`
  to `releases/latest/download/JP-Patches.dmg`. GitHub decides "latest" by the
  newest non-draft, non-prerelease release — so creating `vX.Y.Z-win-preview`
  AFTER `vX.Y.Z` makes the PREVIEW the latest, and it carries only the `.exe`.
  The Mac button then 302s to a GitHub 404, and the relay counts the press as
  a Mac download either way. Nothing surfaces the failure. Caught here only
  because the buttons were checked by hand after shipping. Note `v0.9.0-win-preview`
  was published the same way on 28 Nov with `prerelease=false`, so the Mac
  button was probably 404ing from then until 0.9.1 shipped on 4 Dec — worth
  checking the Mac numbers for that window in the metrics chat.
  **Fix (preferred):** create the preview release with `--prerelease`. GitHub
  then never treats it as latest, and the PC resolver is unaffected because
  `latestWinExeUrl` reads the full `/releases` list and regexes `tag_name`,
  which includes prereleases. **Fallback:** run `gh release edit vX.Y.Z --latest`
  after publishing the preview, which is what was done by hand this time.
  Either way, add a post-release assertion that
  `releases/latest/download/JP-Patches.dmg` resolves to the version just shipped.

- **Panel should fit HEIGHT as well as width (~half a day).** Today the panel's
  height is derived from the window's WIDTH alone — `#left-panel` and
  `#panel-host` are both `calc((100vw - 370px) * 620 / 1050)`, and
  `.seq-viz-*` rows at style.css:1016-1017 use the same formula. Nothing
  consults the available height, so on a wide-but-short screen the artwork
  grows tall enough to push the Tape Memory block off the bottom. That is the
  clipping bug, and the zoom clamp shipped 5 Dec only papers over it.
  **Fix:** derive the panel from whichever axis is tighter —
  `min(width-derived, available-height)` — so it can never exceed what the
  window can show. Resize stays OFF; the locked 1050x620 artwork and the
  370px left column stay as they are. This is NOT the full responsive
  rebuild (see below); it is the cheap change that retires the clipping
  class permanently.
  **Not in scope:** drag-to-resize. Daniel asked 7 Dec 2026 whether JP could
  react to a dragged window the way JUNO-Xtra does. It can, but that is a
  layout rebuild: the left column is hard-locked at 370px (width/min/max),
  two CSS comments tune sizes to "the fixed 1140px window", the file has
  exactly ONE media query and it is prefers-reduced-motion, and every modal
  positions against the panel. It would also largely replace the zoom system
  (autoZoomForScreen / applyZoomToWindow / persisted zoomFactor /
  setMinimumSize), which exists precisely BECAUSE resize is off. Several
  days, and it puts the app's central visual at risk. Do the height fit
  first and see whether the want survives it.

- **(Add new items here as they come up.)**
