// Fail loudly when the Electron binary on disk is not the one package.json pins.
//
//   node scripts/check-electron.mjs            (npm run check-electron)
//
// Electron 42+ no longer downloads its binary in a postinstall script, so
// `npm install` can succeed with NO binary in node_modules/electron/dist, and
// node_modules once held 45.3.0 while package.json pinned ^35 — a build that
// would have shipped the wrong runtime. This compares dist/version (the binary
// that electron-builder will actually package) against package.json, and fails
// when dist/ is absent. Run at the start of dist, dist:unsigned and dist:win.
//
// Fixes it prints: `node node_modules/electron/install.js` fetches the binary
// for the version in node_modules/electron/package.json; if that package itself
// is the wrong version, `npm install` first.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON_DIR = process.env.CHECK_ELECTRON_DIR || path.join(ROOT, 'node_modules', 'electron');
const PKG = process.env.CHECK_ELECTRON_PKG || path.join(ROOT, 'package.json');

function fail(lines) {
  console.error('\n❌ check-electron: ' + lines[0]);
  for (const l of lines.slice(1)) console.error('   ' + l);
  console.error('');
  process.exit(1);
}

const pinned = JSON.parse(fs.readFileSync(PKG, 'utf8')).devDependencies?.electron;
if (!pinned) fail(['package.json has no devDependencies.electron.']);
if (!/^\d+\.\d+\.\d+$/.test(pinned)) {
  fail([`package.json pins electron as "${pinned}" — it must be an exact version (no ^ or ~).`]);
}

const distVersion = path.join(ELECTRON_DIR, 'dist', 'version');
if (!fs.existsSync(distVersion)) {
  fail([
    `no Electron binary at ${path.relative(ROOT, distVersion)} (package.json pins ${pinned}).`,
    'Electron 42+ does not download it on install. Run:',
    'node node_modules/electron/install.js',
  ]);
}

const installed = fs.readFileSync(distVersion, 'utf8').trim().replace(/^v/, '');
if (installed !== pinned) {
  fail([
    `installed Electron binary is ${installed} but package.json pins ${pinned}.`,
    'Run: npm install && node node_modules/electron/install.js',
    '(if the binary stays stale, delete node_modules/electron/dist first)',
  ]);
}

console.log(`✓ Electron ${installed} installed, matches package.json`);
