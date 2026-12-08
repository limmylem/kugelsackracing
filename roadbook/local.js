// The ROADBOOK with no server (docs/ROADBOOK.md "No server"): the same rules as the server's (roadbook/engine.js), run
// in the game and kept on this device. It hears what the player does from their own save's service (a race finished,
// a car bought or sold, a part fitted — the same events the server hears from its economy), the positions driven from
// the driving HUD's pings (play/roadbook.js), and answers what the server would: the view, a ping's awards, starting
// an Expedition, buying from the season's shop. Season Tokens are a ledger here too, each award paid once by its key.
//
//   const L = createLocalRoadbook({ store, clock, readJson, carOf })
//   await L.view()   await L.ping({ samples, carInstanceId })   await L.startExpedition(id)   await L.buy(itemId)
//   L.hear(key, { type, data })        an event, once by its key
//   L.listenTo(player)                 the save's service (garage/player/service.js): its actions become events
//   L.dev.event / tokens / endSeason / nextTarget / arrive      as the server's development commands
//
// The season's clock: a season that starts "when sign-ups open" (beta_open) starts here the first time this device
// plays it; one with a date, on that date. It runs lengthDays; then leftover tokens turn into cash, once (paid into the
// save by the player service's own addMoney, with its reason in the shop's log).

import { newProgress, applyEvent, applyPing, startExpedition, seasonView, chapterOpen, challengeProgress, unlocksOf } from './engine.js';
import { currentStage, stageTargets } from './expedition.js';
import { metresBetween } from './geo.js';
import { loadRoadbook } from './data.js';

const DAY = 86_400_000;
const KEY = 'driveWorld.roadbook.v1';

