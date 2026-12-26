// JP Patches — lending relay (Cloudflare Worker)
//
// The one hosted component of the user lending library (see
// docs/future-features.md → Community library → publish semantics).
// The app POSTs a lending submission here; this Worker files it as a
// GitHub issue in danielspils/JP-Patches-App using a repo-scoped token
// held as a Worker secret — so users need no GitHub account and the
// token never ships inside the app.
//
// Deploy: see relay/README.md. Secret required: GITHUB_TOKEN
// (fine-grained PAT, this repo only, Issues read+write).
//
// API:
//   POST /lend
//     { kind: 'tones'|'sequences', lendName, author, hometown?, notes?,
//       token,            // app-generated UUID — embedded for future withdraw
//       payload }          // the .json payload object (download-path shape)
//   → 200 { ok: true, issueUrl }
//   → 4xx/5xx { ok: false, error }
//
// The issue lands with the same community-tones / community-sequences
// label the manual GitHub forms use — one review queue either way.

const REPO = 'danielspils/JP-Patches-App';
const MAX_REQUEST_BYTES = 1 * 1024 * 1024;   // payloads are ~15-35KB; 1MB = generous
const LEND_DAILY_LIMIT = 10;
const MAX_ISSUE_BODY = 60000;                // GitHub caps issue bodies at 65536

// CORS: the lend form on jx-3p.com posts here cross-origin (the app's
// main-process fetch sends no Origin and is unaffected). Allow exactly
// the site origin — nothing else.
const ALLOWED_ORIGIN = 'https://jx-3p.com';

const CORS_HEADERS = {
  'access-control-allow-origin': ALLOWED_ORIGIN,
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS },
  });

// ── Hearts ──────────────────────────────────────────────────────────
// Simple per-entry like counts, deduped one-per-IP-per-entry. IPs are
// never stored — only a salted SHA-256. The salt is a code constant
// (not a secret): hearts aren't sensitive data, the hash just keeps
// raw addresses out of the KV namespace.
const HEART_SALT = 'jp-patches-hearts-v1:';
const HEART_ID_RE = /^[a-z0-9-]{1,64}$/;
const MAX_HEART_IDS = 60;

// sha256 hex. The lending paths both need it: the withdraw request hashes the
// token it was given, and a SUBMISSION now records only the hash.
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function heartIpHash(request) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const digest = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(HEART_SALT + ip));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function kvCount(env, key) {
  return Number(await env.HEARTS.get(key)) || 0;
}

// GET /hearts?ids=… — batch counts. Returns hearts AND borrows per id
// (borrows added 2026-06-10; `counts` keeps its original hearts-only
// shape for backward compatibility, `borrows` rides alongside).
async function handleGetHearts(url, env) {
  const ids = (url.searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => HEART_ID_RE.test(s))
    .slice(0, MAX_HEART_IDS);
  const counts = {};
  const borrows = {};
  await Promise.all(ids.map(async (id) => {
    counts[id]  = await kvCount(env, `c:${id}`);
    borrows[id] = await kvCount(env, `bc:${id}`);
  }));
  return json({ ok: true, counts, borrows });
}

// POST /heart — TOGGLE (2026-06-10, was add-only): hearted → un-heart,
// not hearted → heart. One slot per IP per entry; response carries the
// resulting state so clients stay in sync.
async function handlePostHeart(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid JSON' }, 400); }
  const id = body && body.id;
  if (typeof id !== 'string' || !HEART_ID_RE.test(id)) {
    return json({ ok: false, error: 'invalid id' }, 400);
  }
  const marker = `h:${id}:${await heartIpHash(request)}`;
  const countKey = `c:${id}`;
  if (await env.HEARTS.get(marker)) {
    await env.HEARTS.delete(marker);
    const next = Math.max(0, (await kvCount(env, countKey)) - 1);
    await env.HEARTS.put(countKey, String(next));
    return json({ ok: true, count: next, hearted: false });
  }
  await env.HEARTS.put(marker, '1');
  const next = (await kvCount(env, countKey)) + 1;   // non-atomic; fine at this scale
  await env.HEARTS.put(countKey, String(next));
  return json({ ok: true, count: next, hearted: true });
}

// POST /borrow — count unique borrowers (one per IP per entry, same
// dedupe pattern as hearts; NOT a toggle — borrowing again is a no-op
// for the count). Fired by the site's borrow click and by the app's
// download handler, so the tally combines both surfaces.
//
// Two things are counted here, for two different consumers:
//   1. bc:<id> — unique borrowers per entry (deduped one-per-IP-forever).
//      Powers the per-entry "N borrows" badge on the site + in the app.
//      Unchanged.
//   2. lb:/lbm: — the lending-library DOWNLOAD metric: one bump per borrow
//      EVENT (NOT deduped), tagged by KIND (patches/sequences) + country, so
//      the daily email + GoatCounter get borrow trends structured exactly like
//      the app-download counters (dl:/dlm:). This is a SEPARATE metric from app
//      downloads and is never netted against them (the email keeps that wall).
//      Old app builds send no `kind` → bucketed as 'unknown' so the total never
//      silently undercounts while the tagged call rolls out to installs.
const BORROW_KINDS = ['patches', 'sequences', 'unknown'];
const borrowKind = (k) => (k === 'patches' || k === 'sequences' ? k : 'unknown');
const borrowSource = (s) => (s === 'app' || s === 'jx-3p.com' ? s : '');
const LB_TTL_SECONDS = 90 * 24 * 3600;   // matches the dl: window

