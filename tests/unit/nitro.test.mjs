// Nitro kits (data/parts/nitro, physics/nitro.js): they fit every car and set its nitro; held, the button adds torque
// (the car gets away faster) and empties the bottle, which fills again when let go; it only fires with the throttle
// down, in gear and above the revs it needs; run dry while held it waits for enough for a burst; a car without a kit
// drives exactly the same with the button held or not.
// npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from '../harness.mjs';
import { createSimulation } from '../../physics/sim.js';
import { Nitro, NITRO } from '../../physics/nitro.js';

const H = await harness();
const KITS = ['nitro_5lb', 'nitro_10lb', 'nitro_twin_15lb'];
const specWith = (ids = [], carId) => { const g = H.garage(null, carId); for (const id of ids) { const r = g.install(id); assert.ok(r.ok, `${id} on ${carId ?? 'the starter car'}: ${r.errors?.map(e => e.message).join(' ')}`); } return g.stats().spec; };

// From standstill, flat out for some seconds (the button held or not): how far, how fast, the bottle after
function run(spec, { seconds = 5, nitro = false, from = 0 } = {}) {
  const sim = createSimulation(H.RAPIER, { settings: H.settings, spec, sockets: H.socketsOf(spec), track: H.track });
  sim.resetCar({ position: [0, 0, -2500], headingDeg: 0, speed: from });
  const v = sim.vehicle;
  for (let i = 0; i < seconds / sim.dt; i++) sim.step({ device: 'wheel', throttle: 1, brake: 0, steer: 0, handbrake: false, nitro });
  const p = v.body.translation();
  return { v, speed: v.forwardSpeed(), x: p.x, z: p.z, nitro: v.nitro.snapshot() };
}

test('the kits fit every car and set its nitro; a stock car has none', () => {
  for (const carId of Object.keys(H.db.cars)) for (const id of KITS) {
    const n = specWith([id], carId).nitro;
    assert.ok(n.capacity > 0 && n.power > 0 && n.refill > 0, `${id} on ${carId}: ${JSON.stringify(n)}`);
  }
  assert.equal(specWith().nitro.capacity, 0);
  // (a bigger kit: more of it, and more of a shove)
  const [a, b, c] = KITS.map(id => specWith([id]).nitro);
  assert.ok(a.capacity < b.capacity && b.capacity < c.capacity && a.power < b.power && b.power < c.power);
});

test('held: the car pulls harder, the bottle empties; a bigger kit harder still where there\'s grip for it; from a standstill no slower', () => {
  const plain = run(specWith(['nitro_10lb']), { seconds: 5, from: 15 });
  const boosted = run(specWith(['nitro_10lb']), { seconds: 5, from: 15, nitro: true });
  assert.ok(boosted.speed > plain.speed * 1.05, `5 s flat out from 54 km/h: ${(plain.speed * 3.6).toFixed(0)} km/h, with nitro ${(boosted.speed * 3.6).toFixed(0)} km/h`);
  assert.ok(boosted.nitro.level < 0.75 && plain.nitro.level === 1, `the bottle: ${boosted.nitro.level.toFixed(2)} used, ${plain.nitro.level} not`);
  // (a bigger kit pulls harder where the tyres have grip to spare — from 90 km/h; lower down, where both already give all
  // the grip allows (progressive: physics/nitro.js), it's about level, its extra weight costing a little)
  const fast10 = run(specWith(['nitro_10lb']), { seconds: 4, from: 25, nitro: true }), fastTwin = run(specWith(['nitro_twin_15lb']), { seconds: 4, from: 25, nitro: true });
  assert.ok(fastTwin.speed > fast10.speed, `from 90 km/h: twin kit ${(fastTwin.speed * 3.6).toFixed(1)} km/h against ${(fast10.speed * 3.6).toFixed(1)}`);
  const twin = run(specWith(['nitro_twin_15lb']), { seconds: 5, from: 15, nitro: true });
  assert.ok(twin.speed > boosted.speed * 0.98, `from 54 km/h: twin kit ${(twin.speed * 3.6).toFixed(0)} km/h against ${(boosted.speed * 3.6).toFixed(0)}`);
  // (straight on: it pushes, it doesn't pull the car aside)
  assert.ok(Math.abs(boosted.x) < 1.5, `${boosted.x.toFixed(2)} m aside`);
  // (from a standstill, it's held back while the wheels spin: never worse off for pressing it)
  const still = run(specWith(['nitro_10lb']), { seconds: 5 }), stillN = run(specWith(['nitro_10lb']), { seconds: 5, nitro: true });
  assert.ok(stillN.speed >= still.speed * 0.99, `from a standstill: ${(still.speed * 3.6).toFixed(1)} km/h, with nitro ${(stillN.speed * 3.6).toFixed(1)} km/h`);
});

