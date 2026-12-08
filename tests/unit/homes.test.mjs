// Your own garages (docs/HOMES.md): how many your level allows, buying, levelling up, themes, decorations on their
// spots, selling, a save put right on loading — and where one may be built, on a real map (garage/homeSite.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { loadGarageData } from '../../garage/data.js';
import { LocalPlayerService } from '../../garage/player/service.js';
import { MemoryStorage } from '../../garage/player/storage.js';
import { checkProfile } from '../../garage/player/profile.js';
import { capacity } from '../../garage/shop.js';
import { homesAllowed, nextHome, spotLayout, spotsOf, roomOf, cleanHomes, FRONT } from '../../garage/homes.js';
import { siteCheck } from '../../garage/homeSite.js';
import { createNetwork } from '../../route/network.js';
import { transverseMercator } from '../../map/build/format/projection.js';
import { xpForLevel } from '../../quest/rules.js';

const readJson = async f => JSON.parse(fs.readFileSync(f, 'utf8'));
const { db } = await loadGarageData(readJson);
const quests = { config: await readJson('data/quests.json') };
const cfg = db.homes;
const PLACE = { lat: -34.92, lon: 138.6, alt: 40, heading: 90 };
const away = (m, from = PLACE) => ({ ...from, lat: from.lat + m / 111_320 });
async function make(level = 1) {
  const s = new LocalPlayerService({ db, storage: new MemoryStorage(), quests });
  await s.init();
  await s.addMoney(2_000_000);
  if (level > 1) await s.addXp(xpForLevel(level, quests.config));
  return s;
}

test('the settings are there and make sense: three at most, all three at the top level', () => {
  assert.ok(cfg, 'data/homes.json loads as db.homes');
  assert.equal(cfg.max, 3);
  assert.equal(homesAllowed(cfg, 1), 0);
  assert.equal(homesAllowed(cfg, cfg.slots[0].level), 1);
  assert.equal(homesAllowed(cfg, quests.config.levels.max), 3);
  assert.ok(cfg.slots.every((s, k) => !k || (s.level > cfg.slots[k - 1].level && s.price > cfg.slots[k - 1].price)), 'each later and dearer');
  for (const L of cfg.levels) assert.ok(cfg.rooms[L.room], `level ${L.level}'s room`);
  for (const kind of ['floor', 'walls', 'neon']) assert.ok(Object.values(cfg.themes[kind]).some(t => !t.price), `a free ${kind}`);
});

test('every level\'s spots fit its room, clear of the lift, the ROADBOOK and the way out, and none overlap', () => {
  for (const L of cfg.levels) {
    const home = { level: L.level }, spots = spotsOf(cfg, home), room = roomOf(cfg, home), lay = spotLayout(room);
    assert.equal(spots.length, L.spots, `level ${L.level}: all ${L.spots} spots (${lay.floor.length} floor, ${lay.wall.length} wall to choose from)`);
    for (const s of spots) {
      assert.ok(Math.abs(s.x) <= room.width / 2 && s.z >= FRONT - room.depth && s.z <= FRONT, `${s.id} inside the room`);
      if (s.kind === 'floor') {
        assert.ok(!(Math.abs(s.x) < 3.4 && s.z > -4), `${s.id} not in the bay or the way out (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
        assert.ok(Math.hypot(s.x - 2.15, s.z + 0.95) > 1.8, `${s.id} not on the ROADBOOK's stand`);
      }
    }
    const floor = spots.filter(s => s.kind === 'floor');
    for (const a of floor) for (const b of floor) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.9, `${a.id} and ${b.id} apart`);
    // (a level keeps the spots the one before had: decorations stay put)
    const before = cfg.levels.find(x => x.level === L.level - 1);
    if (before) { const ids = new Set(spots.map(s => s.id)); for (const s of spotsOf(cfg, { level: before.level })) assert.ok(ids.has(s.id), `${s.id} still there at level ${L.level}`); }
  }
});