async function handlePostBorrow(request, env, ctx) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid JSON' }, 400); }
  const id = body && body.id;
  if (typeof id !== 'string' || !HEART_ID_RE.test(id)) {
    return json({ ok: false, error: 'invalid id' }, 400);
  }

  // Borrow-activity tally (every event) — kind + country + monthly rollup,
  // mirroring handleDownload's dl:/dlm: writes. Runs on every borrow, before
  // the unique-borrower dedupe below, because it measures activity not reach.
  const kind = borrowKind(body && body.kind);
  const country = (request.cf && request.cf.country) || 'XX';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const lbKey = `lb:${day}:${kind}:${country}`;
  await env.HEARTS.put(lbKey, String((Number(await env.HEARTS.get(lbKey)) || 0) + 1),
    { expirationTtl: LB_TTL_SECONDS });
  await bumpMonthly(env, 'lbm', kind, country);
  // Mirror to GoatCounter (best-effort). ref = the surface (site vs app) the
  // borrow came from, so the per-path breakdown splits jx-3p.com from in-app.
  if (ctx) ctx.waitUntil(pingGoatCounterPath(
    env,
    `borrow-${kind}`,
    `Borrow — ${kind === 'sequences' ? 'Sequences' : kind === 'patches' ? 'Patches' : 'Unknown'}`,
    country,
    borrowSource(body && body.source),
  ));

  const marker = `bh:${id}:${await heartIpHash(request)}`;
  const countKey = `bc:${id}`;
  if (await env.HEARTS.get(marker)) {
    return json({ ok: true, count: await kvCount(env, countKey), deduped: true });
  }
  await env.HEARTS.put(marker, '1');
  const next = (await kvCount(env, countKey)) + 1;
  await env.HEARTS.put(countKey, String(next));
  return json({ ok: true, count: next });
}

