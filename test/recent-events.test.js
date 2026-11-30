'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { toRow, toRows, describeResult, formatWhen, EMPTY_MESSAGE } =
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

test('describeResult — zero is reported, not treated as missing', () => {
  // 0 patches is the all-default decode that trap #31 warns about: the most
  // important row in the table, and the easiest to lose to a falsy check.
  assert.equal(describeResult({ decode: 'success', populatedPatches: 0 }), 'Decoded 0 patches');
});

test('formatWhen — a bad timestamp falls back to the raw string', () => {
  assert.equal(formatWhen('not a date'), 'not a date');
});

test('formatWhen — a missing timestamp shows a dash, not Invalid Date', () => {
  assert.equal(formatWhen(undefined), '—');
  assert.equal(formatWhen(''), '—');
});

test('EMPTY_MESSAGE is a sentence, not a shrug', () => {
  assert.match(EMPTY_MESSAGE, /No captures recorded yet/);
});
