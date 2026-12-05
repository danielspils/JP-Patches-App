// Daily download report — the side-effectful half (pure logic lives in
// scripts/download-report-lib.mjs). Driven by
// .github/workflows/download-report.yml, but runnable locally:
//
//   node scripts/download-report.mjs --dry-run     # print the email, touch nothing
//
// What it does:
//   1. tallies GitHub's per-asset download counts (>= v0.8.0)
//   2. reads the relay Worker's download-button + lending-library-borrow
//      counters (geo, and the site/GitHub split for downloads)
//   3. diffs all against .github/download-stats.json — the totals as of the
//      LAST REPORT, not the last run
//   4. prints the email body; writes the new snapshot unless --dry-run
//
// The email is sent (by the workflow) BEFORE the snapshot is committed, so a
// failed send leaves the snapshot untouched and tomorrow's run retries it.

import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import {
  ASSET_RE, tallyAssets, versionKey, diffSite, diffLibrary, renderBody, htmlBody, ctaBullet,
  historyRow, mergePressHistory, shouldStandDown,
} from './download-report-lib.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const REPO = flag('repo', process.env.GITHUB_REPOSITORY || 'danielspils/JP-Patches-App');
const SNAP = flag('snapshot', '.github/download-stats.json');
const HISTORY = flag('history', '.github/download-history.jsonl');
const PRESS_HISTORY = flag('press-history', '.github/press-history.jsonl');
const RELAY = flag('relay', 'https://lend.jx-3p.com');
const DRY = has('dry-run');

// READ THE SNAPSHOT AND DECIDE WHETHER TO STAND DOWN BEFORE TOUCHING THE
// NETWORK. A run that is not going to report should not call the GitHub API
// or the Worker at all, and keeping the gate here means it can be proved
// without either of them being reachable.
let snap = null;
try { snap = JSON.parse(readFileSync(SNAP, 'utf8')); } catch { /* first run */ }

// NOTHING IS WRITTEN ON THIS PATH. Advancing the baseline here would fold
// today's later downloads into a delta nobody ever reads, and they would never
// appear in a "since" block again.
if (shouldStandDown({ retry: has('retry'), lastSent: snap?.lastSent })) {
  console.log(`A report already went out today (${snap.lastSent}). Retry run standing down.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'send=false\n');
  process.exit(0);
}


// ── GitHub ────────────────────────────────────────────────────────────

const ghHeaders = {
  accept: 'application/vnd.github+json',
  'user-agent': 'jp-patches-download-report',
  'x-github-api-version': '2022-11-28',
  ...(process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}),
};

async function githubReleases() {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`,
      { headers: ghHeaders });
    if (!res.ok) throw new Error(`GitHub releases ${res.status} ${await res.text()}`);
    const rels = await res.json();
    out.push(...rels);
    if (rels.length < 100) break;
  }
  return out;
}

// ── relay Worker (best-effort — the report degrades, never fails) ──────