// GET /borrow/stats[?since=YYYYMMDD] — lending-library borrow tallies for the
// daily email. Twin of handleDownloadStats: totals + byCountry, but the axis is
// borrow KIND (patches/sequences/unknown) instead of platform. Public by design
// (borrow counts, not secrets — the per-entry counts are already on the site).
// List every key under a prefix, then fetch ALL values in one parallel round
// instead of a get-per-key loop. The sequential version cost ~30ms × N keys —
// at 40+ days of daily counters the stats endpoints crossed 5-8s and
// intermittently blew the report's 10s fetch timeout (the stale-fallback
// firings). One list + Promise.all makes them ~constant-time again.
// Returns [name, count] pairs; zero counts included (callers skip them).
async function kvCounts(env, prefix) {
  const names = [];
  let cursor;
  do {
    const page = await env.HEARTS.list({ prefix, cursor });
    for (const k of page.keys) names.push(k.name);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  const values = await Promise.all(names.map((n) => env.HEARTS.get(n)));
  return names.map((n, i) => [n, Number(values[i]) || 0]);
}

async function handleBorrowStats(url, env) {
  const since = (url.searchParams.get('since') || '').replace(/[^0-9]/g, '');
  const byCountry = {};
  const totals = { patches: 0, sequences: 0, unknown: 0 };
  for (const [name, n] of await kvCounts(env, 'lb:')) {
    const parts = name.split(':');              // lb:<day>:<kind>:<country>
    if (parts.length !== 4) continue;
    const [, day, kind, country] = parts;
    if (!BORROW_KINDS.includes(kind)) continue;
    if (since && day < since) continue;
    if (!n) continue;
    totals[kind] = (totals[kind] || 0) + n;
    byCountry[country] = byCountry[country] || { patches: 0, sequences: 0, unknown: 0 };
    byCountry[country][kind] = (byCountry[country][kind] || 0) + n;
  }
  return json({ ok: true, since: since || null, totals, byCountry });
}

// ── Download tracking ───────────────────────────────────────────────
// The site's download buttons point here instead of straight at GitHub so each
// click can be counted BY COUNTRY — Cloudflare hands us request.cf.country for
// free. GitHub's own release counter is a bare integer with no geography, so
// this is the only way to get "where from".
//
// Be honest about what these numbers are (don't over-trust them):
//   - only clicks through the jx-3p.com buttons; downloading straight from the
//     GitHub releases page never touches this Worker
//   - a click is INTENT, not a completed download
//   - it never sees electron-updater auto-updates (those hit GitHub directly),
//     so this counts new installs only — the emailed GitHub totals stay the
//     source of truth for actual download counts
//
// KV: dl:<YYYYMMDD>:<platform>:<country> → count, 90-day TTL (self-cleaning).
const DL_MAC_URL = `https://github.com/${REPO}/releases/latest/download/JP-Patches.dmg`;
const DL_TTL_SECONDS = 90 * 24 * 3600;
// Obvious crawlers/prefetchers shouldn't count as humans downloading.
const DL_BOT_RE = /bot|crawl|spider|slurp|curl|wget|python-requests|headless|preview|monitor|scan|fetch/i;
// MOBILE IS EXCLUDED, and this is not a guess about bots. The download is a
// desktop installer — a .dmg or an .exe — so a phone pressing either one can
// never become an install. The fingerprints below showed every mobile agent
// pressing BOTH buttons exactly once (Android 4.4.2, Android 9 on two
// handsets, Android 10, an iPhone); the only uneven splits were desktop.
// Nobody takes a Mac disk image and a Windows installer on the same phone.
// This is what the recordAgent diagnostic was added to find.
const DL_MOBILE_RE = /android|iphone|ipad|ipod|windows phone|iemobile|opera mini|\bmobi\b/i;

// WHAT A FILTERED REQUEST GETS (changed 2026-11-12). It used to get the file,
// on the rule "the redirect is never gated". That kept our own press count
// clean and handed every bot to GitHub, whose per-asset counter has no filter:
// the scraper rotating phone agents and pressing both buttons is why "All
// downloads" moved Mac=PC in lockstep on both sites. Now a filtered request
// is sent to the releases page instead. Nobody is refused: a person the rule
// misjudges sees the installers listed and is one click away. A program that
// does not click never touches an asset counter.
const DL_RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
// Identical to countsAsPress in this-seven-goes-to-eleven. Change both.
// A REAL CLICK (2026-11-21). Every current browser marks a navigation the
// person started (a click, or a typed or pasted link) with
// Sec-Fetch-Mode: navigate. Scripts that fake a desktop Chrome agent do not
// send it: on 21 Nov the counted presses on 7/11 (GB 4, SE 4) matched that
// day's 4/4 downloads exactly, and JP showed the same GB/SE pairs. Without it
// the request is treated as filtered and lands on the releases page. Browsers
// too old to send it (Safari before 16.4) get the same page, one click away.
// Same rule in this-seven-goes-to-eleven.
export function isRealNavigation(request) {
  return request.headers.get('sec-fetch-mode') === 'navigate';
}

export function countsAsPress(ua) {
  const s = String(ua || '');
  if (!s) return false;                 // no UA at all is not a person
  // EVERY REAL BROWSER SENDS A Mozilla/ TOKEN — Chrome, Safari, Firefox and
  // Edge all still do, for reasons going back to 1994. Anything that does not
  // is a program, whether or not it says so. Default-deny, and it is what
  // caught `MSH PDFMIN/1`, pressing both buttons on BOTH sites and announcing
  // nothing DL_BOT_RE could match.

  if (!/^Mozilla\//.test(s)) return false;
  if (DL_BOT_RE.test(s)) return false;
  if (DL_MOBILE_RE.test(s)) return false;

  return true;
}

// Durable (no-TTL) monthly rollup. `kind` is a short prefix ('dlm' downloads,
// 'pgm' pings). Key: <kind>:<YYYY-MM>:<platform>:<country>. These never expire,
// so they're the permanent long-term geo aggregate — the per-day dl:/pg: keys
// roll off at 90 days, GitHub's counter has no geo, and GoatCounter's counts
// are unreliable for server-side events. This is the authoritative history.
async function bumpMonthly(env, kind, platform, country) {
  const month = new Date().toISOString().slice(0, 7);   // YYYY-MM
  const key = `${kind}:${month}:${platform}:${country}`;
  const next = (Number(await env.HEARTS.get(key)) || 0) + 1;
  await env.HEARTS.put(key, String(next));              // no expirationTtl → permanent
}

// Press counts show Mac and PC exactly equal on 95 of 101 country-days with
// both platforms (Sweden's lifetime totals were 58/58). A human presses one
// button; something is pressing both. DL_BOT_RE only catches agents that
// announce themselves, and the UA was tested and then discarded, so there was
// no way to see what. This records a coarse UA fingerprint per day so the
// agent can be identified and filtered properly.
//
// KV: ua:<YYYYMMDD>:<counted|filtered>:<platform>:<slug> → count, 90-day TTL.
// The slug is the UA lowercased, non-alphanumerics collapsed to '_' and capped
// at 60 chars: readable enough to name the agent, bounded enough that a hostile
// UA cannot blow up the keyspace. No IP, no raw header, nothing per-visitor.
const UA_TTL_SECONDS = 90 * 24 * 3600;

function uaSlug(ua) {
  const s = String(ua || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 60);
  return s.replace(/^_+|_+$/g, '') || 'empty';
}

async function recordAgent(env, platform, ua, counted) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const key = `ua:${day}:${counted ? 'counted' : 'filtered'}:${platform}:${uaSlug(ua)}`;
  const next = (Number(await env.HEARTS.get(key)) || 0) + 1;
  await env.HEARTS.put(key, String(next), { expirationTtl: UA_TTL_SECONDS });
}

// PRESSED BOTH BUTTONS (2026-12-26). From about 20 Dec a bot running a real
// browser passed every rule above and pressed Mac and PC together in every
// country (US 7/7, NL 3/3, DE 3/3 in one day). A person downloads for the
// computer in front of them; nobody takes both. So the first press from a
// visitor is remembered for ten minutes, and if the OTHER platform's button is
// pressed in that time, both presses are uncounted and the second goes to the
// releases page. The first press already got its installer and its GoatCounter
// mirror — those cannot be taken back — but the KV counts the email and
// /metrics read are corrected. "Visitor" is a salted hash of address plus user
// agent, kept only in that ten-minute key; the address itself is never stored.
// KV is eventually consistent across locations, so a pair split across two
// Cloudflare sites can slip through. Same rule in this-seven-goes-to-eleven.
const PAIR_TTL_SECONDS = 600;
const PAIR_SALT = 'jp-pair-v1:';
async function visitorHash(request) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const ua = request.headers.get('user-agent') || '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PAIR_SALT + ip + '|' + ua));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function uncountDownload(env, platform, country) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const month = new Date().toISOString().slice(0, 7);
  const drop = async (key, ttl) => {
    const n = Number(await env.HEARTS.get(key)) || 0;
    if (n > 0) await env.HEARTS.put(key, String(n - 1), ttl ? { expirationTtl: ttl } : undefined);
  };
  await drop(`dl:${day}:${platform}:${country}`, DL_TTL_SECONDS);
  await drop(`dlm:${month}:${platform}:${country}`, null);
}
async function pressedBoth(request, env, platform, country) {
  const key = `pair:${await visitorHash(request)}`;
  const prev = await env.HEARTS.get(key);
  if (prev === 'paired') return true;
  if (prev) {
    const [prevPlatform, prevCountry] = prev.split(':');
    if (prevPlatform !== platform) {
      await env.HEARTS.put(key, 'paired', { expirationTtl: PAIR_TTL_SECONDS });
      await uncountDownload(env, prevPlatform, prevCountry);
      return true;
    }
    return false;
  }
  await env.HEARTS.put(key, `${platform}:${country}`, { expirationTtl: PAIR_TTL_SECONDS });
  return false;
}

