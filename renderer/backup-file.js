// Backup-file envelope: shape, canonical serialization, and the checks that
// decide whether a file is safe to restore. Pure — no fs, no dialogs, no DOM —
// so main.js and the unit tests can both use it.
//
// Chris asked for Backup/Restore (docs/user-feedback.md, 29 Nov 2026). He was
// hand-copying library.json out of AppData to cloud, USB and paper, because
// some of his patches were used on a published LP.
//
// He also warned, from having cleaned up after it: "Users like to tinker with
// exported files if they can and nearly always manage to break them in the
// process." His two options were field-by-field validation (parameter ranges,
// bank structure) or a checksum that rejects anything edited outside the app.
//
// We took the checksum. Validation would have to mirror every rule in the
// patch schema and would silently drift out of date the first time a schema
// changed; the checksum cannot drift, because it is computed over whatever
// the app wrote. It also gives a far better failure: "this file was edited"
// instead of a list of field errors the user can't act on.
//
// The checksum is NOT security. It stops honest accidents, not a determined
// person — anyone can recompute it. That is the right trade: the threat here
// is a well-meaning user with a text editor.
(function () {
  'use strict';

  const BACKUP_FORMAT  = 'jp-patches-backup';
  const BACKUP_VERSION = 1;

  // Stable stringify: object keys sorted at every level, so the checksum
  // depends on the DATA and not on the order JSON.stringify happened to walk
  // it in. Without this, a library that round-trips through a different key
  // order would fail its own checksum.
  //
  // Arrays keep their order — order IS data for banks, slots and pages.
  function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const k of keys) {
      if (value[k] === undefined) continue;        // JSON.stringify drops these; match that
      parts.push(JSON.stringify(k) + ':' + canonicalJson(value[k]));
    }
    return '{' + parts.join(',') + '}';
  }

  // The envelope written to disk. `checksum` is computed by the caller over
  // canonicalJson(library) — main.js uses Node's crypto for a real SHA-256
  // rather than something hand-rolled in here.
  function buildEnvelope({ library, appVersion, createdAt, checksum }) {
    return {
      format:        BACKUP_FORMAT,
      formatVersion: BACKUP_VERSION,
      appVersion:    appVersion || null,
      createdAt:     createdAt  || null,
      checksum,
      library,
    };
  }

  // Why a parsed file can't be restored, as a sentence for the user, or null
  // when it is fine. One message per cause — a user who edited the file needs
  // to hear THAT, not a parser error.
  //
  // `recomputedChecksum` is the caller's hash of canonicalJson(parsed.library).
  function describeBackupProblem(parsed, recomputedChecksum) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'That file isn’t a JP Patches backup.';
    }
    if (parsed.format !== BACKUP_FORMAT) {
      return 'That file isn’t a JP Patches backup.';
    }
    if (parsed.formatVersion > BACKUP_VERSION) {
      return 'That backup was made by a newer version of JP Patches. '
        + 'Update the app and try again.';
    }
    if (!parsed.library || typeof parsed.library !== 'object' || Array.isArray(parsed.library)) {
      return 'That backup is missing its library data.';
    }
    if (typeof parsed.checksum !== 'string' || !parsed.checksum) {
      return 'That backup has no checksum, so it can’t be verified.';
    }
    if (parsed.checksum !== recomputedChecksum) {
      // The message names editing specifically, because that is what it
      // nearly always is — see the module header.
      return 'That backup doesn’t match its checksum, so it has been changed '
        + 'since JP Patches wrote it. Patches and sequences are best edited in '
        + 'the app; restoring an edited file could load broken data.';
    }
    return null;
  }

  // Suggested filename for the save dialog: sortable, no spaces, no colons
  // (Windows rejects those), and obvious a year later.
  function backupFilename(date) {
    const d = date instanceof Date ? date : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `JP-Patches-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      + `-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  }

  const exported = {
    BACKUP_FORMAT,
    BACKUP_VERSION,
    canonicalJson,
    buildEnvelope,
    describeBackupProblem,
    backupFilename,
  };
  if (typeof window !== 'undefined') Object.assign(window, exported);
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})();
