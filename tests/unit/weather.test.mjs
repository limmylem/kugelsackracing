// The open world's weather (physics/weather.js, data/weather.json; docs/WEATHER.md): the same for everyone at the same
// moment and changing every few minutes, each kind following on sensibly; real seasons keep to the city's climate (no
// snow in a summer's Adelaide, plenty in a winter's Stelvio); the road wets in the rain and dries after, snow settles
// below freezing, water left on it freezes; a tyre's grip goes as measured (wet, snow, ice), a slick's worst in the wet,
// aquaplaning with speed and depth; and a car stops shorter on a dry road than a wet one, and far shorter than on ice.
// npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { harness } from '../harness.mjs';
import { createSimulation } from '../../physics/sim.js';
import { forecast, createRoad, wheelGrip, seasonOf } from '../../physics/weather.js';

const cfg = JSON.parse(fs.readFileSync(new URL('../../data/weather.json', import.meta.url)));
const KINDS = Object.keys(cfg.kinds);
const DAY = 86400000, T0 = Date.UTC(2026, 11, 8);
const sweep = (F, from, days, step = 60000, opts = {}) => { const out = []; for (let t = from; t < from + days * DAY; t += step) out.push(F.at(t, opts)); return out; };

test('the forecast: the same for everyone, a change every few minutes, every kind coming round', () => {
  const a = forecast(cfg, { region: 'adelaide' }), b = forecast(cfg, { region: 'adelaide' });
  for (let t = T0; t < T0 + DAY; t += 7 * 60000 + 13000) assert.deepEqual(a.at(t), b.at(t));
  const W = sweep(a, T0, 7), seen = new Set(W.map(w => w.kind));
  for (const k of KINDS) assert.ok(seen.has(k), `${k} never came round in a week`);
  // (spells of the spell's length: a week of minutes has ~600–1,500 changes of spell, and some keep their kind)
  let changes = 0; for (let i = 1; i < W.length; i++) if (W[i].kind !== W[i - 1].kind) changes++;
  assert.ok(changes > 7 * 24 * 60 / cfg.spell.maxMinutes / 2 && changes < 7 * 24 * 60 / cfg.spell.minMinutes, `${changes} changes in a week`);
  // (a change blends over a minute and a half: no jump in the rain's strength from one second to the next)
  for (let t = T0; t < T0 + 3 * 3600000; t += 1000) { const x = a.at(t), y = a.at(t + 1000); assert.ok(Math.abs(x.rain - y.rain) < 2 && Math.abs(x.cloud - y.cloud) < 0.05, `a jump at ${new Date(t).toISOString()}`); }
  // (what's coming: the next kind, and when)
  const n = W.find(w => w.next);
  assert.ok(n.next.inMs > 0 && n.next.inMs <= cfg.spell.maxMinutes * 60000 && KINDS.includes(n.next.kind));
  // another city: other weather
  assert.notDeepEqual(sweep(forecast(cfg, { region: 'tokyo' }), T0, 1, 600000).map(w => w.kind), sweep(a, T0, 1, 600000).map(w => w.kind));
});

test('real seasons: the city\'s own climate for the date', () => {
  // (the south's summer is January's; the north's July's)
  assert.ok(seasonOf(Date.UTC(2026, 0, 15), -35) > 0.95 && seasonOf(Date.UTC(2026, 6, 15), -35) < 0.05);
  assert.ok(seasonOf(Date.UTC(2026, 6, 20), 46) > 0.95 && seasonOf(Date.UTC(2026, 0, 20), 46) < 0.05);
  const adelaide = sweep(forecast(cfg, { region: 'adelaide', mode: 'seasons' }), Date.UTC(2026, 0, 5), 7, 120000, { hours: 14 });
  assert.ok(adelaide.every(w => !w.snow && !w.ice), 'snow or ice in an Adelaide January');
  assert.ok(adelaide.filter(w => w.kind === 'clear').length > adelaide.length * 0.3, 'an Adelaide summer: mostly fine');
  assert.ok(adelaide.every(w => w.temp > 12 && w.temp < 40), `${Math.min(...adelaide.map(w => w.temp))}–${Math.max(...adelaide.map(w => w.temp))} °C`);
  const stelvio = sweep(forecast(cfg, { region: 'stelvio', mode: 'seasons' }), Date.UTC(2026, 0, 5), 7, 120000, { hours: 10 });
  assert.ok(stelvio.filter(w => w.snow > 0).length > stelvio.length * 0.25, 'a Stelvio winter: snow');
  // (the hills colder than the city: Mount Lofty, 700 m up, 4.5 °C colder)
  const F = forecast(cfg, { region: 'adelaide', mode: 'seasons' }), low = F.at(T0, { hours: 14, altitude: 50 }), high = F.at(T0, { hours: 14, altitude: 750 });
  assert.ok(Math.abs(low.temp - high.temp - 4.55) < 0.01, `${low.temp} → ${high.temp}`);
  // always clear: always clear
  assert.ok(sweep(forecast(cfg, { region: 'adelaide', mode: 'clear' }), T0, 1, 600000).every(w => w.kind === 'clear' && !w.rain));
});