export async function handleDownload(request, env, ctx, platform) {
  const ua = request.headers.get('user-agent') || '';
  const country = (request.cf && request.cf.country) || 'XX';
  // TOR IS TREATED AS FILTERED (2026-11-15). Tor Browser looks exactly like
  // desktop Firefox, so the agent rule passes it, and Tor presses have run
  // Mac=PC in lockstep on both sites for weeks; a counted Tor 2/2 on 14 Nov
  // matched the next day's 2/2 downloads exactly. Cloudflare marks Tor as
  // country "T1". A real Tor user lands on the releases page, one click from
  // the installer. Same rule in this-seven-goes-to-eleven.
  let human = countsAsPress(ua) && country !== 'T1' && isRealNavigation(request);
  if (human) {
    try { if (await pressedBoth(request, env, platform, country)) human = false; }
    catch { /* a KV hiccup must never cost a download */ }
  }
  // Only a counted press is resolved to the installer. See "WHAT A FILTERED
  // REQUEST GETS" above countsAsPress.
  const target = !human ? DL_RELEASES_URL
    : platform === 'mac' ? DL_MAC_URL : await latestWinExeUrl(env);
  // Fingerprint every press, counted or not. Failure is swallowed so a KV
  // hiccup can never cost someone their download.
  if (ctx) ctx.waitUntil(recordAgent(env, platform, ua, human).catch(() => {}));
  if (human) {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const key = `dl:${day}:${platform}:${country}`;
    // Non-atomic increment — same trade-off as hearts, fine at this scale.
    const next = (Number(await env.HEARTS.get(key)) || 0) + 1;
    await env.HEARTS.put(key, String(next), { expirationTtl: DL_TTL_SECONDS });
    // Durable monthly rollup (never expires) — the long-term geo aggregate.
    // The per-day dl: keys roll off at 90 days; this keeps a permanent
    // month-by-country tally so historical download geography survives.
    await bumpMonthly(env, 'dlm', platform, country);
    // Mirror to GoatCounter. waitUntil so a slow/down GoatCounter can never
    // delay the user's redirect to their download.
    if (ctx) ctx.waitUntil(pingGoatCounter(env, platform, country));
  }
  return Response.redirect(target, 302);
}

// Mirror each download into the GoatCounter dashboard, so downloads sit beside
// the site's pageviews and get a graph over time — which the daily email can't
// give. KV above stays the source of truth for the email; this is an additive,
// best-effort second write and its failure is never surfaced.
//
// Privacy: we do NOT send the visitor's IP. Cloudflare already resolved the
// country for us, and GoatCounter's `location` field takes an ISO code
// directly, so the IP never leaves Cloudflare. `no_sessions` also stops
// GoatCounter from deriving a session hash. Path/country is all it learns.
const GC_ENDPOINT = 'https://jx-3p.goatcounter.com/api/v0/count';

async function pingGoatCounter(env, platform, country) {
  return pingGoatCounterPath(
    env,
    `download-${platform}`,
    `Download — ${platform === 'mac' ? 'Mac' : 'PC'}`,
    country,
    // ref = where the click came from. Server-side events have no Referer,
    // so without this GoatCounter's per-path breakdown reads "(unknown)".
    // Downloads always originate at the site button, so name it.
    'jx-3p.com',
  );
}

