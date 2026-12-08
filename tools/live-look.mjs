// The live game in a real browser (docs/OPERATIONS.md): each page opened, and everything that went wrong on it — the
// console's errors and warnings, failed requests, answers of 400 and over — printed; on the game, a few seconds'
// driving and what its sound system says (docs/AUDIO.md). Read only: it signs in to nothing.
//   node tools/live-look.mjs [--game https://ognistrada.com]   (run by .github/workflows/live-look.yml)
import { chromium } from 'playwright';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const GAME = opt('--game', 'https://ognistrada.com');
// (a few files fetched as they are: what comes back, and from where)
for (const f of (opt('--files', '/editor/roads.js,/editor/markers3d.js,/testtrack/test-scene.js,/site/config.js')).split(',')) {
  const r = await fetch(`${GAME}${f}`, { redirect: 'manual' });
  console.log(`${f}: ${r.status} ${r.headers.get('content-type')} · ${r.headers.get('location') ?? ''} · cf-cache ${r.headers.get('cf-cache-status') ?? '-'} · ${(await r.text()).slice(0, 80).replace(/\s+/g, ' ')}`);
}
// Adelaide's map on the live addresses: the game's list of baked regions, and the manifest it names (Map v4's) and a
// tile on the tiles' address
try {
  const tiles = opt('--tiles', 'https://tiles.ognistrada.com'), baked = await (await fetch(`${GAME}/data/map/baked.json`)).json();
  const entry = baked.regions.find(x => x.id === 'adelaide'), dir = (entry?.manifest ?? 'assets/map/adelaide/manifest.json').replace(/\/manifest\.json$/, '');
  const m = await (await fetch(`${tiles}/${dir}/manifest.json`)).json(), t = m.tiles[Math.floor(m.tiles.length / 2)];
  const r = await fetch(`${tiles}/${dir}/tiles/${t.i}_${t.j}.m3t`, { headers: { Origin: GAME } });
  console.log(`adelaide: in the game's regions ${entry ? 'yes' : 'NO'} · ${dir}/manifest.json ${m.version}${m.map ? ` (${m.map}${m.roadModel?.version ? `, roads ${m.roadModel.version}` : ''})` : ''}, ${m.tiles.length} tiles · tile ${t.i}_${t.j}: ${r.status}, ${(await r.arrayBuffer()).byteLength} bytes (${t.bytes} baked), CORS ${r.headers.get('access-control-allow-origin')}`);
} catch (e) { console.log(`adelaide: couldn't check (${e.message})`); }
// the published routes a lobby can race (public), and the course of any whose name has --route's text in it (or the
// workflow's "route" input), as lat,lon points: for finding a route players talk about by name on the map
try {
  const api = opt('--api', 'https://api.ognistrada.com'), want = (opt('--route', process.env.LIVE_LOOK_ROUTE) || '').toLowerCase();
  const { routes } = await (await fetch(`${api}/api/v1/mp/routes`)).json();
  console.log(`published routes: ${routes.length} — ${routes.map(r => `${r.name} (${r.region}, ${r.km} km${r.loop ? ', loop' : ''})`).join(' · ')}`);
  if (want) {
    const { decodeLine } = await import('../route/geometry.js');
    for (const r of routes.filter(r => r.name.toLowerCase().includes(want))) {
      const res = await (await fetch(`${api}/api/v1/content/items/${r.id}`)).json(), it = res.item ?? {}, course = it.course ?? res.route?.course ?? it.data?.course;
      const pts = course?.path ? decodeLine(course.path) : [];
      console.log(`route "${r.name}" (${r.id}, ${r.region}): ${pts.length} points: ${pts.map(p => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(' ')}`);
    }
  }
} catch (e) { console.log(`published routes: couldn't check (${e.message})`); }
// the quests' tiers as the live server prices them (its economy, as the database gives it back): a 2-star sprint with no
// class rule is a Rookie quest, free to enter (the editor's own figure — the jsonb key order put class A first once)
try {
  const api = opt('--api', 'https://api.ognistrada.com'), cfg = await (await fetch(`${api}/api/v1/player/config`)).json(), { rewardsOf } = await import('../content/quests.js');
  const r = rewardsOf({ kind: 'quest', type: 'sprint', rating: { stars: 2, km: 4.15 }, npc: { count: 3, skill: [0.4, 0.8] } }, cfg.economy);
  console.log(`quest tiers: the live economy (version ${cfg.version}; byClass keys ${Object.keys(cfg.economy.quests.byClass).join('')}) prices a 2-star sprint with no class rule as ${r.tierName} (level ${r.unlockLevel}), entry ${r.fee || 'free'}, class ${r.rewardClass} — ${r.tierName === 'Rookie' && !r.fee ? 'ok' : 'WRONG'}`);
} catch (e) { console.log(`quest tiers: couldn't check (${e.message})`); }
// the garage's whole-car repair (full fix, quick fix): the live game's code leaves "no list of pieces" out rather than
// sending null (which the server refused with a 400 until 2026-10-11)
try {
  const src = await (await fetch(`${GAME}/garage/workshop.js`)).text(), fixed = /\.\.\.\(items && \{ items \}\)/.test(src);
  console.log(`whole-car repair: the live game ${fixed ? 'leaves an empty list of pieces out — ok' : 'still sends null — NOT the fixed version'}`);
} catch (e) { console.log(`whole-car repair: couldn't check (${e.message})`); }
// a quest over: the car stopped and takes no damage from the finish line (play/questUi.js over; 2026-10-16) — the live
// game's code has it
try {
  const src = await (await fetch(`${GAME}/play/questUi.js`)).text();
  console.log(`a quest's finish: the live game ${/get over\(\)/.test(src) && /get stopping\(\)/.test(src) ? 'stops the car and takes no damage after the line — ok' : 'is NOT the version that stops the car after the line'}`);
} catch (e) { console.log(`a quest's finish: couldn't check (${e.message})`); }
const browser = await chromium.launch();
for (const [name, url, wait] of [['the account page', `${GAME}/account/`, 15000], ['the game', `${GAME}/`, 45000]]) {
  console.log(`\n== ${name}: ${url}`);
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(`  console ${m.type()}: ${m.text().slice(0, 400)}`); });
  page.on('pageerror', e => console.log(`  page error: ${String(e.stack ?? e).slice(0, 600)}`));
  page.on('requestfailed', r => console.log(`  request failed: ${r.method()} ${r.url().slice(0, 200)} — ${r.failure()?.errorText}`));
  page.on('response', r => { if (r.status() >= 400) console.log(`  answer ${r.status()}: ${r.request().method()} ${r.url().slice(0, 200)}`); });
  const sounds = { opus: 0, wav: 0, failed: 0 };
  page.on('response', r => { const u = r.url(); if (!/\/assets\/sounds\//.test(u)) return; if (r.status() >= 400) sounds.failed++; else if (u.endsWith('.opus')) sounds.opus++; else if (u.endsWith('.wav')) sounds.wav++; });
  await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(e => console.log(`  goto: ${e.message}`));
  await page.waitForTimeout(wait);
  console.log(`  shows: ${(await page.textContent('body').catch(() => ''))?.replace(/\s+/g, ' ').trim().slice(0, 400)}`);
  if (name === 'the game') {
    // the dock and the News button in words, not message names ("dock.tow", "news.button": 2026-10-16)
    const shown = await page.evaluate(() => [...document.querySelectorAll('#krDock, .newsButton')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).join(' | ')).catch(() => '');
    const names = shown.match(/\b(dock|news)\.[a-zA-Z]+/g) ?? [];
    console.log(`  the dock and News: ${shown.slice(0, 300) || 'not shown'} — ${!shown ? 'not found' : names.length ? `MESSAGE NAMES SHOWN: ${names.join(', ')}` : 'in words — ok'}`);
    // the sound (docs/AUDIO.md): a key pressed (a browser starts sound only after one), driven a few seconds, then what
    // the game's sound system says — running on its worklet, what it loaded, how loud, what the audio thread costs
    const inWorld = () => page.evaluate(async () => (await import('/testtrack/test-scene.js')).debug.active?.file ?? null).catch(() => null);
    let world = null;
    for (let k = 0; k < 30 && !(world = await inWorld()); k++) await page.waitForTimeout(2000);
    await page.keyboard.down('KeyW'); await page.waitForTimeout(8000);
    const S = await page.evaluate(async () => {
      const { audioSystem } = await import('/audio/system.js'), A = audioSystem();
      if (!A) return null;
      const st = A.stats();
      return { state: st.state, worklet: st.worklet, quality: st.quality, cpu: st.cpu.audio, engines: A.loaded.engines, files: A.loaded.buffers.length, peakDb: 20 * Math.log10(Math.max(1e-9, st.limiter.peakOut)) };
    }).catch(e => ({ error: e.message }));
    await page.keyboard.up('KeyW');
    console.log(`  sound (in ${world ?? 'no world yet'}): ${S ? (S.error ?? `${S.state}, ${S.worklet ? 'on the worklet' : 'no worklet'}, quality ${S.quality}; engines ${S.engines.join(', ') || 'none'}; ${S.files} files; loudest ${S.peakDb.toFixed(1)} dBFS; the audio thread ${(S.cpu * 100).toFixed(1)}% of real time`) : 'not started'}`);
    console.log(`  sound files from the tiles: ${sounds.opus} Opus, ${sounds.wav} WAV, ${sounds.failed} failed`);
    // Adelaide (2026-10-11): the full map's Regions list has it, its Travel goes there, the ground streams in from the
    // tiles' address (the hint cards closed first, as a player would)
    const tilesSeen = { ok: 0, failed: 0 };
    page.on('response', r => { if (!/\/assets\/map\/adelaide\//.test(r.url())) return; if (r.status() >= 400) tilesSeen.failed++; else tilesSeen.ok++; });
    // (each step held to a few seconds: the runner draws a frame a second or two, and a click waits for one)
    for (const h of await page.locator('text=click to dismiss').all()) await h.click({ timeout: 5000 }).catch(() => {});
    await page.keyboard.press('Tab'); await page.waitForTimeout(3000);
    const row = page.locator('#questFinder .r', { hasText: 'Adelaide' });
    console.log(`  the full map's regions: ${(await page.locator('#questFinder .r').allInnerTexts().catch(() => [])).map(s => s.replace(/\s+/g, ' ')).join(' | ') || 'none shown'}`);
    const t0 = Date.now();
    if (await row.count()) await row.locator('button[data-region="adelaide"]').click({ timeout: 10000 }).catch(e => console.log(`  Travel: ${e.message.split('\n')[0]}`));
    else {
      // (a signed-out visitor's full map has no quest finder, and so no regions list: into Adelaide the way the regions
      // menu goes, by its world file)
      console.log('  no regions list on the full map (signed out): entering Adelaide by its world file');
      await page.keyboard.press('Escape');
      void page.evaluate(async () => (await import('/testtrack/test-scene.js')).enter('scenes/map_v3.json?region=adelaide')).catch(e => console.log(`  enter: ${e.message.split('\n')[0]}`));
    }
    // (which region by the map it loaded: the world's file is scenes/map_v3.json for every region since Map v5 — 2026-12-08)
    let there = null;
    while (!there && Date.now() - t0 < 90000) {
      await page.waitForTimeout(1000);
      there = await Promise.race([new Promise(r => setTimeout(() => r(null), 10000)), page.evaluate(async () => { const w = (await import('/testtrack/test-scene.js')).debug.active; return (w?.track?.mapV3?.manifest ?? w?.file ?? '').includes('adelaide') && w.stream && !w.held && !w.spawning ? { label: document.getElementById('map3Label')?.textContent, where: document.getElementById('map3Where')?.innerText?.replace(/\n/g, ' · '), y: +w.sim.vehicle.body.translation().y.toFixed(1) } : null; }).catch(() => null)]);
    }
    console.log(`  Adelaide: ${there ? `drivable after ${((Date.now() - t0) / 1000).toFixed(1)} s · ${there.where} · height ${there.y} m · ${there.label}` : 'not reached in 90 s'} · ${tilesSeen.ok} of its files fetched, ${tilesSeen.failed} failed`);
    await page.screenshot({ path: 'live-adelaide.png', timeout: 20000 }).catch(e => console.log(`  screenshot: ${e.message.split('\n')[0]}`));
    // the weather (2026-12-08; docs/WEATHER.md): what it says (a test browser gets clear), then rain and snow forced — the
    // panel, the road, the tyres' grip
    if (there) for (const kind of [null, 'rain', 'snow']) {
      if (kind) { await page.evaluate(k => kr.weather(k), kind).catch(() => {}); await page.waitForTimeout(1500); }
      const wx = await page.evaluate(() => { const n = kr.weatherNow(), v = window.__map3.sim.vehicle; return { mode: n.mode, kind: n.kind, temp: +n.temp.toFixed(1), road: Object.fromEntries(Object.entries(n.road).map(([a, b]) => [a, +b.toFixed(2)])), grip: v.wheels.map(x => +x.grip.toFixed(2)), panel: document.getElementById('weatherBox')?.innerText.replace(/\n/g, ' | ') }; }).catch(e => e.message.split('\n')[0]);
      console.log(`  weather${kind ? ` (${kind} forced)` : ''}: ${JSON.stringify(wx)}`);
      if (kind) { await page.screenshot({ path: `live-${kind}.png`, timeout: 20000 }).catch(() => {}); }
    }
    await page.evaluate(() => kr.weather(null)).catch(() => {});
    // the Stelvio Pass (2,760 m up: the car was never put down there, "Loading the world" for good, until 2026-10-16)
    const t1 = Date.now();
    void page.evaluate(async () => (await import('/testtrack/test-scene.js')).enter('scenes/map_v3.json?region=stelvio')).catch(e => console.log(`  enter: ${e.message.split('\n')[0]}`));
    let up = null;
    while (!up && Date.now() - t1 < 90000) {
      await page.waitForTimeout(1000);
      up = await Promise.race([new Promise(r => setTimeout(() => r(null), 10000)), page.evaluate(async () => { const w = (await import('/testtrack/test-scene.js')).debug.active; return (w?.track?.mapV3?.manifest ?? w?.file ?? '').includes('stelvio') && w.stream && !w.spawning ? { y: +w.sim.vehicle.body.translation().y.toFixed(1) } : null; }).catch(() => null)]);
    }
    console.log(`  Stelvio: ${up ? `drivable after ${((Date.now() - t1) / 1000).toFixed(1)} s · height ${up.y} m` : 'NOT drivable in 90 s (the car not put down)'}`);
  }
  await page.screenshot({ path: `live-${name.replace(/\W+/g, '-')}.png` });
}
// (the region you were last in: to Adelaide, then the page reloaded — where it opens, and what this browser remembers)
{
  console.log('\n== the last region, after a reload');
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', e => console.log(`  page error: ${String(e).slice(0, 300)}`));
  const where = () => page.evaluate(async () => { const { debug } = await import('/testtrack/test-scene.js'); return { manifest: debug.active?.track?.mapV3?.manifest ?? null, kept: localStorage.getItem('kr.lastRealWorld.v1') }; }).catch(e => ({ error: e.message }));
  await page.goto(`${GAME}/`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(async () => !!(await import('/testtrack/test-scene.js')).debug.active, null, { timeout: 120000 }).catch(() => {});
  console.log(`  first: ${JSON.stringify(await where())}`);
  await page.evaluate(async () => { const t = await import('/testtrack/test-scene.js'); await t.enter('scenes/map_v3.json?region=adelaide'); }).catch(e => console.log(`  enter: ${e.message}`));
  console.log(`  after going to Adelaide: ${JSON.stringify(await where())}`);
  await page.reload({ waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(async () => !!(await import('/testtrack/test-scene.js')).debug.active, null, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(5000);
  console.log(`  after the reload: ${JSON.stringify(await where())}`);
}
await browser.close();