test('the road: wet in the rain and dry after, snow below freezing and not above, water freezing to ice', () => {
  const K = cfg.kinds, W = (k, temp, over = {}) => ({ cloud: K[k].cloud, rain: K[k].rain ?? 0, snow: K[k].snow ?? 0, ice: K[k].ice ?? 0, wind: 4, temp, ...over });
  const R = createRoad(cfg), run = (w, minutes) => { for (let i = 0; i < minutes * 2; i++) R.step(30, w); return R; };
  run(W('drizzle', 12), 30); assert.ok(R.water > 0.05 && R.water < 0.3, `drizzle: ${R.water} mm (damp)`);
  run(W('rain', 12), 30); assert.ok(R.water > 0.5 && R.water < 1.5, `rain: ${R.water} mm`);
  run(W('storm', 18), 30); assert.ok(R.water > 2 && R.water <= cfg.road.water.maxMm, `a storm: ${R.water} mm (standing water)`);
  // (after the storm, a sunny warm day: draining in minutes, dry within the hour)
  run(W('clear', 24), 10); assert.ok(R.water < 1 && R.water > 0.05, `10 minutes after: ${R.water} mm`);
  run(W('clear', 24), 50); assert.equal(R.water, 0, 'an hour after');
  run(W('snow', 2), 60); assert.equal(R.snow, 0, 'snow at 2 °C: it melts as it lands');
  run(W('snow', -3), 60); assert.ok(R.snow > 1.5, `an hour's snow at -3 °C: ${R.snow} cm`);
  run(W('clear', 8), 240); assert.equal(R.snow, 0, 'melted at 8 °C in an afternoon');
  run(W('rain', 6), 20); run(W('overcast', -3, { rain: 0 }), 30); assert.ok(R.ice > 0.5 && R.water < 0.2, `a wet road freezing: ice ${R.ice}`);
  run(W('clear', 10), 60); assert.equal(R.ice, 0, 'thawed');
});

test('a tyre\'s grip: as measured on wet roads, snow and ice; a slick worst in the wet; aquaplaning with speed and depth', () => {
  const road = (water = 0, snow = 0, ice = 0, temp = 15) => ({ water, snow, ice, temp });
  const at = (r, o = {}) => wheelGrip(cfg, r, { surface: 'tarmac', compound: 'road', width: 205, speed: 15, x: 0.5, z: 0.5, ...o });
  // dry: as it was; damp a little less; wet about 0.65–0.75 (wet asphalt 0.5–0.7 against dry's 0.9–1.0)
  assert.equal(at(road()).grip, 1);
  const damp = at(road(0.08)).grip, wet = at(road(1)).grip;
  assert.ok(damp > 0.85 && damp < 1, `damp: ${damp}`);
  assert.ok(wet > 0.6 && wet < 0.8, `wet: ${wet}`);
  assert.ok(at(road(1), { speed: 35 }).grip < wet, 'wet grip falls with speed');
  // a slick in the wet: far worse; a touring tyre a little better
  assert.ok(at(road(1), { compound: 'track_slick' }).grip < wet - 0.2);
  assert.ok(at(road(1), { compound: 'touring' }).grip > wet);
  // aquaplaning: none slowly, more the faster and deeper; a slick sooner, a narrow tyre later
  let deep = null;
  for (let x = 0; x < 200 && !deep; x += 3.7) if (at(road(3), { x, z: 1 }).depth > 3) deep = { x, z: 1 };
  assert.ok(deep, 'a puddle deeper than the road\'s average somewhere');
  assert.equal(at(road(3), { ...deep, speed: 15 }).aquaplane, 0);
  const a70 = at(road(3), { ...deep, speed: 19.5 }).aquaplane, a120 = at(road(3), { ...deep, speed: 33 }).aquaplane;
  assert.ok(a120 > a70 && a120 > 0.9, `aquaplaning at 70 km/h ${a70}, 120 km/h ${a120}`);
  assert.equal(at(road(0.25), { ...deep, speed: 40 }).aquaplane, 0, 'not on a merely wet road (a film, no standing water)');
  assert.ok(at(road(3), { ...deep, speed: 19.5, compound: 'track_slick' }).aquaplane > a70 + 0.2);
  assert.ok(at(road(3), { ...deep, speed: 19.5, width: 315 }).aquaplane > at(road(3), { ...deep, speed: 19.5, width: 175 }).aquaplane, 'a wide tyre aquaplanes sooner');
  // snow: about 0.3 (an all-terrain tyre better, a slick worse); off the road too
  const snow = at(road(0, 4)).grip;
  assert.ok(snow > 0.25 && snow < 0.35, `snow: ${snow}`);
  assert.ok(at(road(0, 4), { compound: 'all_terrain' }).grip > snow + 0.08 && at(road(0, 4), { compound: 'track_slick' }).grip < snow);
  assert.ok(at(road(0, 4)).rolling > 0.02, 'snow is harder to roll through');
  // ice: about a tenth, in patches — a road with ice on a share of it has some places with and some without
  const icy = [...Array(400)].map((_, i) => at(road(0, 0, 0.45, -3), { x: i * 3.1, z: i * 1.7 }).grip);
  assert.ok(Math.min(...icy) < 0.13, `on ice: ${Math.min(...icy)}`);
  assert.ok(icy.filter(g => g < 0.2).length > 60 && icy.filter(g => g > 0.8).length > 60, 'patches of ice, and road between them');
  // a performance tyre in the cold: a little less grip
  assert.ok(at(road(0, 0, 0, 0), { compound: 'semi_slick' }).grip < 0.95 && at(road(0, 0, 0, 0), { compound: 'touring' }).grip > 0.96);
});