// `ref` populates GoatCounter's per-path referrer breakdown (the panel that
// otherwise shows "(unknown)" for server-side events). It takes any string;
// callers pass something meaningful — the site for downloads, the app version
// for pings (so expanding active-mac shows which versions are live).
async function pingGoatCounterPath(env, path, title, country, ref) {
  if (!env.GOATCOUNTER_TOKEN) return;   // unconfigured → silently skip
  try {
    await fetch(GC_ENDPOINT, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${env.GOATCOUNTER_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        no_sessions: true,
        hits: [{ path, title, event: true, location: country === 'XX' ? '' : country, ref: ref || '' }],
      }),
    });
  } catch { /* best-effort: a download must never fail over analytics */ }
}

// The Windows asset URL is version-pinned per release, so resolve the newest
// *-win-preview .exe from GitHub instead of hardcoding a URL that rots every
// release. Cached 1h in KV (the API call is unauthenticated → 60/hr limit).
async function latestWinExeUrl(env) {
  const cached = await env.HEARTS.get('dl:winurl');
  if (cached) return cached;
  let url = `https://github.com/${REPO}/releases`;   // safe fallback: releases page
  try {
    // Authenticated: unauth'd calls share a 60/hr limit across the whole
    // Cloudflare colo IP, and a rate-limited call here cached the fallback
    // releases-page URL for an hour (2026-08-16 PC-button outage). The
    // lending PAT works for public release reads and gets a dedicated
    // 5000/hr budget.
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, {
      headers: {
        'user-agent': 'jp-patches-lending-relay',
        'accept': 'application/vnd.github+json',
        ...(env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
      },
    });
    if (res.ok) {
      const rels = await res.json();
      const rel = rels.find((r) => /win-preview/.test(r.tag_name || ''));
      const asset = rel && (rel.assets || []).find((a) => /\.exe$/i.test(a.name || ''));
      if (asset && asset.browser_download_url) url = asset.browser_download_url;
    }
  } catch { /* keep the releases-page fallback */ }
  await env.HEARTS.put('dl:winurl', url, { expirationTtl: 3600 });
  return url;
}

// GET /download/series — the per-DAY breakdown the aggregates above collapse:
// { days: { YYYYMMDD: { CC: { mac, pc } } } } from the dl: keys (90-day
// retention = the full daily history the Worker holds). Feeds the metrics
// page's countries-over-time chart. Public by design, like the other stats.
async function handleDownloadSeries(env) {
  const days = {};
  for (const [name, n] of await kvCounts(env, 'dl:')) {
    const parts = name.split(':');              // dl:<day>:<platform>:<country>
    if (parts.length !== 4) continue;            // skips dl:winurl
    const [, day, platform, country] = parts;
    if (!n) continue;
    days[day] = days[day] || {};
    days[day][country] = days[day][country] || { mac: 0, pc: 0 };
    days[day][country][platform] = (days[day][country][platform] || 0) + n;
  }
  return json({ ok: true, days });
}

// GET /borrow/series — twin for lb: keys: { days: { YYYYMMDD: { kind: n } } }.
async function handleBorrowSeries(env) {
  const days = {};
  for (const [name, n] of await kvCounts(env, 'lb:')) {
    const parts = name.split(':');              // lb:<day>:<kind>:<country>
    if (parts.length !== 4) continue;
    const [, day, kind] = parts;
    if (!n) continue;
    days[day] = days[day] || {};
    days[day][kind] = (days[day][kind] || 0) + n;
  }
  return json({ ok: true, days });
}

// GET /download/stats[?since=YYYYMMDD] — tallies for the daily email report.
// Deliberately public: these are download counts, not secrets (GitHub already
// publishes its own totals).
async function handleDownloadStats(url, env) {
  const since = (url.searchParams.get('since') || '').replace(/[^0-9]/g, '');
  const byCountry = {};
  const totals = { mac: 0, pc: 0 };
  for (const [name, n] of await kvCounts(env, 'dl:')) {
    const parts = name.split(':');              // dl:<day>:<platform>:<country>
    if (parts.length !== 4) continue;            // skips the dl:winurl cache key
    const [, day, platform, country] = parts;
    if (since && day < since) continue;
    if (!n) continue;
    totals[platform] = (totals[platform] || 0) + n;
    byCountry[country] = byCountry[country] || { mac: 0, pc: 0 };
    byCountry[country][platform] = (byCountry[country][platform] || 0) + n;
  }
  return json({ ok: true, since: since || null, totals, byCountry });
}

// GET /download/agents[?since=YYYYMMDD] — the UA fingerprints behind the press
// counts, so an automated presser can be named and then filtered. Shape:
// { counted: { slug: { mac, pc } }, filtered: { slug: { mac, pc } } }.
// Aggregate counts only, same public-by-design reasoning as /download/stats.
async function handleDownloadAgents(url, env) {
  const since = (url.searchParams.get('since') || '').replace(/[^0-9]/g, '');
  const out = { counted: {}, filtered: {} };
  for (const [name, n] of await kvCounts(env, 'ua:')) {
    const parts = name.split(':');            // ua:<day>:<bucket>:<platform>:<slug>
    if (parts.length !== 5) continue;
    const [, day, bucket, platform, slug] = parts;
    if (since && day < since) continue;
    if (!n || !out[bucket]) continue;
    out[bucket][slug] = out[bucket][slug] || { mac: 0, pc: 0 };
    out[bucket][slug][platform] = (out[bucket][slug][platform] || 0) + n;
  }
  return json({ ok: true, since: since || null, ...out });
}

