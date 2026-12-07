// The game as a static site for Cloudflare Pages (docs/DEPLOYMENT.md): the game's own files (server/src/clientFiles.ts)
// as committed, for production (the only environment: the Pages project ognistrada, at ognistrada.com) —
//   - without the map files, cars, parts and sounds (assets/: on the tiles address — R2), without the admin page
//     and the editor's code (the API's address serves those, to their roles only; editor/access.js stays: it only
//     decides whether the editor's button shows; and roads.js and markers3d.js, which the game imports), and without the development pages
//   - site/config.js saying where the API, the tiles and the real-time server are, the commit, and multiplayer: true
//     (Phase 7 Step 5: the game plays online without ?mp; ?mp=0 turns it off)
//   - the main page's import map pointing the editor's imports of the game's modules back here (the editor's
//     code comes from the API's address, the modules it shares with the game from this one: loaded once)
//   - the content bundles (tools/content/bundle.mjs: data/bundle.json, and the cars' and parts' data in one file
//     named by its content, cached for good — Phase 8 Step 3)
//   - _headers (security headers, the content security policy, caching) and _redirects (assets/ → the tiles
//     address, admin/ → the API's; nothing for editor/: Pages redirects even a file it has, and editor/access.js
//     is here — the editor's own code is loaded from the API's address by site/urls.js)
//
// (The game's Sentry DSN isn't in the build: the API's /api/v1/client-config gives it, from the server's
// SENTRY_CLIENT_DSN — the repository variable, put in the server's settings by the deploy.)
//
//   node tools/build-site.mjs [--env production] --game URL --api URL --tiles URL --rt WSS_URL [--hsts] [--out dir] [--local]
//   node tools/build-site.mjs [--env production] --no-server --game URL --tiles URL [--hsts] [--out dir] [--local]
//     (no game server for now — the owner's choice, 2026-12-07: the API's address is the game's own, where every
//     /api/v1/… is "not found", so the game plays as it does with no server at all (account/session.js: progress kept
//     in the browser, no sign-in, no online play); no real-time server, multiplayer off, no /admin/)
//   (the shared package's browser bundle must be built first: npm run build:shared)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CLIENT_DIRS, CLIENT_FILES, inlineScriptHashes } from '../server/src/clientFiles.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const env = opt('--env', 'production'), local = args.includes('--local'), noServer = args.includes('--no-server');
if (env !== 'production') { console.error('--env production (there is no other environment: docs/DEPLOYMENT.md)'); process.exit(2); }
const url = (name) => {
  const v = opt(`--${name}`, null);
  if (!v) { console.error(`--${name} URL`); process.exit(2); }
  const u = new URL(v);
  // (--local: http and ws, for the local test of the whole setup — server/tools/deploy-browser.ts)
  const ok = name === 'rt' ? u.protocol === 'wss:' || (local && u.protocol === 'ws:') : u.protocol === 'https:' || (local && u.protocol === 'http:');
  if (!ok) { console.error(`--${name} must be ${name === 'rt' ? 'wss' : 'https'}://`); process.exit(2); }
  return v.replace(/\/$/, '');
};
// (the commit built: support and feedback messages say which version of the game they came from)
const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
const SITE = noServer
  ? { env, api: url('game'), game: url('game'), tiles: url('tiles'), rt: '', version: process.env.GITHUB_SHA?.slice(0, 7) ?? commit, multiplayer: false, server: false }
  : { env, api: url('api'), game: url('game'), tiles: url('tiles'), rt: url('rt'), version: process.env.GITHUB_SHA?.slice(0, 7) ?? commit, multiplayer: true };
// (each build's modules and styles under /v/<version>/: see "each deploy's code at an address of its own" below)
const V = `/v/${SITE.version}`;
const VERSIONED = [...CLIENT_DIRS.filter(d => !['assets', 'admin', 'editor'].includes(d)), 'packages'];
const out = path.resolve(opt('--out', path.join(root, '.cache/site', env)));
const LEAVE_OUT = new Set(['assets', 'admin', 'editor', 'dev']);
// (editor/access.js, and the two helpers the game itself imports: roads.js for gunzipJson, markers3d.js for content's markers)
const KEEP = new Set(['editor/access.js', 'editor/roads.js', 'editor/markers3d.js']);
// (and single files the game never loads: the benchmarks' own scenes — tools/bench.mjs drives them on a dev page)
const LEAVE_OUT_FILES = new Set(['perf/bench.js', 'data/content/checks.json']);   // (and the content checks' results: the server's content manager reads them, not the game)