test('a car stops shorter on a dry road than a wet one, and far shorter than on ice; the wind pushes it', async () => {
  const H = await harness();
  const spec = H.garage().stats().spec;
  assert.equal(spec.tyre.compound, 'road'); assert.ok(spec.tyre.width > 100);
  const stop = road => {
    const sim = createSimulation(H.RAPIER, { settings: H.settings, spec, sockets: H.socketsOf(spec), track: H.track });
    // (the test ground's grass: the weather worked out as on tarmac, the grass's own grip the same in every run)
    if (road) sim.setWeather((x, z, surface, speed, compound, width) => wheelGrip(cfg, road, { surface: 'tarmac', compound, width, speed, x, z }));
    sim.resetCar({ position: [0, 0, -2500], headingDeg: 0, speed: 100 / 3.6 });
    const v = sim.vehicle, z0 = v.body.translation().z;
    for (let i = 0; i < 30 / sim.dt && v.forwardSpeed() > 0.3; i++) sim.step({ device: 'wheel', throttle: 0, brake: 1, steer: 0, handbrake: false });
    return Math.abs(v.body.translation().z - z0);
  };
  const dry = stop(null), wet = stop({ water: 1, snow: 0, ice: 0, temp: 12 }), snow = stop({ water: 0, snow: 4, ice: 0, temp: -3 }), ice = stop({ water: 0, snow: 0, ice: 1, temp: -3 });
  assert.ok(wet > dry * 1.2 && wet < dry * 1.8, `from 100 km/h: dry ${dry.toFixed(1)} m, wet ${wet.toFixed(1)} m`);
  assert.ok(snow > dry * 2.2, `on snow ${snow.toFixed(1)} m`);
  assert.ok(ice > dry * 5, `on ice ${ice.toFixed(1)} m`);
  // a strong side wind: a car coasting at 90 km/h is blown along with it, either way
  const drift = wind => {
    const sim = createSimulation(H.RAPIER, { settings: H.settings, spec, sockets: H.socketsOf(spec), track: H.track });
    sim.resetCar({ position: [0, 0, -2500], headingDeg: 0, speed: 25 });
    const v = sim.vehicle; v.worldWind = v.wind = wind;
    for (let i = 0; i < 4 / sim.dt; i++) sim.step({ device: 'wheel', throttle: 0, brake: 0, steer: 0, handbrake: false });
    return v.body.translation().x;
  };
  const calm = drift([0, 0, 0]), east = drift([25, 0, 0]), west = drift([-25, 0, 0]);
  assert.ok(east > calm + 0.2 && west < calm - 0.2, `4 s in a 25 m/s side wind: ${east.toFixed(2)} m / ${west.toFixed(2)} m (calm ${calm.toFixed(2)} m)`);
});
