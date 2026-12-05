'use strict';

// scripts/check-electron.mjs is the guard that stops a build from packaging an
// Electron runtime other than the one package.json pins (node_modules once held
// 45.3.0 while package.json pinned ^35). A guard is only worth having if it is
// seen to FAIL, so each failing case is pinned here against a throwaway tree.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'check-electron.mjs');

// Build a fake package.json + node_modules/electron and run the guard on it.
// `dist` is the contents of dist/version, or null for "no dist/ at all".
function run({ pin, dist }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-electron-'));
  const pkg = path.join(dir, 'package.json');
  const electronDir = path.join(dir, 'node_modules', 'electron');
  fs.mkdirSync(electronDir, { recursive: true });
  fs.writeFileSync(pkg, JSON.stringify({ devDependencies: pin == null ? {} : { electron: pin } }));
  if (dist !== null) {
    fs.mkdirSync(path.join(electronDir, 'dist'));
    fs.writeFileSync(path.join(electronDir, 'dist', 'version'), dist);
  }
  const r = spawnSync(process.execPath, [SCRIPT], {
    env: { ...process.env, CHECK_ELECTRON_DIR: electronDir, CHECK_ELECTRON_PKG: pkg },
    encoding: 'utf8',
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return r;
}

test('passes when dist/version equals the pinned version', () => {
  const r = run({ pin: '45.6.1', dist: '45.6.1\n' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Electron 45\.6\.1 installed/);
});

test('fails when dist/ is absent (Electron 42+ does not download on install)', () => {
  const r = run({ pin: '45.6.1', dist: null });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no Electron binary/);
  assert.match(r.stderr, /install\.js/);
});

test('fails when the installed binary is a different version than the pin', () => {
  const r = run({ pin: '45.6.1', dist: '45.3.0' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /installed Electron binary is 45\.3\.0 but package\.json pins 45\.6\.1/);
});

test('fails on a floating pin (caret or tilde) — a runtime major must not float', () => {
  for (const pin of ['^45.6.1', '~45.6.1', '^35.0.0']) {
    const r = run({ pin, dist: '45.6.1' });
    assert.equal(r.status, 1, pin);
    assert.match(r.stderr, /exact version/);
  }
});

test('fails when package.json has no electron entry', () => {
  const r = run({ pin: null, dist: '45.6.1' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no devDependencies\.electron/);
});