test('no kit: the button changes nothing at all', () => {
  const a = run(specWith(), { seconds: 4 }), b = run(specWith(), { seconds: 4, nitro: true });
  assert.equal(b.speed, a.speed);
  assert.equal(b.z, a.z);
  assert.equal(b.nitro.fitted, false);
});

test('the bottle: only with the throttle down, in gear, above its revs; fills again when let go; dry, it waits for a burst', () => {
  const n = new Nitro({ capacity: 4, power: 0.5, refill: 20 }), dt = 1 / 120, go = { want: true, throttle: 1, gear: 2, rpm: 4000 };
  const steps = (s, input) => { let f = 1; for (let i = 0; i < s / dt; i++) f = n.step(dt, input); return f; };
  assert.equal(steps(0.5, { ...go, throttle: 0.3 }), 1, 'part throttle: nothing');
  assert.equal(steps(0.5, { ...go, gear: 0 }), 1, 'neutral: nothing');
  assert.equal(steps(0.5, { ...go, rpm: NITRO.minRpm - 100 }), 1, 'too few revs: nothing');
  assert.equal(n.snapshot().level, 1);
  assert.ok(steps(1, go) > 1.45, 'firing: half as much torque again');
  assert.ok(Math.abs(n.snapshot().level - 0.75) < 0.01, `a second of four: ${n.snapshot().level.toFixed(3)} left`);
  steps(3.5, go);
  assert.equal(n.snapshot().level, 0, 'empty');
  // (held on, dry: nothing until there's enough for a burst — no sputtering on what trickles back)
  const f = steps(NITRO.refillDelay + 20 * NITRO.ready * 0.5, go);
  assert.equal(f, 1); assert.equal(n.snapshot().active, false);
  // (let go: it fills, empty to full in its refill time — here already past its delay, held dry)
  const before = n.snapshot().level;
  steps(10, { ...go, want: false });
  assert.ok(Math.abs(n.snapshot().level - before - 0.5) < 0.02, `half a bottle in half its refill time: ${before.toFixed(2)} → ${n.snapshot().level.toFixed(2)}`);
  // (and after firing, it waits a moment before filling)
  const m = new Nitro({ capacity: 4, power: 0.5, refill: 20 });
  for (let i = 0; i < 1 / dt; i++) m.step(dt, go);
  const used = m.snapshot().level;
  for (let i = 0; i < (NITRO.refillDelay * 0.9) / dt; i++) m.step(dt, { ...go, want: false });
  assert.equal(m.snapshot().level, used, 'not straight away');
  steps(15, { ...go, want: false });
  assert.equal(n.snapshot().level, 1);
  // (the driven wheels already spinning, traction control cutting: it holds back)
  const k = new Nitro({ capacity: 4, power: 0.5, refill: 20 });
  for (let i = 0; i < 1 / dt; i++) k.step(dt, { ...go, slipping: true });
  assert.equal(k.snapshot().level, 1);
  // (a kit with nothing in it never boosts)
  assert.equal(new Nitro({}).step(dt, go), 1);
});

test('it never spins the car: every car and kit, held flat out from a standstill for 12 s, stays on the line the car keeps without pressing it', () => {
  // (the twin kit spun the Kaze GT at 110 km/h in third before it was progressive and cut at once on wheelspin: 2026-12-08.
  // Compared with the same car flat out without it: some wander or lose it on their own here — the Vortex R drifts
  // aside, the Apex V8 spins at 95 km/h and the Brute 500 wanders near 100 (docs/KNOWN_ISSUES.md) — and nitro mustn't
  // make that worse)
  // (the kit fitted both times: its weight moves the car's balance a little either way — the button is what's judged)
  for (const carId of Object.keys(H.db.cars)) {
    for (const id of KITS) {
      const own = run(specWith([id], carId), { seconds: 12 }), r = run(specWith([id], carId), { seconds: 12, nitro: true });
      assert.ok(Math.abs(r.x) <= Math.abs(own.x) + 2 && r.speed >= Math.min(own.speed, 15 / 3.6) - 3, `${id} on ${carId}: ${(r.speed * 3.6).toFixed(0)} km/h forward, ${r.x.toFixed(1)} m aside (without it: ${(own.speed * 3.6).toFixed(0)} km/h, ${own.x.toFixed(1)} m)`);
    }
  }
});
