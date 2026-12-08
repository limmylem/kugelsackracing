// The ROADBOOK with no server (roadbook/local.js): the same rules as the server's, kept on the device — events heard
// once by their key, tokens paid once, the shop, the season's clock, and the save's actions turned into events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadRoadbook } from '../../roadbook/data.js';
import { createLocalRoadbook, memoryStore } from '../../roadbook/local.js';

const all = await loadRoadbook(async f => JSON.parse(fs.readFileSync(f, 'utf8')));
const DAY = 86_400_000;
const make = (opts = {}) => { let now = Date.parse('2026-12-08T10:00:00Z'); const clock = () => now; const store = memoryStore(); return { L: createLocalRoadbook({ store, clock, all, ...opts }), store, tick: ms => { now += ms; } }; };

test('the season starts the first time it is opened, with the server view\'s shape', async () => {
  const { L } = make();
  const v = await L.view();
  assert.equal(v.season.id, all.current);
  assert.equal(v.season.status, 'live');
  assert.equal(v.points, 0);
  assert.equal(v.tokens, 0);
  for (const k of ['chapters', 'challenges', 'expeditions', 'shop', 'places', 'tokenHistory', 'owned', 'history']) assert.ok(k in v, k);
  assert.equal(v.chapters[0].open, true);
  assert.ok(v.chapters.slice(1).every(c => !c.open));
});

test('an event counts once by its key; its tokens go in the ledger', async () => {
  const { L } = make();
  const paid = await L.hear('quest:a1', { type: 'race_finished', data: { questType: 'sprint', medal: 'gold', place: 1, win: true, mp: false } });
  assert.equal(paid.length, 1);
  assert.equal(await L.hear('quest:a1', { type: 'race_finished', data: {} }), null);
  const v = await L.view();
  assert.equal(v.points, 40);
  assert.equal(v.tokens, 20);
  assert.equal(v.history.racesEntered, 1);
  assert.equal(v.history.wins, 1);
  assert.equal(v.tokenHistory[0].amount, 20);
});

test('finishing a chapter opens the next; the shop takes tokens once', async () => {
  const { L } = make();
  await L.hear('a', { type: 'race_finished', data: { win: false } });
  await L.hear('b', { type: 'part_installed', data: { partId: 'x' } });
  await L.hear('c', { type: 'photo_saved', data: {} });
  await L.hear('d', { type: 'distance_driven', data: { metres: 26_000 } });
  let v = await L.view();
  assert.equal(v.points, 150);
  assert.ok(v.chapters.find(c => c.id === 'the_underground').open);
  assert.ok(v.chapters.find(c => c.id === 'first_night_out').milestone);
  const cheapest = v.shop.slice().sort((a, b) => a.price - b.price)[0];
  assert.ok(v.tokens >= cheapest.price, `${v.tokens} tokens for ${cheapest.price}`);
  await L.buy(cheapest.id);
  await assert.rejects(L.buy(cheapest.id), /already/);
  v = await L.view();
  assert.ok(v.shop.find(i => i.id === cheapest.id).owned);
  assert.ok(v.owned.items.some(i => i.id === cheapest.id));
});

test('the season ends after its length: leftover tokens become cash, once; the shop closes', async () => {
  const cash = [];
  const { L, tick } = make({ payCash: n => cash.push(n) });
  await L.hear('a', { type: 'race_finished', data: {} });
  tick(57 * DAY);
  const v = await L.view();
  assert.equal(v.season.status, 'ended');
  assert.equal(v.tokens, 0);
  assert.deepEqual(cash, [40]);
  await L.view();
  assert.deepEqual(cash, [40]);
  await assert.rejects(L.buy(v.shop[0].id), /ended/);
});

test('it is kept in its store and read back', async () => {
  const { L, store } = make();
  await L.hear('a', { type: 'race_finished', data: {} });
  const again = createLocalRoadbook({ store, clock: () => Date.parse('2026-12-09T10:00:00Z'), all });
  assert.equal((await again.view()).points, 40);
});

test('the save\'s actions become events (and failed ones don\'t)', async () => {
  const { L } = make();
  const player = {
    profile: { cars: { c1: { carId: 'hatch' } }, parts: { p1: { partId: 'tyre_sport' } } },
    async finishQuest(result) { return { ok: true, valid: true, medal: 'gold' }; },
    async installPart() { return { ok: true }; },
    async buyCar() { return { ok: false, error: 'no money' }; },
  };
  L.listenTo(player);
  await player.finishQuest({ status: 'finished', attemptId: 'q1', place: 1 }, { quest: { type: 'sprint' } });
  await player.installPart('c1', 'p1');
  await player.buyCar('x');
  await new Promise(r => setTimeout(r, 20));
  const v = await L.view();
  assert.equal(v.history.racesEntered, 1);
  assert.equal(v.history.cars.partsFitted, 1);
  assert.equal(v.history.cars.bought, 0);
  assert.equal(v.points, 80);
});