// ---------- the files ----------
fs.rmSync(out, { recursive: true, force: true });
const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const wanted = tracked.filter(f => {
  const top = f.split('/')[0];
  if (KEEP.has(f) || /^tests\/targets\/[^/]+\.json$/.test(f)) return true;   // (and the cars' test targets: the test robot's)
  if (LEAVE_OUT_FILES.has(f)) return false;
  if (f.includes('/')) return CLIENT_DIRS.includes(top) && !LEAVE_OUT.has(top);
  return CLIENT_FILES.includes(f);
});
const shared = 'packages/shared/dist/shared.browser.js';
if (!fs.existsSync(path.join(root, shared))) { console.error(`${shared} is missing: npm run build:shared`); process.exit(1); }
wanted.push(shared);
let bytes = 0, biggest = { f: '', n: 0 };
for (const f of wanted) {
  const from = path.join(root, f), to = path.join(out, f);
  if (!fs.existsSync(from)) continue;                    // (deleted, not yet committed)
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  const n = fs.statSync(from).size;
  bytes += n; if (n > biggest.n) biggest = { f, n };
}
// (every module a published file imports by a relative path is published too: a file left out shows only in a
// player's browser, as a page that never loads)
const published = new Set(wanted.filter(f => fs.existsSync(path.join(root, f))));
const missing = [];
for (const f of published) {
  if (!/\.m?js$/.test(f) || f.startsWith('packages/')) continue;
  // (comment lines left out: examples there aren't imports)
  const text = fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)) {
    const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
    if (!published.has(to)) missing.push(`${f} imports ${to}`);
  }
}
if (missing.length) { console.error(`published files import files that aren't published:\n  ${missing.join('\n  ')}`); process.exit(1); }
// (Cloudflare Pages: at most 25 MiB a file, 20,000 files)
if (biggest.n > 25 * 1024 * 1024) { console.error(`${biggest.f} is over Pages' 25 MiB a file`); process.exit(1); }
if (wanted.length > 19000) { console.error(`${wanted.length} files: over Pages' 20,000`); process.exit(1); }

// ---------- the content bundles (Phase 8 Step 3: garage/contentBundle.js) ----------
// (the cars' and parts' data in one file named by its content, and every model's version — data/bundle.json)
{
  const { buildBundle } = await import('./content/bundle.mjs');
  const b = buildBundle({ root, out });
  console.log(`content bundle ${b.version}: ${b.files} data files (${(b.bytes / 1048576).toFixed(1)} MB) in ${b.data}, ${b.models} models versioned`);
}

// ---------- where everything is ----------
fs.mkdirSync(path.join(out, 'site'), { recursive: true });
fs.writeFileSync(path.join(out, 'site/config.js'), `// (written by tools/build-site.mjs for ${env}: docs/DEPLOYMENT.md)\nglobalThis.KR_SITE = Object.freeze(${JSON.stringify(SITE)});\n`);

// ---------- the editor's imports of the game's modules: back to this address ----------
const index = path.join(out, 'index.html');
let html = fs.readFileSync(index, 'utf8');
const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
if (!m) { console.error('index.html has no import map'); process.exit(1); }
const map = JSON.parse(m[1]);
for (const dir of VERSIONED) map.imports[`${SITE.api}/${dir}/`] = `${V}/${dir}/`;
html = html.replace(m[0], `<script type="importmap">\n${JSON.stringify(map, null, 1)}\n</script>`);
fs.writeFileSync(index, html);