// a store: localStorage by default (one small JSON); a test gives its own { get(), set(json) }
export const localStore = (key = KEY) => ({
  get() { try { return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null'); } catch { return null; } },
  set(v) { try { globalThis.localStorage?.setItem(key, JSON.stringify(v)); } catch { /* full, or none: kept in memory only */ } },
});
export const memoryStore = (v = null) => ({ get: () => v && JSON.parse(JSON.stringify(v)), set(x) { v = JSON.parse(JSON.stringify(x)); } });

export function createLocalRoadbook({ store = localStore(), clock = () => Date.now(), readJson = null, all = null, carOf = () => null, payCash = null } = {}) {
  let data = null;
  const bundle = async () => all ??= await loadRoadbook(readJson ?? (async f => (await fetch(new URL(`../${f}`, import.meta.url), { cache: 'no-cache' })).json()));
  // (everything kept: the seasons' progress, ledgers and clocks; what's owned; the history; the events heard)
  const load = () => data ??= { seasons: {}, items: [], history: { distanceM: 0, byCar: {}, places: {}, expeditions: [], wins: 0, track: null, races: 0, medals: {}, cars: { bought: 0, sold: 0, won: 0, partsFitted: 0 } }, seen: [], ...(store.get() ?? {}) };
  const save = () => store.set(data);
  const iso = ms => ms ? new Date(ms).toISOString() : null;
  const rev = () => `${clock()}:${Math.random().toString(36).slice(2, 8)}`;

  // the season played now, its clock moved on (started, ended — its leftover tokens turned into cash, once)
  async function seasonNow() {
    const A = await bundle(), v = seasonView(A, A.current), D = load();
    if (!v) return null;
    const S = v.season, rec = D.seasons[S.id] ??= { startedAt: null, endedAt: null, P: null, ledger: [] };
    if (!rec.startedAt) {
      const date = S.start !== 'beta_open' ? Date.parse(S.start) : NaN;
      if (!Number.isFinite(date) || date <= clock()) { rec.startedAt = Number.isFinite(date) ? date : clock(); save(); }
    }
    const endsAt = rec.startedAt ? rec.startedAt + (S.lengthDays ?? 56) * DAY : null;
    if (endsAt && clock() >= endsAt && !rec.endedAt) {
      rec.endedAt = endsAt;
      const left = balance(rec), rate = S.conversion?.cashPerToken ?? 0;
      if (left > 0) { ledger(rec, { amount: -left, kind: 'season_end', reason: `The season ended: tokens turned into $${(left * rate).toLocaleString()}`, key: 'season-end' }); if (rate) await payCash?.(left * rate, `${S.name}: ${left} Season Tokens turned into cash`); }
      save();
    }
    rec.P = rec.P ? { ...newProgress(S), ...rec.P } : newProgress(S);
    const status = !rec.startedAt ? 'testing' : rec.endedAt ? 'ended' : 'live';
    return { id: S.id, status, startedAt: rec.startedAt, endsAt, rec, view: v, all: A };
  }
  const balance = rec => rec.ledger.reduce((a, r) => a + r.amount, 0);
  // a ledger row, once by its key (false: that key's been used)
  function ledger(rec, e) {
    if (!e.amount || rec.ledger.some(r => r.key === e.key)) return false;
    const after = balance(rec) + e.amount;
    if (after < 0) throw new Error(`You have ${balance(rec)} Season Tokens: not enough.`);
    rec.ledger.push({ amount: e.amount, balance: after, kind: e.kind, reason: e.reason, key: e.key, at: clock() });
    return true;
  }
  // what's owed, recorded: each award's tokens once by its key; the history's places and Expeditions
  function settle(rec, awards, events, H, seasonId) {
    const paid = [];
    for (const a of awards) { if (!(a.tokens > 0) || ledger(rec, { amount: a.tokens, kind: a.kind, reason: a.reason, key: a.key })) paid.push(a); }
    for (const e of events) {
      if (e.type === 'place_discovered') H.places[e.data.place] ??= iso(clock());
      if (e.type === 'expedition_completed' && !H.expeditions.some(x => x.id === e.data.expedition && x.season === seasonId)) H.expeditions.push({ id: e.data.expedition, season: seasonId, at: iso(clock()) });
    }
    return paid;
  }
  const publicAward = a => ({ key: a.key, kind: a.kind, points: a.points, tokens: a.tokens, reason: a.reason });

  // An event, once by its key: the history's counts (always), the season's challenges (when one's live)
  async function hear(key, ev) {
    const D = load();
    if (D.seen.includes(key)) return null;
    D.seen.push(key); if (D.seen.length > 4000) D.seen.splice(0, D.seen.length - 4000);
    const H = D.history, d = ev.data ?? {};
    if (ev.type === 'race_finished') { H.races++; if (d.win && !d.mp) H.wins++; if (d.medal) H.medals[d.medal] = (H.medals[d.medal] ?? 0) + 1; }
    if (ev.type === 'car_purchased') H.cars.bought++;
    if (ev.type === 'car_sold') H.cars.sold++;
    if (ev.type === 'part_installed') H.cars.partsFitted++;
    const S = await seasonNow();
    let paid = [];
    if (S && S.status === 'live') {
      const r = applyEvent(S.view.bundle, S.view.season, S.rec.P, ev);
      paid = settle(S.rec, r.awards, r.events, H, S.id);
    }
    save();
    return paid.map(publicAward);
  }

  async function ping({ samples, carInstanceId = null }) {
    const S = await seasonNow(), D = load(), H = D.history, now = clock();
    const carId = carInstanceId ? carOf(carInstanceId) : null;
    const live = S && S.status === 'live';
    const season = live ? S.view.season : (S?.view.season ?? { id: '-', challenges: [], chapters: [], expeditions: [] });
    const B = live ? S.view.bundle : { places: (await bundle()).places ?? [], expeditions: {} };
    const P = live ? S.rec.P : newProgress(season);
    P.track = H.track ?? P.track;
    const r = applyPing(B, season, P, H, { samples, carId }, now);
    H.track = P.track;
    if (r.metres > 0) { H.distanceM += r.metres; if (carId) H.byCar[carId] = (H.byCar[carId] ?? 0) + r.metres; }
    if (live) for (const [id, st] of Object.entries(P.expeditions)) {
      const stage = currentStage(B.expeditions[id], st);
      if (stage?.type === 'clue' && !st.revealed && r.points.some(p => p.trusted && metresBetween(p, stage.location) <= (stage.revealWithin ?? 150))) st.revealed = stage.id;
    }
    const paid = live ? settle(S.rec, r.awards, r.events, H, S.id) : (settle({ ledger: [] }, [], r.events, H, '-'), []);
    save();
    return { ok: true, metres: Math.round(r.metres), awards: paid.map(publicAward), events: r.events.filter(e => e.type !== 'distance_driven'), expeditions: live ? expeditionsView(S.view, P) : [] };
  }

  async function beginExpedition(id) {
    const S = await seasonNow();
    if (!S || S.status !== 'live') throw new Error('There\'s no season on to start an Expedition in.');
    const r = startExpedition(S.view.bundle, S.view.season, S.rec.P, id, clock());
    if (!r.ok) throw new Error(r.error ?? 'There\'s no such Expedition.');
    save();
    return { ok: true, expeditions: expeditionsView(S.view, S.rec.P) };
  }

  async function buy(itemId) {
    const S = await seasonNow(), D = load();
    if (!S || S.status === 'testing') throw new Error('There\'s no season on.');
    if (S.status === 'ended') throw new Error('The season has ended: its shop is closed.');
    const item = (S.view.shop?.items ?? []).find(x => x.id === itemId);
    if (!item) throw new Error('That isn\'t in this season\'s shop.');
    if (D.items.some(x => x.id === itemId)) throw new Error(`You have the ${item.name} already.`);
    const have = balance(S.rec);
    if (have < item.price) throw new Error(`The ${item.name} is ${item.price} Season Tokens: you have ${have}.`);
    ledger(S.rec, { amount: -item.price, kind: 'purchase', reason: `Bought: ${item.name}`, key: `buy:${itemId}` });
    D.items.push({ id: itemId, season: S.id, price: item.price, at: iso(clock()) });
    save();
    return { ok: true, item: itemId, tokens: balance(S.rec) };
  }

  function owned() {
    const items = load().items;
    const u = unlocksOf(all ?? { seasons: {} }, items.map(i => i.id));
    return { items, unlocks: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, [...v]])) };
  }

  // ---------- what the game shows (as the server's view: server/src/roadbook/service.ts) ----------
  function expeditionsView(v, P) {
    return (v.season.expeditions ?? []).map(id => {
      const exp = v.bundle.expeditions[id], st = P.expeditions[id] ?? null, stage = st ? currentStage(exp, st) : null;
      const hintDue = stage?.type === 'clue' && st && clock() - st.stageStartedAt >= (stage.hintAfterMin ?? 10) * 60_000;
      return {
        id, name: exp.name, blurb: exp.blurb, region: exp.region, timeOfDay: exp.timeOfDay ?? null, started: !!st, done: !!st?.done, doneAt: iso(st?.doneAt), times: st?.times ?? {},
        stages: exp.stages.map((s, i) => ({ id: s.id, name: s.name, type: s.type, finale: !!s.finale, points: s.points ?? 0, tokens: s.tokens ?? 0, done: !!st && (st.done || i < st.stage), current: !!stage && stage.id === s.id })),
        stage: stage ? {
          id: stage.id, type: stage.type, name: stage.name, text: stage.text, clue: stage.clue ?? null, timeOfDay: stage.timeOfDay ?? exp.timeOfDay ?? null, hint: hintDue ? stage.hint ?? null : null,
          hintIn: stage.type === 'clue' && !hintDue && st ? Math.max(0, Math.round(((stage.hintAfterMin ?? 10) * 60_000 - (clock() - st.stageStartedAt)) / 1000)) : null,
          timeLimitSec: stage.timeLimitSec ?? null, run: st.run ? { startedAt: iso(st.run.startedAt), next: st.run.next, of: stage.checkpoints.length } : null,
          collected: st.collected ?? [], items: stage.type === 'collect' ? stage.items.length : null,
          targets: stage.type === 'clue' && st.revealed !== stage.id ? [] : stageTargets(stage, st),
        } : null,
      };
    });
  }
  async function view() {
    const S = await seasonNow(), mine = owned(), D = load();
    if (!S) return { season: null, owned: mine, history: history() };
    const season = S.view.season, P = S.rec.P, now = clock(), discovered = Object.keys(P.discovered ?? {});
    return {
      local: true,
      season: {
        id: season.id, name: season.name, tagline: season.tagline, colour: season.colour, status: S.status,
        startedAt: iso(S.startedAt), endsAt: iso(S.endsAt), lengthDays: season.lengthDays,
        warning: S.status === 'live' && !!S.endsAt && S.endsAt - now <= (season.warningDays ?? 7) * DAY,
        conversion: { cashPerToken: season.conversion?.cashPerToken ?? 0 },
      },
      points: P.points, tokens: balance(S.rec),
      chapters: season.chapters.map(c => ({ id: c.id, name: c.name, blurb: c.blurb, unlockAt: c.unlockAt, open: chapterOpen(season, P, c.id), milestoneTokens: c.milestoneTokens ?? 0, milestone: !!P.milestones?.[c.id] })),
      challenges: season.challenges.map(ch => ({ id: ch.id, chapter: ch.chapter, style: ch.style ?? null, name: ch.name, description: ch.description, points: ch.points, tokens: ch.tokens, done: !!P.challenges?.[ch.id]?.done, ...challengeProgress(ch, P.challenges?.[ch.id]) })),
      expeditions: expeditionsView(S.view, P),
      shop: (S.view.shop?.items ?? []).map(it => ({ id: it.id, name: it.name, description: it.description, price: it.price, icon: it.icon ?? null, owned: D.items.some(x => x.id === it.id) })),
      places: S.view.bundle.places.filter(p => !p.hidden || discovered.includes(p.id)).map(p => ({ id: p.id, name: p.name, lat: p.lat, lon: p.lon, radius: p.radius ?? 60, hidden: !!p.hidden, found: discovered.includes(p.id) })),
      hiddenLeft: S.view.bundle.places.filter(p => p.hidden && !discovered.includes(p.id)).length,
      tokenHistory: [...S.rec.ledger].reverse().slice(0, 60).map(r => ({ amount: r.amount, balance: r.balance, kind: r.kind, reason: r.reason, at: iso(r.at) })),
      owned: mine, history: history(),
    };
  }
  function history() {
    const H = load().history, byCar = Object.entries(H.byCar ?? {}).sort((a, b) => b[1] - a[1]), placesAll = all?.places ?? [];
    return {
      distanceKm: Math.round((H.distanceM ?? 0) / 100) / 10,
      racesEntered: H.races ?? 0, wins: H.wins ?? 0,
      medals: { gold: H.medals?.gold ?? 0, silver: H.medals?.silver ?? 0, bronze: H.medals?.bronze ?? 0 },
      personalRecords: [],
      cars: { bought: H.cars?.bought ?? 0, won: H.cars?.won ?? 0, sold: H.cars?.sold ?? 0, partsFitted: H.cars?.partsFitted ?? 0 },
      mostUsedCar: byCar[0] ? { carId: byCar[0][0], km: Math.round(byCar[0][1] / 100) / 10 } : null,
      places: Object.entries(H.places ?? {}).map(([id, at]) => ({ id, name: placesAll.find(p => p.id === id)?.name ?? id, at })),
      placesTotal: placesAll.length,
      expeditions: H.expeditions ?? [],
      winsNote: 'Kept on this device: races, cars and parts count from the first time you opened the ROADBOOK.',
    };
  }

  // The save's service: what the player does, as the server's economy reports it (finishing a race, buying, selling,
  // fitting) — each action's answer read once it's done, nothing changed in what it does
  function listenTo(player) {
    if (!player || player.__roadbookLocal) return;
    player.__roadbookLocal = true;
    const wrap = (name, toEvent) => {
      const fn = player[name]?.bind(player);
      if (!fn) return;
      player[name] = async (...args) => {
        const before = player.profile, out = await fn(...args);
        try { const e = out?.ok ? toEvent(out, args, before) : null; if (e) void hear(e[0], e[1]).then(paid => { if (paid?.length) onAward(paid); }).catch(err => console.warn(`The ROADBOOK missed ${name}: ${err.message}`)); }
        catch (err) { console.warn(`The ROADBOOK missed ${name}: ${err.message}`); }
        return out;
      };
    };
    wrap('finishQuest', (out, [result, opts]) => out.valid && result?.status === 'finished'
      ? [`quest:${result.attemptId ?? rev()}`, { type: 'race_finished', data: { questType: opts?.quest?.type ?? null, medal: out.medal ?? null, place: Number.isInteger(result.place) ? result.place : null, win: Number.isInteger(result.place) ? result.place === 1 : null, mp: false } }] : null);
    wrap('buyCar', (out, [carId]) => [`car:${rev()}`, { type: 'car_purchased', data: { carId, used: false } }]);
    wrap('buyUsedCar', out => [`car:${rev()}`, { type: 'car_purchased', data: { carId: out.carInstanceId ? out.updatedState?.cars?.[out.carInstanceId]?.carId ?? null : null, used: true } }]);
    wrap('sellCar', (out, [carInstanceId], before) => [`sold:${rev()}`, { type: 'car_sold', data: { carId: before?.cars?.[carInstanceId]?.carId ?? null } }]);
    wrap('installPart', (out, [, instanceId], before) => [`fit:${rev()}`, { type: 'part_installed', data: { partId: before?.parts?.[instanceId]?.partId ?? null } }]);
    wrap('buyAndInstall', (out, [, partId]) => [`fit:${rev()}`, { type: 'part_installed', data: { partId } }]);
    wrap('awardCar', () => { load().history.cars.won++; save(); return null; });
  }
  let onAward = () => {};

  const api = {
    local: true, view, ping, beginExpedition, buy, owned, hear, listenTo, history,
    set onAward(fn) { onAward = typeof fn === 'function' ? fn : () => {}; },
    dev: {
      event: (type, data = {}) => hear(`dev:${rev()}`, { type, data }).then(async paid => ({ paid, roadbook: await view() })),
      async tokens(amount) { const S = await seasonNow(); if (!S) throw new Error('No season.'); ledger(S.rec, { amount, kind: 'grant', reason: 'Granted (development)', key: `dev:${rev()}` }); save(); return { ok: true, tokens: balance(S.rec) }; },
      async endSeason() { const S = await seasonNow(); if (S?.rec) { S.rec.startedAt = clock() - (S.view.season.lengthDays ?? 56) * DAY - 1; save(); } await seasonNow(); return { ok: true }; },
      async nextTarget() { const S = await seasonNow(); const x = S ? expeditionsView(S.view, S.rec.P).find(e => e.started && !e.done) : null; return x?.stage?.targets?.[0] ?? null; },
      async arrive(lat, lon) { const t = clock(); return ping({ samples: [[lat + 0.0012, lon, t - 4000], [lat + 0.0006, lon, t - 2000], [lat, lon, t]] }); },
    },
  };
  return api;
}