// ── Active-install ping ─────────────────────────────────────────────
// POST /ping { platform, version } — the app checks in at most once per
// calendar day (the app enforces that via telemetry.lastPing in
// library.json; this Worker doesn't and can't verify it).
//
// The privacy design, and why it needs no identifier:
//   - the app sends NO id, and none is derived here. There is deliberately
//     no way to link two pings to the same install.
//   - because each install pings at most once a day, a day's ping COUNT is
//     itself the active-install count. That's the whole trick — the number
//     we want falls out of counting, so identity is never needed.
//   - country comes from Cloudflare (request.cf.country). The IP is used by
//     Cloudflare's edge to resolve it and is never read, logged or stored
//     by this Worker.
//
// Consequences to stay honest about: two installs behind one NAT still
// count as two (they're separate pings), but an install that launches five
// times a day counts once. Reinstalls and new machines are indistinguishable
// from new users. It measures "installs that opened JP Patches today".
//
// KV: pg:<YYYYMMDD>:<platform>:<version>:<country> → count, 90-day TTL.
const PING_TTL_SECONDS = 90 * 24 * 3600;
const PING_VER_RE = /^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/;   // reject anything odd

// A rejected ping must leave a trace: a 400 alone vanishes (Workers keep no
// logs), so a broken client would look like a quiet fleet. pgx:<day>:<reason>
// counters (90-day TTL, same as pg:) surface in /ping/stats as `rejected` —
// nonzero there means some install is sending pings the Worker won't count.
async function notePingReject(env, ctx, reason) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const key = `pgx:${day}:${reason}`;
  const bump = (async () => {
    const next = (Number(await env.HEARTS.get(key)) || 0) + 1;
    await env.HEARTS.put(key, String(next), { expirationTtl: PING_TTL_SECONDS });
  })();
  if (ctx) ctx.waitUntil(bump); else await bump;
}

export async function handlePing(request, env, ctx) {
  let body;
  try { body = await request.json(); } catch {
    await notePingReject(env, ctx, 'json');
    return json({ ok: false, error: 'invalid JSON' }, 400);
  }
  const platform = body && body.platform === 'win' ? 'win'
                 : body && body.platform === 'mac' ? 'mac' : null;
  const version = body && typeof body.version === 'string' && PING_VER_RE.test(body.version)
    ? body.version : null;
  if (!platform || !version) {
    await notePingReject(env, ctx, !platform ? 'platform' : 'version');
    return json({ ok: false, error: 'bad platform/version' }, 400);
  }

  const country = (request.cf && request.cf.country) || 'XX';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const key = `pg:${day}:${platform}:${version}:${country}`;
  const next = (Number(await env.HEARTS.get(key)) || 0) + 1;
  await env.HEARTS.put(key, String(next), { expirationTtl: PING_TTL_SECONDS });
  // Durable monthly rollup (never expires). Platform:country granularity —
  // version is intentionally dropped here (it churns; the 90-day pg: keys keep
  // per-version detail). This is the permanent active-install geo aggregate.
  await bumpMonthly(env, 'pgm', platform, country);
  // NEW INSTALLS (2026-11-21). The app sends first: true on the first ping it
  // ever sends. A bot can download an installer; it does not install and open
  // the app, so this is the one count downloads cannot inflate. Only the
  // literal boolean true counts. Keys: in:<day>:<platform>:<country> (90 days)
  // and inm:<YYYY-MM>:<platform>:<country> (permanent). Same as 7/11.
  if (body.first === true) {
    const ik = `in:${day}:${platform}:${country}`;
    await env.HEARTS.put(ik, String((Number(await env.HEARTS.get(ik)) || 0) + 1),
      { expirationTtl: PING_TTL_SECONDS });
    await bumpMonthly(env, 'inm', platform, country);
  }

  // Mirror into GoatCounter alongside the downloads (best-effort). Pass the
  // version as ref so expanding active-mac/active-win in GoatCounter shows a
  // version-adoption breakdown — data that otherwise lives only in KV.
  if (ctx) ctx.waitUntil(pingGoatCounterPath(env, `active-${platform}`, `Active install — ${platform}`, country, version));
  return json({ ok: true });
}