// ---------- each deploy's code at an address of its own ----------
// A browser can keep a module it loaded before — and a page running new modules beside old ones is broken in ways
// nobody meant. So each build's modules and styles are asked for under /v/<version>/ (the commit): every page's import
// map sends /garage/, /play/ … there, its module scripts and style sheets point there, and a module's own relative
// imports follow. Pages serves /v/<anything>/x as /x (_redirects), so nothing is copied twice.
const htmlFiles = [...published].filter(f => f.endsWith('.html'));
for (const f of htmlFiles) {
  const file = path.join(out, f);
  let page = fs.readFileSync(file, 'utf8');
  const at = '/' + f;
  const versioned = ref => {
    if (/^(?:[a-z]+:|\/\/|#|data:)/i.test(ref)) return null;
    const p = new URL(ref, `https://x${at}`).pathname;
    return VERSIONED.includes(p.split('/')[1]) ? `${V}${p}` : null;
  };
  page = page.replace(/(<script\b[^>]*\btype="module"[^>]*\bsrc=")([^"]+)(")/g, (all, a, ref, b) => { const v = versioned(ref); return v ? a + v + b : all; });
  page = page.replace(/(<link\b[^>]*\brel="stylesheet"[^>]*\bhref=")([^"]+)(")/g, (all, a, ref, b) => { const v = versioned(ref); return v ? a + v + b : all; });
  if (/<script\b[^>]*type="module"/.test(page)) {
    const mm = page.match(/<script type="importmap">([\s\S]*?)<\/script>/), pm = mm ? JSON.parse(mm[1]) : { imports: {} };
    for (const dir of VERSIONED) pm.imports[`/${dir}/`] = `${V}/${dir}/`;
    const tag = `<script type="importmap">\n${JSON.stringify(pm, null, 1)}\n</script>`;
    page = mm ? page.replace(mm[0], tag) : page.replace(/<script\b[^>]*type="module"/, s => `${tag}\n${s}`);
  }
  fs.writeFileSync(file, page);
}

// ---------- headers and redirects ----------
const origin = u => new URL(u.replace(/^ws(s?):/, 'http$1:')).origin;
// (Phase 6 Step 5: the inline scripts of the pages as built — import maps, start-up scripts — by their hashes, not
// 'unsafe-inline': a script injected into a page doesn't run. The server's inlineScriptHashes does the same.)
const scriptHashes = inlineScriptHashes(out).join(' ');
const csp = [
  "default-src 'self'",
  // (the game's modules, inline module scripts and import maps; three.js, Rapier and Cesium from jsDelivr; Rapier's
  // WebAssembly; the editor's code from the API's address)
  `script-src 'self' ${scriptHashes} 'wasm-unsafe-eval' https://cdn.jsdelivr.net blob: ${origin(SITE.api)} https://challenges.cloudflare.com https://static.cloudflareinsights.com`,
  // (the bot check's widget, Cloudflare Turnstile: account pages)
  'frame-src https://challenges.cloudflare.com',
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net ${origin(SITE.api)}`,
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  // (the API, the tiles, the real-time server — its WebSockets and its matchmaking over HTTPS; the photoreal world's
  // and the minimap's own hosts)
  `connect-src 'self' https: data: blob:${SITE.rt ? ` ${new URL(SITE.rt).origin} ${origin(SITE.rt)}` : ''}`,
  `media-src 'self' data: blob: ${origin(SITE.tiles)}`,
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(local ? [] : ['upgrade-insecure-requests']),
].join('; ');
const hsts = args.includes('--hsts') ? '\n  Strict-Transport-Security: max-age=31536000; includeSubDomains' : '';
// (every file no-cache: the browser asks each time — a quick "not modified" when it hasn't changed — so a deploy is
// what the next load runs, not a module the browser kept; but the content bundle, named by its content: cached for good)
fs.writeFileSync(path.join(out, '_headers'), `# (written by tools/build-site.mjs for ${env}: docs/DEPLOYMENT.md)
/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()${hsts}
  Cache-Control: no-cache
/bundles/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`);
// (a page for addresses that don't exist: without one, Pages answers every unknown address with the game's main page)
fs.writeFileSync(path.join(out, '404.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found</title></head>
<body><h1>Not found</h1><p>There's nothing at this address. <a href="/">Back to the game</a></p></body></html>
`);
fs.writeFileSync(path.join(out, '_redirects'), `# (written by tools/build-site.mjs for ${env}: docs/DEPLOYMENT.md)
/assets/* ${SITE.tiles}/assets/:splat 302
${noServer ? '' : `/admin ${SITE.api}/admin/ 302
/admin/* ${SITE.api}/admin/:splat 302
`}/v/:version/assets/* ${SITE.tiles}/assets/:splat 302
/v/:version/* /:splat 200
`);
console.log(`${env}: ${wanted.length} files, ${(bytes / 1048576).toFixed(1)} MB (the largest ${biggest.f}, ${(biggest.n / 1048576).toFixed(1)} MB) → ${path.relative(root, out)}`);
