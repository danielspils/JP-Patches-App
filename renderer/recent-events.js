// Rows for the Recent Captures window: turn raw library.captureLog entries
// into what a person reads. Pure — no DOM — so the formatting is testable and
// the modal stays a dumb renderer of these rows.
//
// Chris asked for this (docs/user-feedback.md, 29 Nov 2026): "a pop-up window
// with a little table showing: date and time, type of load (tone or sequence),
// and either that the decode was successful or the error message." He rated it
// his lowest priority. It earns its place anyway, because captureLog is the
// FIRST thing asked for when a capture fails, and today getting it means
// talking a user through finding library.json inside a system folder.
//
// The log is capped at 30 entries by the writer in app.js. That cap is also
// the answer to Chris's worry about log files growing without limit — he had
// once had to rescue a customer's app whose log had passed 1 GB.
(function () {
  'use strict';

  // One captureLog entry -> one display row.
  //
  // Entries are written by different versions of the app over time, so every
  // field is treated as optional. A row that can't be read still appears, with
  // what is known — a user debugging a failure should never be shown fewer
  // rows than the log holds.
  function toRow(entry) {
    const e = entry || {};
    return {
      when:    formatWhen(e.timestamp),
      kind:    e.kind === 'sequence' ? 'Sequence' : 'Tones',
      ok:      isGoodCapture(e),
      result:  describeResult(e),
      device:  typeof e.deviceLabel === 'string' ? e.deviceLabel : '',
    };
  }

  // `decode: 'success'` is NOT enough to call a capture good. A decode can
  // report success and still land nothing — 32 default patches, zero
  // populated — which is the silent empty decode of trap #31. A row like that
  // must not read as a win; it is the row someone is hunting for.
  function isGoodCapture(entry) {
    const e = entry || {};
    if (e.decode !== 'success') return false;
    if (typeof e.populatedPatches === 'number') return e.populatedPatches > 0;
    if (typeof e.populatedPages === 'number')   return e.populatedPages > 0;
    return true;    // older entries carry no count; don't invent a failure
  }

  // Newest first — the run you just did is the one you came to look at.
  // The log is stored oldest-first (push + shift).
  function toRows(captureLog) {
    if (!Array.isArray(captureLog)) return [];
    return captureLog.slice().reverse().map(toRow);
  }

  function describeResult(entry) {
    const e = entry || {};
    if (e.decode === 'success') {
      // The count is what actually proves a good capture — see isGoodCapture.
      // Zero gets its own wording: "Decoded 0 patches" reads like a result,
      // and this was not one.
      if (typeof e.populatedPatches === 'number') {
        return e.populatedPatches === 0
          ? 'Decoded, but no patches'
          : `Decoded ${plural(e.populatedPatches, 'patch', 'patches')}`;
      }
      if (typeof e.populatedPages === 'number') {
        return e.populatedPages === 0
          ? 'Decoded, but no pages'
          : `Decoded ${plural(e.populatedPages, 'page', 'pages')}`;
      }
      return 'Decoded';
    }
    if (typeof e.decode === 'string' && e.decode && e.decode !== 'success') {
      return e.decode;
    }
    return 'Didn’t decode';
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
  }

  // Local time, short, no seconds. Falls back to the raw string rather than
  // showing "Invalid Date" if an old entry carries something unexpected.
  function formatWhen(iso) {
    if (typeof iso !== 'string' || !iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
      + `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // What the window says when there is nothing to show. Distinguishing "never
  // captured" from "no log" is not worth it to a user; both mean the same
  // thing to them.
  const EMPTY_MESSAGE = 'No tape memory captures yet. '
    + 'Saving patches or a sequence from the JX-3P adds a line here.';

  const exported = { toRow, toRows, describeResult, isGoodCapture, formatWhen, EMPTY_MESSAGE };
  if (typeof window !== 'undefined') Object.assign(window, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})();