// GET /ping/stats[?since=YYYYMMDD] — for the daily email. Same public-by-
// design reasoning as /download/stats: aggregate counts, nothing personal.
async function handlePingStats(url, env) {
  const since = (url.searchParams.get('since') || '').replace(/[^0-9]/g, '');
  const byDay = {}, byCountry = {}, byVersion = {};
  for (const [name, n] of await kvCounts(env, 'pg:')) {
    const parts = name.split(':');            // pg:<day>:<platform>:<version>:<country>
    if (parts.length !== 5) continue;
    const [, day, platform, version, country] = parts;
    if (since && day < since) continue;
    if (!n) continue;
    byDay[day] = (byDay[day] || 0) + n;
    byCountry[country] = (byCountry[country] || 0) + n;
    byVersion[version] = (byVersion[version] || 0) + n;
  }
  // Rejected-ping counters (pgx:<day>:<reason>) ride along: nonzero means
  // some install is sending pings the Worker won't count — the failure mode
  // that used to be invisible.
  const rejected = {};
  for (const [name, n] of await kvCounts(env, 'pgx:')) {
    const parts = name.split(':');            // pgx:<day>:<reason>
    if (parts.length !== 3 || !n) continue;
    const [, day, reason] = parts;
    if (since && day < since) continue;
    rejected[reason] = (rejected[reason] || 0) + n;
  }
  // "Active today" is the most recent day's count — the number that actually
  // means active installs. Summing days would double-count the same install.
  const days = Object.keys(byDay).sort();
  const latest = days.length ? days[days.length - 1] : null;
  // New installs from first-launch pings (in:<day>:<platform>:<country>).
  const installs = { total: 0, byDay: {}, byCountry: {}, byPlatform: {} };
  for (const [name, n] of await kvCounts(env, 'in:')) {
    const parts = name.split(':');
    if (parts.length !== 4 || !n) continue;
    const [, d, platform, country] = parts;
    if (since && d < since) continue;
    installs.total += n;
    installs.byDay[d] = (installs.byDay[d] || 0) + n;
    installs.byCountry[country] = (installs.byCountry[country] || 0) + n;
    installs.byPlatform[platform] = (installs.byPlatform[platform] || 0) + n;
  }
  return json({
    ok: true, since: since || null,
    activeLatestDay: latest, activeLatest: latest ? byDay[latest] : 0,
    byDay, byCountry, byVersion, rejected, installs,
  });
}

