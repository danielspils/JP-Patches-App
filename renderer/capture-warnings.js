// 4-state warning ladder for the Record-from-JX capture loop.
//
// Pure thresholds + messages + classifier extracted from app.js's
// tickMeter so they're trivially unit-testable in isolation. The
// runtime caller (tickMeter) still owns the level-meter raf loop and
// the statusText DOM mutation; this module just answers the question
// "given these live metrics, what warning state should we be in?"
//
// Loaded via <script> in renderer/index.html before app.js so the
// global helpers (classifyCaptureWarning, CAPTURE_WARN_COPY, etc.)
// are visible at app.js execution time.
//
// State machine (priority order, highest first):
//
//   clipping              live peak ≥ 0.95
//                         → "lower INPUT GAIN" (Roland red)
//   no-signal-escalated   elapsedMs > 20000 && totalSignalMs < 200
//                         → "check device + cable + JX is on" (Roland red)
//   no-signal             elapsedMs > 8000  && runningPeak < 0.03
//                         → "press Save on the JX" (amber)
//   quiet                 elapsedMs > 6000  && runningPeak < 0.15
//                         && NOT fskSeen
//                         → "JP will boost it on decode" (amber)
//   null                  otherwise — no warning
//
// `fskSeen` (2026-11-28) suppresses the quiet warning once real FSK has
// been detected in this capture. Windows input runs around 0.086 at the
// 2x default gain (trap #32) — permanently under the 0.15 quiet
// threshold — so every Windows user saw that warning on every successful
// capture. Chris's own written procedure tells readers to ignore it
// twice (docs/user-feedback.md), which is the worst thing a warning can
// train people to do. Level is only worth mentioning when the dump ISN'T
// arriving; once the frequency gate says it is, loudness is moot. The
// caller latches it, because fskLive drops during the inter-bank pilot
// and an unlatched flag would make the warning flicker back mid-dump.
//
// Each state auto-clears as soon as the underlying condition resolves
// (the classifier is pure; the raf loop calls it every frame and
// compares to the previous state to decide whether to update the DOM).

(function () {
  'use strict';

  // Numeric thresholds — exposed so tests can reference them and
  // future tweaks have a single source of truth.
  const CAPTURE_WARN_THRESHOLDS = Object.freeze({
    CLIPPING_PEAK:                  0.95,
    NO_SIGNAL_ESCALATED_ELAPSED_MS: 20000,
    NO_SIGNAL_ESCALATED_TOTAL_MS:   200,
    NO_SIGNAL_ELAPSED_MS:           8000,
    NO_SIGNAL_RUNNING_PEAK:         0.03,
    QUIET_ELAPSED_MS:               6000,
    QUIET_RUNNING_PEAK:             0.15,
  });

  // User-facing message for each state. Keep wording aligned with the
  // design-system doc's tone (concrete actionable instructions, not
  // jargon).
  // Copy reworked for the auto-decode world (2026-06-14): JP picks the
  // capture gain and boosts at decode, so the clipping/quiet warnings no
  // longer tell the user to turn a (now-hidden) gain knob. They're calm,
  // informational — JP will try regardless and recover on failure. The
  // no-signal warnings stay actionable (something is genuinely wrong).
  const CAPTURE_WARN_COPY = Object.freeze({
    'clipping':            '⚠ CLIPPING — input gain is high and may fail to decode. JP will try; if it can\'t, you\'ll be asked to recalibrate.',
    'no-signal-escalated': '⚠ No audio detected after 20 s. Check that the right INPUT DEVICE is selected, your cable is connected, and the JX is on. Click Cancel to try again.',
    'no-signal':           '⚠ No audio detected yet. Press Save on the JX-3P, or check your cable / input device selection above.',
    'quiet':               'Signal is quiet and no dump detected yet — JP will boost it on decode.',
  });

  // Color for each state. Roland red = severe (action required now),
  // amber = informational (worth fixing but not yet ruining the capture).
  const CAPTURE_WARN_COLOR = Object.freeze({
    'clipping':            '#b94a2e',
    'no-signal-escalated': '#b94a2e',
    'no-signal':           '#c39a3a',
    'quiet':               '#c39a3a',
  });

  // Pure classifier — given the live capture metrics, returns the
  // warning state key (or null for "no warning"). Pure function;
  // safe to call from the raf loop every frame.
  //
  //   peak         current live peak (0..1) of the most recent meter sample
  //   runningPeak  modal-scoped max-of-all-peaks (0..1)
  //   elapsedMs    ms since startRecording() began
  //   totalSignalMs cumulative ms where peak > SIGNAL_THRESHOLD_LIVE
  //   fskSeen      true once real FSK has been detected this capture
  //                (latched by the caller). Omit it and behaviour is
  //                unchanged, so old callers and tests still hold.
  //
  // Returns one of: 'clipping' | 'no-signal-escalated' | 'no-signal' | 'quiet' | null
  /**
   * @typedef {'clipping' | 'no-signal-escalated' | 'no-signal' | 'quiet'} CaptureWarn
   */

  /**
   * Classify the current capture state into one of four warning levels
   * (or null = no warning). Pure — safe to call every raf frame. See
   * module header for the priority ladder.
   *
   * @param {Object} args
   * @param {number} args.peak           Current frame peak in [0, 1]
   * @param {number} args.runningPeak    Modal-scoped max-of-all-peaks in [0, 1]
   * @param {number} args.elapsedMs      Ms since startRecording() began
   * @param {number} args.totalSignalMs  Cumulative ms above signalThreshold
   * @param {boolean} [args.fskSeen]     True once real FSK has been seen
   *                                     this capture (latched by caller)
   * @returns {CaptureWarn | null}
   */
  function classifyCaptureWarning({ peak, runningPeak, elapsedMs, totalSignalMs, fskSeen }) {
    const t = CAPTURE_WARN_THRESHOLDS;
    if (peak >= t.CLIPPING_PEAK)                              return 'clipping';
    if (elapsedMs > t.NO_SIGNAL_ESCALATED_ELAPSED_MS
        && totalSignalMs < t.NO_SIGNAL_ESCALATED_TOTAL_MS)    return 'no-signal-escalated';
    if (elapsedMs > t.NO_SIGNAL_ELAPSED_MS
        && runningPeak < t.NO_SIGNAL_RUNNING_PEAK)            return 'no-signal';
    // Quiet is only worth saying while nothing is coming through. Once the
    // frequency gate has seen real FSK, a low level is just a quiet rig.
    if (!fskSeen
        && elapsedMs > t.QUIET_ELAPSED_MS
        && runningPeak < t.QUIET_RUNNING_PEAK)                return 'quiet';
    return null;
  }

  // Module API — exposed as window globals (browser) and module.exports
  // (Node, for tests).
  if (typeof window !== 'undefined') {
    window.classifyCaptureWarning   = classifyCaptureWarning;
    window.CAPTURE_WARN_COPY        = CAPTURE_WARN_COPY;
    window.CAPTURE_WARN_COLOR       = CAPTURE_WARN_COLOR;
    window.CAPTURE_WARN_THRESHOLDS  = CAPTURE_WARN_THRESHOLDS;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      classifyCaptureWarning,
      CAPTURE_WARN_COPY,
      CAPTURE_WARN_COLOR,
      CAPTURE_WARN_THRESHOLDS,
    };
  }
})();
