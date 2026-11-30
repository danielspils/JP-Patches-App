'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { toRow, toRows, describeResult, isGoodCapture, formatWhen, EMPTY_MESSAGE } =
  require('../renderer/recent-events.js');

test('toRows — newest first', () => {
  const rows = toRows([
    { timestamp: '2026-11-01T10:00:00.000Z', kind: 'tone' },
    { timestamp: '2026-11-02T10:00:00.000Z', kind: 'tone' },
  ]);
  assert.equal(rows.length, 2);
  assert.match(rows[0].when, /2026-11-02/);
});

test('toRows — does not mutate the caller’s log', () => {
  // It reverses for display; the real captureLog must stay oldest-first.
  const log = [{ timestamp: 'a' }, { timestamp: 'b' }];
  toRows(log);
  assert.equal(log[0].timestamp, 'a');
});

test('toRows — tolerates a missing or non-array log', () => {
  assert.deepEqual(toRows(undefined), []);
  assert.deepEqual(toRows(null), []);
  assert.deepEqual(toRows({}), []);
});

test('toRow — a successful tone capture', () => {
  const row = toRow({
    timestamp: '2026-11-28T17:46:19.748Z',
    kind: 'tone',
    decode: 'success',
    populatedPatches: 32,
    deviceLabel: 'KT USB Audio (31b2:2024)',
  });
  assert.equal(row.kind, 'Tones');
  assert.equal(row.ok, true);
  assert.equal(row.result, 'Decoded 32 patches');
  assert.equal(row.device, 'KT USB Audio (31b2:2024)');
});

test('toRow — a sequence capture is labelled Sequence', () => {
  assert.equal(toRow({ kind: 'sequence' }).kind, 'Sequence');
});

test('toRow — anything that is not a sequence reads as Tones', () => {
  assert.equal(toRow({ kind: 'tone' }).kind, 'Tones');
  assert.equal(toRow({}).kind, 'Tones');
});

test('toRow — an entry from an unknown shape still produces a row', () => {
  // Entries are written by many app versions; never drop one.
  const row = toRow({});
  assert.ok(row.when);
  assert.equal(row.ok, false);
  assert.equal(row.device, '');
});

test('toRow — handles null without throwing', () => {
  assert.doesNotThrow(() => toRow(null));
  assert.doesNotThrow(() => toRow(undefined));
});

test('describeResult — a decode that failed shows the reason', () => {
  assert.equal(describeResult({ decode: 'checksum failure' }), 'checksum failure');
});

test('describeResult — no decode field at all', () => {
  assert.match(describeResult({}), /didn.t decode/i);
});

test('describeResult — success without a count still reads as decoded', () => {
  assert.equal(describeResult({ decode: 'success' }), 'Decoded');
});

test('describeResult — a sequence capture reports pages', () => {
  assert.equal(describeResult({ decode: 'success', populatedPages: 8 }), 'Decoded 8 pages');
});

test('describeResult — zero does not read like a result', () => {
  // 0 patches is the all-default decode of trap #31: decode says success and
  // nothing arrived. "Decoded 0 patches" reads like an outcome; it wasn't one.
  assert.equal(describeResult({ decode: 'success', populatedPatches: 0 }),
    'Decoded, but no patches');
  assert.equal(describeResult({ decode: 'success', populatedPages: 0 }),
    'Decoded, but no pages');
});

test('describeResult — singular counts are not pluralised', () => {
  assert.equal(describeResult({ decode: 'success', populatedPages: 1 }), 'Decoded 1 page');
  assert.equal(describeResult({ decode: 'success', populatedPatches: 1 }), 'Decoded 1 patch');
});

// --- isGoodCapture: the green/red decision ---------------------------------

test('isGoodCapture — an empty decode is NOT good, however success it claims', () => {
  assert.equal(isGoodCapture({ decode: 'success', populatedPatches: 0 }), false);
  assert.equal(isGoodCapture({ decode: 'success', populatedPages: 0 }), false);
});

test('isGoodCapture — a populated decode is good', () => {
  assert.equal(isGoodCapture({ decode: 'success', populatedPatches: 32 }), true);
  assert.equal(isGoodCapture({ decode: 'success', populatedPages: 8 }), true);
});

test('isGoodCapture — a failed decode is never good', () => {
  assert.equal(isGoodCapture({ decode: 'checksum failure', populatedPatches: 32 }), false);
  assert.equal(isGoodCapture({}), false);
  assert.equal(isGoodCapture(null), false);
});

test('isGoodCapture — an old entry with no count is taken at its word', () => {
  // Entries predating the count field shouldn't be painted as failures.
  assert.equal(isGoodCapture({ decode: 'success' }), true);
});

test('toRow — an empty decode is flagged, not shown as a win', () => {
  const row = toRow({ decode: 'success', populatedPatches: 0, kind: 'tone' });
  assert.equal(row.ok, false);
  assert.match(row.result, /no patches/);
});

test('formatWhen — a bad timestamp falls back to the raw string', () => {
  assert.equal(formatWhen('not a date'), 'not a date');
});

test('formatWhen — a missing timestamp shows a dash, not Invalid Date', () => {
  assert.equal(formatWhen(undefined), '—');
  assert.equal(formatWhen(''), '—');
});

test('EMPTY_MESSAGE is a sentence, not a shrug', () => {
  assert.match(EMPTY_MESSAGE, /No tape memory captures yet/);
});