// GET /totals — the permanent long-term aggregate from the never-expiring
// monthly rollups. Downloads (dlm:) and active installs (pgm:), each broken
// out by month and by country. Unlike /download/stats and /ping/stats (90-day
// windows), this is the full history and never rolls off. Public by design.
async function handleTotals(env) {
  // shape: { downloads: {byMonth, byCountry, total}, active: {...}, library: {...} }
  const blank = () => ({ byMonth: {}, byCountry: {}, total: 0 });
  const acc = { dlm: blank(), pgm: blank(), lbm: blank() };
  for (const kind of ['dlm', 'pgm', 'lbm']) {
    for (const [name, n] of await kvCounts(env, `${kind}:`)) {
      const parts = name.split(':');         // <kind>:<YYYY-MM>:<platform|borrowkind>:<country>
      if (parts.length !== 4) continue;
      const [, month, , country] = parts;
      if (!n) continue;
      const a = acc[kind];
      a.byMonth[month] = (a.byMonth[month] || 0) + n;
      a.byCountry[country] = (a.byCountry[country] || 0) + n;
      a.total += n;
    }
  }
  // library sums patches + sequences per month/country (coarse lifetime aggregate,
  // like downloads sums mac + pc); /borrow/stats has the per-kind split.
  return json({ ok: true, downloads: acc.dlm, active: acc.pgm, library: acc.lbm });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method === 'GET' && url.pathname === '/hearts') {
      return handleGetHearts(url, env);
    }
    if (request.method === 'POST' && url.pathname === '/heart') {
      return handlePostHeart(request, env);
    }
    if (request.method === 'POST' && url.pathname === '/borrow') {
      return handlePostBorrow(request, env, ctx);
    }
    if (request.method === 'GET' && url.pathname === '/borrow/stats') {
      return handleBorrowStats(url, env);
    }
    if (request.method === 'GET' && url.pathname === '/download/mac') {
      return handleDownload(request, env, ctx, 'mac');
    }
    if (request.method === 'GET' && url.pathname === '/download/pc') {
      return handleDownload(request, env, ctx, 'pc');
    }
    if (request.method === 'GET' && url.pathname === '/download/agents') {
      return handleDownloadAgents(url, env);
    }
    if (request.method === 'GET' && url.pathname === '/download/stats') {
      return handleDownloadStats(url, env);
    }
    if (request.method === 'GET' && url.pathname === '/download/series') {
      return handleDownloadSeries(env);
    }
    if (request.method === 'GET' && url.pathname === '/borrow/series') {
      return handleBorrowSeries(env);
    }
    if (request.method === 'POST' && url.pathname === '/ping') {
      return handlePing(request, env, ctx);
    }
    if (request.method === 'GET' && url.pathname === '/ping/stats') {
      return handlePingStats(url, env);
    }
    if (request.method === 'GET' && url.pathname === '/totals') {
      return handleTotals(env);
    }
    if (request.method === 'POST' && url.pathname === '/withdraw') {
      // Withdraw a published lending entry. The app sends the SECRET
      // lend-token (persisted at submit time); only its sha256 hash —
      // which publish-lend.mjs stored in the catalog YAML — appears in
      // the withdraw issue, so the public record can't be replayed.
      // The withdraw workflow additionally only trusts issues authored
      // by the repo owner (i.e. relay-filed), closing the copy-the-
      // public-hash-into-a-manual-issue hole.
      let wbody;
      try { wbody = await request.json(); } catch { return json({ ok: false, error: 'invalid JSON' }, 400); }
      const wtoken = wbody && wbody.token;
      if (typeof wtoken !== 'string' || !wtoken.trim() || wtoken.length > 100) {
        return json({ ok: false, error: 'invalid token' }, 400);
      }
      const hash = await sha256Hex(wtoken.trim());
      const ghRes = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
        method: 'POST',
        headers: {
          'authorization': `Bearer ${env.GITHUB_TOKEN}`,
          'accept': 'application/vnd.github+json',
          'content-type': 'application/json',
          'user-agent': 'jp-patches-lending-relay',
          'x-github-api-version': '2022-11-28',
        },
        body: JSON.stringify({
          title: '[Withdraw] lending-library removal request',
          labels: ['community-withdraw'],
          body: `**Token hash:** ${hash}\n\n_Requested from inside JP Patches via the lending relay._`,
        }),
      });
      if (!ghRes.ok) {
        return json({ ok: false, error: `github rejected the request (${ghRes.status})` }, 502);
      }
      return json({ ok: true });
    }
    if (request.method !== 'POST' || url.pathname !== '/lend') {
      return json({ ok: false, error: 'POST /lend only' }, 404);
    }
    const len = Number(request.headers.get('content-length') || 0);
    if (len > MAX_REQUEST_BYTES) {
      return json({ ok: false, error: 'request too large' }, 413);
    }

    // Rate limit: LEND_DAILY_LIMIT submissions per IP per UTC day.
    // Submissions auto-publish, so this is the flood guard — without a
    // cap a script could fill the public catalog overnight. Non-atomic KV
    // counter is fine: the limit is approximate by design.
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rlKey = `rl:${await heartIpHash(request)}:${day}`;
    const submittedToday = Number(await env.HEARTS.get(rlKey)) || 0;
    if (submittedToday >= LEND_DAILY_LIMIT) {
      return json({
        ok: false,
        code: 'rate_limited',
        error: 'daily lending limit reached — try again tomorrow',
      }, 429);
    }
    await env.HEARTS.put(rlKey, String(submittedToday + 1), { expirationTtl: 172800 });

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: 'invalid JSON' }, 400);
    }

    const { kind, lendName, author, hometown, notes, token, payload } = body || {};
    const isTones = kind === 'tones';
    if (!isTones && kind !== 'sequences') {
      return json({ ok: false, error: 'kind must be tones|sequences' }, 400);
    }
    if (!isNonEmptyString(lendName) || !isNonEmptyString(author) || !isNonEmptyString(token)) {
      return json({ ok: false, error: 'lendName, author, and token are required' }, 400);
    }
    if (!payload || typeof payload !== 'object'
        || payload.format_version !== '1.0'
        || (isTones ? !Array.isArray(payload.banks) : !Array.isArray(payload.pages))) {
      return json({ ok: false, error: 'payload shape invalid' }, 400);
    }

    const payloadJson = JSON.stringify(payload);   // compact — issue bodies cap at 64K
    const issueBody = [
      `**${isTones ? 'Package' : 'Sequence'} name:** ${clean(lendName)}`,
      `**Author:** ${clean(author)}`,
      hometown ? `**Hometown:** ${clean(hometown)}` : null,
      notes ? `**Notes:** ${clean(notes)}` : null,
      '',
      '_Submitted from inside JP Patches via the lending relay._',
      // THE HASH, NEVER THE TOKEN. This line used to carry the token itself
      // — `<!-- lend-token: … -->` — and an HTML comment does not render, so
      // it looked like nothing while being world-readable through the issues
      // API on a public repo. The withdraw endpoint accepts that token, and
      // the withdraw workflow trusts any issue the relay filed, so anybody
      // reading the API could have withdrawn anybody's patch (2026-08-18).
      //
      // The token was inert metadata when it was written and became an
      // authorization secret when withdraw shipped, without this line being
      // revisited (relay/README.md). Nothing downstream ever needed the
      // pre-image: publish-lend.mjs only hashed it to fill token_hash in the
      // catalog, which is public anyway. So the relay hashes it here and the
      // token stays where it belongs — in the lender's app, and in the body of
      // a withdraw request.
      `<!-- lend-token-sha256: ${await sha256Hex(String(token).trim())} -->`,
      '',
      '```json',
      payloadJson,
      '```',
    ].filter((l) => l !== null).join('\n');

    if (issueBody.length > MAX_ISSUE_BODY) {
      return json({
        ok: false,
        error: 'payload too large for an issue — use the GitHub form with a file attachment instead',
      }, 413);
    }

    const ghRes = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${env.GITHUB_TOKEN}`,
        'accept': 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'jp-patches-lending-relay',
        'x-github-api-version': '2022-11-28',
      },
      body: JSON.stringify({
        title: `[Lend ${isTones ? 'Tones' : 'Sequence'}] ${clean(lendName)}`,
        labels: [isTones ? 'community-tones' : 'community-sequences'],
        body: issueBody,
      }),
    });

    if (!ghRes.ok) {
      const detail = await ghRes.text().catch(() => '');
      console.log(`github error ${ghRes.status}: ${detail.slice(0, 300)}`);
      return json({ ok: false, error: `github rejected the submission (${ghRes.status})` }, 502);
    }
    const issue = await ghRes.json();
    return json({ ok: true, issueUrl: issue.html_url });
  },
};

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

// Strip control chars + cap length — these strings land in markdown we
// author, so keep them boring. (Markdown injection here is low-stakes —
// the issue is only ever read by the curator — but no reason to allow it.)
function clean(v) {
  return String(v).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 300).trim();
}
