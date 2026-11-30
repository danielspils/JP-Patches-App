'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

const {
  canonicalJson,
  buildEnvelope,
  describeBackupProblem,
  backupFilename,
  BACKUP_FORMAT,
} = require('../renderer/backup-file.js');

const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const envelopeFor = (library, over = {}) => buildEnvelope({
  library,
  appVersion: '0.9.0',
  createdAt: '2026-11-29T00:00:00.000Z',
  checksum: sha(canonicalJson(library)),
  ...over,
});

// --- canonicalJson ---------------------------------------------------------

test('canonicalJson — key order does not change the output', () => {
  const a = { b: 1, a: 2, c: { z: 1, y: 2 } };
  const b = { c: { y: 2, z: 1 }, a: 2, b: 1 };
  assert.equal(canonicalJson(a), canonicalJson(b));
});

test('canonicalJson — array order DOES change the output', () => {
  // Order is data for banks, slots and sequence pages.
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
});

test('canonicalJson — a changed value changes the output', () => {
  assert.notEqual(canonicalJson({ a: 1 }), canonicalJson({ a: 2 }));
});

test('canonicalJson — handles null, nesting and empties', () => {
  assert.equal(canonicalJson(null), 'null');
  assert.equal(canonicalJson({}), '{}');
  assert.equal(canonicalJson([]), '[]');
  assert.equal(canonicalJson({ a: [{ b: null }] }), '{"a":[{"b":null}]}');
});

// --- round trip ------------------------------------------------------------

test('a freshly built envelope verifies', () => {
  const library = { schemaVersion: 1, packages: [{ name: 'Mine' }] };
  const env = envelopeFor(library);
  assert.equal(env.format, BACKUP_FORMAT);
  assert.equal(describeBackupProblem(env, sha(canonicalJson(env.library))), null);
});

test('an envelope verifies after a JSON round trip', () => {
  // The real path: written to disk, read back, parsed. Key order may differ.
  const library = { b: 1, a: { d: 4, c: 3 } };
  const env = JSON.parse(JSON.stringify(envelopeFor(library)));
  assert.equal(describeBackupProblem(env, sha(canonicalJson(env.library))), null);
});

// --- the tamper cases Chris warned about -----------------------------------

test('an edited library is rejected and the message says so', () => {
  const env = envelopeFor({ packages: [{ name: 'Mine' }] });
  env.library.packages[0].name = 'Edited By Hand';
  const problem = describeBackupProblem(env, sha(canonicalJson(env.library)));
  assert.match(problem, /changed/i);
});

test('a stripped checksum is rejected, not silently accepted', () => {
  const env = envelopeFor({ a: 1 });
  delete env.checksum;
  assert.match(describeBackupProblem(env, sha(canonicalJson(env.library))), /checksum/i);
});

test('an emptied library is rejected', () => {
  const env = envelopeFor({ a: 1 });
  env.library = null;
  assert.match(describeBackupProblem(env, 'whatever'), /missing its library/i);
});

// --- not-a-backup cases ----------------------------------------------------

test('some other JSON file is rejected', () => {
  assert.match(describeBackupProblem({ hello: 'world' }, 'x'), /isn.t a JP Patches backup/i);
  assert.match(describeBackupProblem(null, 'x'), /isn.t a JP Patches backup/i);
  assert.match(describeBackupProblem([1, 2, 3], 'x'), /isn.t a JP Patches backup/i);
});

test('a raw library.json is rejected — it has no envelope', () => {
  // Plausible user move: point Restore at library.json itself.
  assert.match(describeBackupProblem({ schemaVersion: 1, packages: [] }, 'x'),
    /isn.t a JP Patches backup/i);
});

test('a backup from a future version is rejected with an upgrade message', () => {
  const env = envelopeFor({ a: 1 }, { });
  env.formatVersion = 99;
  assert.match(describeBackupProblem(env, sha(canonicalJson(env.library))), /newer version/i);
});

// --- filename --------------------------------------------------------------

test('backupFilename — sortable, no characters Windows rejects', () => {
  const name = backupFilename(new Date(2026, 10, 29, 9, 5));
  assert.equal(name, 'JP-Patches-backup-2026-11-29-0905.json');
  assert.ok(!/[:\\/?*"<>|\s]/.test(name));
});