async function relay(path) {
  try {
    const res = await fetch(`${RELAY}${path}`, { signal: AbortSignal.timeout(10_000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// ── main ──────────────────────────────────────────────────────────────

const releases = await githubReleases();
const rows = releases.flatMap((r) => (r.assets || [])
  .map((a) => ({ tag: r.tag_name, name: a.name, count: a.download_count })));

const now = {
  macNew: tallyAssets(rows, ASSET_RE.macNew),
  macUpd: tallyAssets(rows, ASSET_RE.macUpd),
  pcNew: tallyAssets(rows, ASSET_RE.pcNew),
};

const first = !snap;

const prev = {
  macNew: Number(snap?.mac_new) || 0,
  macUpd: Number(snap?.mac_upd) || 0,
  pcNew: Number(snap?.pc_new) || 0,
};
const rawDelta = first
  ? { macNew: 0, macUpd: 0, pcNew: 0 }
  : { macNew: now.macNew - prev.macNew, macUpd: now.macUpd - prev.macUpd, pcNew: now.pcNew - prev.pcNew };

// ONLY THE CURRENT RELEASE COUNTS AS NEW (2026-12-05). Buttons and updater
// always serve the newest version (vX.Y.Z and its -win-preview twin), so a
// person almost never fetches an old one. Something walking the GitHub
// releases page does: on 29 Nov ~28 downloads landed on 0.8.9 and older the
// day 0.9.0 shipped, and on 5 Dec 7/11 saw one .exe on each of eleven old
// releases. The relay cannot see it. So the per-version counts of the newest
// version are kept in the snapshot (`cur`), and everything else is reported on
// its own line as old versions, never counted, never sending an email by
// itself. Lifetime and the history file keep the raw GitHub figures.
const curKey = Math.max(0, ...releases.map((r) => versionKey(r.tag_name)));
const curRows = rows.filter((r) => versionKey(r.tag) === curKey);
const nowCur = {
  macNew: tallyAssets(curRows, ASSET_RE.macNew),
  macUpd: tallyAssets(curRows, ASSET_RE.macUpd),
  pcNew: tallyAssets(curRows, ASSET_RE.pcNew),
};
// A snapshot from before this change has no `cur`. For that one run, credit
// the current release with as much of the raw delta as it can hold, which is
// exact unless old releases moved in the same window.
const clamp0 = (n) => Math.max(0, n);
const prevCur = snap?.cur && snap.cur.key === curKey ? snap.cur
  : snap && !snap.cur
    ? { macNew: clamp0(nowCur.macNew - rawDelta.macNew), macUpd: clamp0(nowCur.macUpd - rawDelta.macUpd),
        pcNew: clamp0(nowCur.pcNew - rawDelta.pcNew) }
    : { macNew: 0, macUpd: 0, pcNew: 0 };
const delta = first
  ? { macNew: 0, macUpd: 0, pcNew: 0 }
  : { macNew: nowCur.macNew - prevCur.macNew, macUpd: nowCur.macUpd - prevCur.macUpd, pcNew: nowCur.pcNew - prevCur.pcNew };
const old = {
  mac: Math.max(0, rawDelta.macNew - delta.macNew),
  macUpdate: Math.max(0, rawDelta.macUpd - delta.macUpd),
  pc: Math.max(0, rawDelta.pcNew - delta.pcNew),
};
old.total = old.mac + old.pc + old.macUpdate;
const totalNew = delta.macNew + delta.macUpd + delta.pcNew;

// Site clicks. `cur` is the Worker's whole retained window; the ?since=
// seeding query only feeds the very first report's lifetime baseline.
const sinceDay = String(snap?.updated || '').slice(0, 10).replace(/-/g, '');
const cur = await relay('/download/stats');
const fallback = sinceDay ? await relay(`/download/stats?since=${sinceDay}`) : cur;
const site = cur ? diffSite(snap?.site, cur, fallback || cur) : null;

// The by-country display window: a rolling last-7-calendar-days query against
// the Worker's day-granular keys. Deliberately NOT snapshot-based — the label
// says exactly what the window is, so overlap between consecutive emails is
// fine, and a 7-day span absorbs GitHub's hours-long download-count lag that
// made a same-window click column disagree with the download delta.
const weekDay = new Date(Date.now() - 7 * 86_400_000)
  .toISOString().slice(0, 10).replace(/-/g, '');
const week = await relay(`/download/stats?since=${weekDay}`);

// Lending-library borrows — the same snapshot-diff dance as site clicks, from
// the Worker's /borrow/stats counters. A SEPARATE metric, never netted against
// downloads. `library` is null when the Worker is unreachable or the endpoint
// isn't deployed yet (the borrow section simply doesn't render).
const libCur = await relay('/borrow/stats');
const libFallback = sinceDay ? await relay(`/borrow/stats?since=${sinceDay}`) : libCur;
const library = libCur ? diffLibrary(snap?.library, libCur, libFallback || libCur) : null;

// New installs, from first-launch pings. Absent or unreadable → null, and
// the section simply does not print.
const pingWeek = await relay(`/ping/stats?since=${weekDay}`);
const installs = pingWeek && pingWeek.installs ? pingWeek.installs : null;

const report = renderBody({
  installs,
  old,
  // Raw ISO — renderBody formats it into the "SINCE 17 AUG" header itself.
  // We only email on activity, so "since the last report" is literally
  // "since the last new downloads".
  prevDate: snap?.updated || '',
  delta,
  lifetime: now,
  // When the live /download/stats fetch fails but the snapshot already holds
  // an accumulated lifetime table, degrade instead of rendering "none": pass
  // the stored totals with stale:true so renderBody can label them plainly.
  // The 7-day window stays live-only (no snapshot equivalent), and the
  // snapshot itself is never advanced from a failed fetch (see the write
  // below, which keeps snap.site when site is null).
  site: site
    ? { week: week?.byCountry || null, window: site.window.byCountry || null, lifetime: site.lifetime }
    : snap?.site?.lifetimeByCountry
      ? { week: week?.byCountry || null, window: null,
          lifetime: { ...snap.site.lifetime, byCountry: snap.site.lifetimeByCountry }, stale: true }
      : null,
  library: library ? { window: library.window, lifetime: library.lifetime } : null,
});

// The two multipart/alternative parts. The footer CTAs (site metrics page,
// then GoatCounter — JP's declared footer exception) follow HOW THIS IS
// COUNTED: plain appends phrase + URL lines; htmlBody appends inline anchors.
const body = `${report}\n${ctaBullet()}\n`;
const html = htmlBody(report);

process.stdout.write(body);

// New library borrows this window count as activity too — a borrow-only day
// still sends. Only an EXACT window (a stored library baseline to subtract)
// can trigger a send; the seeding run's approximate ?since= figure never does.
const borrowNew = library && library.window.exact
  ? library.window.patches + library.window.sequences + library.window.unknown
  : 0;

// The first report that carries library data has a download baseline but no
// library baseline yet. Commit silently (no email) so it seeds snapshot.library
// — the next borrow day then has an exact baseline and can trigger on its own.
const librarySeeding = Boolean(library && !snap?.library);

// Email only when there's something new; commit the snapshot when we report
// (or to seed the very first baseline, or the library baseline).
const send = !first && (totalNew > 0 || borrowNew > 0);
const commit = first || send || librarySeeding;

const reportDate = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

// Baseline advances ONLY when we report. The workflow already gates the git
// commit on `commit`, so an ungated write never became durable — but gating
// the write too means even a local (non-CI) suppressed run can't move the
// file, and the invariant lives in one obvious place.
if (!DRY && commit) {
  writeFileSync(SNAP, `${JSON.stringify({
    mac_new: now.macNew,
    mac_upd: now.macUpd,
    pc_new: now.pcNew,
    cur: { key: curKey, ...nowCur },
    updated: reportDate,
    // The date an email actually went out, which is NOT `updated` — the first
    // run and a library-seeding run both write a snapshot and send nothing.
    // --retry reads this and only this.
    lastSent: send ? reportDate : (snap?.lastSent || null),
    // Worker counters as of this report. Absent when the Worker was
    // unreachable — keep the old block so the next run still has a baseline.
    site: site ? site.nextSite : snap?.site,
    // Same for the library-borrow baseline.
    library: library ? library.nextLibrary : snap?.library,
  }, null, 0)}\n`);

  // Append one row to the permanent history on the same report days. The
  // snapshot is overwritten each report; this file only grows, so it's the
  // durable, chartable download time series. The workflow git-adds both.
  appendFileSync(HISTORY,
    `${historyRow({
      date: reportDate.slice(0, 10),
      delta: rawDelta,
      lifetime: now,
      borrow: library ? { window: library.window, lifetime: library.lifetime } : null,
    })}\n`);
}

// ── daily press archive ───────────────────────────────────────────────
// The Worker's dl: day keys expire after 90 days; this file is the permanent
// per-day, per-country press record (backfilled 2026-09-24 from the keys
// still in KV — counting began 2026-07-15, nothing had expired). Runs every
// non-dry run, report day or not: presses move on quiet days too, and the
// merge is idempotent (complete days only, never rewritten). A day with no
// presses gets NO line — absence means zero, not missing.
if (!DRY) {
  const seriesRes = await relay('/download/series');
  if (seriesRes && seriesRes.days) {
    let existing = [];
    try { existing = readFileSync(PRESS_HISTORY, 'utf8').trim().split('\n'); } catch { /* first run */ }
    const todayKey = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const { lines, added } = mergePressHistory(existing, seriesRes.days, todayKey);
    if (added > 0) {
      writeFileSync(PRESS_HISTORY, `${lines.join('\n')}\n`);
      console.error(`press archive: +${added} day${added === 1 ? '' : 's'} (${lines.length} total)`);
    }
  } else {
    console.error('press archive: /download/series unreachable — nothing appended (next run self-heals)');
  }
}

if (process.env.GITHUB_OUTPUT) {
  // Both parts of the multipart/alternative email: `body` (text/plain) and
  // `html` (the same body wrapped in one <pre>). The workflow passes them
  // to action-send-mail as `body` and `html_body`.
  appendFileSync(process.env.GITHUB_OUTPUT,
    `send=${send}\ncommit=${commit}\n`
    + `body<<BODY_EOF\n${body}BODY_EOF\n`
    + `html<<HTML_EOF\n${html}\nHTML_EOF\n`);
}

process.stderr.write(`deltas — mac:${delta.macNew} upd:${delta.macUpd} pc:${delta.pcNew} `
  + `| site window mac:${site?.window.mac ?? 'n/a'} pc:${site?.window.pc ?? 'n/a'} `
  + `| borrow window pat:${library?.window.patches ?? 'n/a'} seq:${library?.window.sequences ?? 'n/a'} `
  + `| send=${send} commit=${commit}${DRY ? ' (dry run)' : ''}\n`);
