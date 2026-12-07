// The game built with no server (tools/build-site.mjs --no-server; docs/DEPLOYMENT.md, the note at the top): its settings
// say there's no server and no multiplayer, its API address is its own (where /api/v1/… is "not found", so the game
// plays as the local game: account/session.js), and nothing points at an API or a real-time server that isn't there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('the site built with --no-server: no server, no multiplayer, no /admin/, nothing on api. or rt.', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-site-'));
  try {
    execFileSync(process.execPath, ['tools/build-site.mjs', '--env', 'production', '--no-server', '--game', 'https://ognistrada.com', '--tiles', 'https://tiles.ognistrada.com', '--out', out], { cwd: root, stdio: 'pipe' });
    const cfg = fs.readFileSync(path.join(out, 'site/config.js'), 'utf8');
    const site = JSON.parse(cfg.match(/Object\.freeze\((\{.*\})\)/)[1]);
    assert.deepEqual({ api: site.api, game: site.game, tiles: site.tiles, rt: site.rt, multiplayer: site.multiplayer, server: site.server },
      { api: 'https://ognistrada.com', game: 'https://ognistrada.com', tiles: 'https://tiles.ognistrada.com', rt: '', multiplayer: false, server: false });
    const redirects = fs.readFileSync(path.join(out, '_redirects'), 'utf8'), headers = fs.readFileSync(path.join(out, '_headers'), 'utf8');
    assert.ok(!/\/admin/.test(redirects), 'no /admin/ redirect (there is no API to send it to)');
    assert.match(redirects, /^\/assets\/\* https:\/\/tiles\.ognistrada\.com\/assets\/:splat 302$/m);
    assert.ok(!/api\.ognistrada|rt\.ognistrada|wss:/.test(headers + redirects + cfg), 'nothing points at the old server');
    assert.ok(fs.existsSync(path.join(out, '404.html')), 'a "not found" page: what /api/v1/… gets');
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