test('buying one: only at the level for it, with the money, well apart from your others', async () => {
  const low = await make(1);
  let r = await low.buyHome({ name: 'Too soon', region: 'adelaide', location: PLACE });
  assert.equal(r.ok, false); assert.match(r.error, new RegExp(`level ${cfg.slots[0].level}`));
  const s = await make(cfg.slots[0].level), before = s.profile.money;
  r = await s.buyHome({ name: '  Nitro   Nest ', region: 'adelaide', location: PLACE });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.home.name, 'Nitro Nest');
  assert.equal(r.home.level, 1);
  assert.equal(s.profile.money, before - cfg.slots[0].price);
  assert.equal(nextHome(cfg, s.profile, cfg.slots[0].level).open, false, 'the second is for a higher level');
  await s.addXp(xpForLevel(cfg.slots[1].level, quests.config));
  r = await s.buyHome({ name: 'Too close', region: 'adelaide', location: away(50) });
  assert.equal(r.ok, false); assert.match(r.error, /apart/);
  r = await s.buyHome({ region: 'adelaide', location: away(2000) });
  assert.equal(r.ok, true, r.error);
  assert.equal(s.profile.homes.length, 2);
});

test('levelling up: the player level each needs, its cost, more car spaces', async () => {
  const s = await make(cfg.slots[0].level);
  const { home } = await s.buyHome({ region: 'adelaide', location: PLACE });
  const room0 = capacity(db, s.profile);
  let r = await s.upgradeHome(home.id);
  if (cfg.slots[0].level < cfg.levels[1].playerLevel) { assert.equal(r.ok, false); assert.match(r.error, /level/); await s.addXp(xpForLevel(quests.config.levels.max, quests.config)); r = await s.upgradeHome(home.id); }
  assert.equal(r.ok, true, r.error);
  for (let k = 2; k < cfg.levels.length; k++) assert.equal((await s.upgradeHome(home.id)).ok, true);
  const top = s.profile.homes[0];
  assert.equal(top.level, cfg.levels.at(-1).level);
  assert.equal((await s.upgradeHome(home.id)).ok, false, 'no further than the top');
  assert.equal(top.paid, cfg.slots[0].price + cfg.levels.slice(1).reduce((n, L) => n + L.cost, 0));
  assert.equal(capacity(db, s.profile) - room0, cfg.levels.at(-1).cars - cfg.levels[0].cars);
});

test('decorations: bought into the box, placed on a spot of their kind, taken down; themes bought and used', async () => {
  const s = await make(quests.config.levels.max);
  const { home } = await s.buyHome({ region: 'adelaide', location: PLACE });
  const spots = spotsOf(cfg, home), floor = spots.find(x => x.kind === 'floor').id, wall = spots.find(x => x.kind === 'wall').id;
  let r = await s.buyDecor('tyres', { homeId: home.id, spot: floor });
  assert.equal(r.ok, true, r.error);
  assert.equal(s.profile.homes[0].decor[floor], 'tyres');
  r = await s.placeDecor(home.id, wall, 'tyres');
  assert.equal(r.ok, false, 'a floor thing not on a wall');
  assert.equal((await s.buyDecor('arcade')).ok, false, 'an arcade racer needs a level 3 garage');
  await s.buyDecor('toolchest');
  assert.equal((await s.placeDecor(home.id, floor, 'toolchest')).ok, true);
  assert.deepEqual(s.profile.decor.box, { tyres: 1 }, 'what was there went back in the box');
  assert.equal((await s.placeDecor(home.id, floor, null)).ok, true);
  assert.deepEqual(s.profile.decor.box, { tyres: 1, toolchest: 1 });
  assert.equal((await s.setHomeTheme(home.id, { floor: 'checker' })).ok, false, 'not bought yet');
  assert.equal((await s.buyTheme('floor', 'checker')).ok, true);
  assert.equal((await s.setHomeTheme(home.id, { floor: 'checker', walls: 'brick' })).ok, false, 'brick not bought');
  assert.equal((await s.setHomeTheme(home.id, { floor: 'checker' })).ok, true);
  assert.equal((await s.setHomeTheme(home.id, { neon: 'pink' })).ok, false, 'neon needs level 2 (and pink bought)');
  assert.equal((await s.renameHome(home.id, '')).ok, false);
  assert.equal((await s.renameHome(home.id, 'Midnight Club House Of Speed Extra Long')).home.name.length, cfg.nameMax);
});

test('selling one: part of what it cost back, its decorations to the box — not while its car spaces are needed', async () => {
  const s = await make(quests.config.levels.max);
  const { home } = await s.buyHome({ region: 'adelaide', location: PLACE });
  await s.buyDecor('cones', { homeId: home.id, spot: spotsOf(cfg, home).find(x => x.kind === 'floor').id });
  const before = s.profile.money;
  const r = await s.sellHome(home.id);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.amount, Math.floor(cfg.slots[0].price * cfg.sellBack));
  assert.equal(s.profile.money, before + r.amount);
  assert.deepEqual(s.profile.homes, []);
  assert.equal(s.profile.decor.box.cones, 1);
});

test('a save put right on loading: bad garages dropped, decorations off missing or wrong spots back in the box', () => {
  const p = { homes: [
    { id: 'home1', name: '<b>Hi</b>', location: { lat: 1, lon: 2, heading: 400 }, level: 99, theme: { floor: 'lava' }, decor: { f1: 'tyres', w1: 'tyres', f999: 'cones', f2: 'nothing' } },
    { id: 'home2', name: 'x', location: { lat: 'no' }, level: 1 },
    { id: 'home1', name: 'again', location: { lat: 1, lon: 2, heading: 0 }, level: 1 },
  ], decor: { box: { clock: 2, bogus: 3 }, themes: ['floor.checker', 'floor.nope'] } };
  cleanHomes(cfg, p);
  assert.equal(p.homes.length, 1);
  const h = p.homes[0];
  assert.equal(h.name, 'bHi/b');
  assert.equal(h.level, cfg.levels.at(-1).level);
  assert.equal(h.location.heading, 40);
  assert.equal(h.theme.floor, 'concrete');
  assert.deepEqual(h.decor, { f1: 'tyres' });
  assert.deepEqual(p.decor, { box: { clock: 2, tyres: 1, cones: 1 }, themes: ['floor.checker'] });
  // (through the save's own check too)
  const s = checkProfile({ version: 4, money: 0, nextId: 1, cars: {}, parts: {}, currentCar: null, homes: [{ id: 'a', name: 'A', location: { lat: 0, lon: 0, heading: 0 }, level: 1 }] }, db);
  assert.equal(s.profile.homes[0].theme.walls, 'workshop');
});

// ---------- where one may stand: a real map (Munich: the baked region's road graph) ----------
test('where one may be built: beside an ordinary road, not by a junction or on a motorway, away from what else is there', async () => {
  const r = JSON.parse(fs.readFileSync('data/map/baked.json', 'utf8')).regions.find(x => x.id === 'munich');
  const manifest = JSON.parse(fs.readFileSync(r.manifest, 'utf8')), base = r.manifest.replace(/manifest\.json$/, '');
  const G = JSON.parse(zlib.gunzipSync(fs.readFileSync(base + manifest.files.graph)));
  const P = transverseMercator(manifest.projection.lat0, manifest.projection.lon0), N = createNetwork(G, { P, bbox: manifest.bbox });
  const C = cfg.placement, check = (x, z, o = {}) => siteCheck({ x, z, N, ground: null, occupied: null, cfg: C, fit: null, ...o });
  const at = (sg, s) => N.pointOn(sg, s);
  // off every road
  assert.equal(check(1e6, 1e6).code, 'road');
  // a motorway
  const mw = N.segs.find(s => s.class === 'motorway' && s.length > 200 && !s.structure);
  if (mw) { const p = at(mw, mw.length / 2); assert.equal(check(p.x, p.z).code, 'class'); }
  // right by a junction (a road's end where three or more meet)
  const j = N.segs.find(s => C.classes.includes(s.class) && s.length > 120 && N.degree[s.from] >= 3 && (!s.structure || s.structure === 'ground') && !(s.layer ?? 0) && !s.link);
  { const p = at(j, 4); assert.equal(check(p.x, p.z).code, 'junction'); }
  // the middle of a long straight ordinary road: it fits (the map's buildings and ground aside) …
  let ok = null;
  for (const s of N.segs) {
    if (!C.classes.includes(s.class) || s.length < 160 || (s.structure && s.structure !== 'ground') || (s.layer ?? 0) || s.link) continue;
    const p = at(s, s.length / 2), res = check(p.x, p.z);
    if (res.ok) { ok = { p, res }; break; }
  }
  assert.ok(ok, 'somewhere fits');
  assert.ok(ok.res.site.bearing >= 0 && ok.res.site.bearing < 360);
  // … the other side faces the other way …
  const other = check(ok.p.x, ok.p.z, { side: -ok.res.site.side });
  if (other.ok) assert.ok(Math.abs(((other.res?.site ?? other.site).bearing - ok.res.site.bearing + 540) % 360 - 180) > 170);
  // … but not by the start, a quest, the map's garage or another of yours
  for (const kind of ['spawn', 'marker', 'garage', 'home']) {
    const res = check(ok.p.x, ok.p.z, { avoid: [{ x: ok.p.x + 20, z: ok.p.z, kind }] });
    assert.equal(res.code, `near-${kind}`, kind);
  }
});
