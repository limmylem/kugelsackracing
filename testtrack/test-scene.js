// Test worlds (proving ground, physics lab, test centre, …): draws a simulation from physics/sim.js
// with three.js. Physics runs at a fixed rate; this only reads its states, blends between the last two
// for smooth motion, and draws the world, the car, optional debug lines, the HUD (with tachometer) and
// the car's sounds. Each world is built the first time you visit it and kept, so switching back and
// forth is instant.
//
// Tools for tuning: the tuning panel (P: every value in the car spec, presets, the automated tests),
// telemetry graphs (L), cameras (C: chase, bonnet, cockpit, side, high). Automated tests run in the
// test centre: while one runs, its simulation is the one drawn.
//
// The engine's health: a downshift that over-revs it flashes a warning; bent valves and a blown engine
// (a bang, smoke from the engine bay, the car coasting) are written to the player's engine, which the
// garage repairs. B resets the car for development (every part back to 100%, dents out, on the road).
//
// Crashes (physics/impacts.js → garage/damage.js): each hit dents the car, costs its parts condition and
// breaks glass and lights (by the damage setting: full, visual only, off), with a crash sound by how hard
// and into what, a scrape sound while sliding along something, and a jolt of the camera. U shows the
// damage view (every part coloured by its condition, and where each hit landed); the crash test
// (tuning panel's tests, or garage.crash(60, 'wall')) drives the car into the test centre's wall,
// barrier or guardrail at a chosen speed.
//
// Mechanical damage (garage/mechanical.js, physics/mechanical.js): hits, kerb strikes and heavy landings
// bend the steering and suspension, rims, puncture tyres, hole the radiator and boost pipes, damage the
// gearbox, diff and exhaust, and a huge one tears a wheel off (it rolls away). The dashboard shows the
// engine's temperature, the check engine light and lamps for tyres, overheating, limp mode and damaged
// systems; I opens the damage report; garage.damage(…) sets any of it. What changes while driving (tyre
// pressures, coolant, clutch wear) is written back to the parts every few seconds.
//
// Effects (effects/, data/effects.json): sparks where metal scrapes something hard (a wall, the road
// under a bottomed-out car, a dragging loose part, a flat tyre's rim, a torn-off part sliding), tyre smoke
// and skid marks, dirt spray, dust and grass off loose ground (each surface's effects), steam from a
// leaking radiator or a hot engine (with its hiss), smoke from a damaged engine, a blown engine's burst
// and flash of flame, glass shards, debris chips and dust clouds in crashes, and drips from a leaking car
// — for every car, yours and the AI's. Lit by the time of day (settings: night has headlights, and
// sparks glow), at the quality in the settings (low / medium / high); . opens the effects panel (each
// effect on demand, and what they cost); garage.pileup(8, 60) throws AI cars into each other.
//
// Sessions (physics/race.js, data/sessions.json; the settings, O): a test drive or a race. Cars hit each
// other fully, for reduced damage, or not at all (ghosting); their hits damage both cars (an AI car keeps
// its own damage, garage/carDamage.js). R (back on the road) keeps the damage — in a race even a part
// torn off stays off (only a wheel goes back on, bent and flat); B (the development reset, everything
// repaired) only in a test drive; Backspace twice tows the car to the garage, ending the session, the
// garage open on the damage report. After a big crash a short slow-motion replay from a cinematic angle
// (any key skips it; on in the settings, never in a race), from the last seconds of every car's state
// (physics/replay.js). Denting the meshes is spread over frames (garage/dents.js DentBudget: at most
// settings.budget.dentsMs a frame). The first time something happens — the first damage, a part hanging
// off, a car that can't carry on — a short hint says what to do (garage/hints.js).

import '../physics/detmath-install.js';          // (first: the physics' maths the same bits everywhere — docs/DETERMINISM.md)
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createContentLayer } from '../play/contentLayer.js';
import { garageFrame, groundOf } from '../play/garageBuilding.js';
import { createRouteRun } from '../play/testDrive.js';
import { createQuestPlay } from '../play/questUi.js';
import { createQuestFinder, loadVenues } from '../play/questFinder.js';
import { regionOf } from '../quest/finder.js';
import { createRace } from '../race/race.js';
import { createPursuit } from '../play/pursuitPlay.js';
import { t } from '../ui/i18n.js';
import { buildNpcCar } from '../ai/npcCars.js';
import { worldContent } from '../content/client.js';
import { garageFor } from '../garage/player/profile.js';
import { carWork } from '../garage/repair.js';
import { createNetwork } from '../route/network.js';
import { gunzipJson } from '../editor/roads.js';
import { createSimulation } from '../physics/sim.js';
import { createReplayWheels } from '../race/replayWheels.js';
import { axisAngle, camberOf, modelRig, nodeBoxes, quatMul, socketsFromGlb, wheelTransform } from '../physics/sockets.js';
import { roadCenterline, roadLine, terrainOf, trackShapes } from '../physics/track.js';
// the game's sound (Phase 8 Step 1; docs/AUDIO.md): one system for everything, your car and every other one through it
import { startAudio as startSound, audioSettings, audioSystem } from '../audio/system.js';
import { createProfiler } from '../perf/profiler.js';
import { createGraphics, createLiveReflections } from '../perf/graphics.js';
import { createPerfOverlay } from '../perf/overlay.js';
import { createMemoryBudget, createSceneMeter } from '../perf/memory.js';
import { graphicsOf, withPreset } from '../perf/quality.js';
import { createGameAudio } from '../audio/game.js';
import { occluded as occludedRay } from '../audio/environment.js';
import { createRemoteDamage, remoteSteam } from '../audio/remoteDamage.js';
import { remoteEngineInput, tyreSound, engineInput, turboInput, surfaceMix, TurboSpool } from '../audio/mix.js';
import { SURFACES } from '../audio/dsp.js';
import { createAudioOverlay } from '../audio/overlay.js';
import { computeStats } from '../garage/stats.js';
import { roofOpen } from './soundMix.js';
import { joinMultiplayer, multiplayerOptions, localState, lookOf, devMode, ticketGetter, damageSoundOf } from '../play/multiplayer.js';
// multiplayer races (Phase 7 Step 2): the session, the race as the game plays it, the screens
import { createMpSession } from '../mp/client.js';
import { regionsFor } from '../mp/match.js';
import { createMpRace } from '../play/mpRace.js';
import { createMpScreens } from '../play/mpScreens.js';
import { startRoam } from '../play/roam.js';
import { createColyseusTransport } from '../net/transport.js';
import { createRouteDressing } from '../play/routeDressing.js';
import { paletteOf, guideStyle } from '../play/palette.js';
import { viewCourse } from '../route/model.js';
import { eventCourse } from '../track/events/prepare.js';
import { account as accountNow } from '../account/session.js';
import { createDyno, createTacho } from './gauges.js';
import { InputManager } from './input.js';
import { reverseLine, roadFollower, straightLine, groundHeight } from '../physics/ai.js';
import { createSettingsPanel, loadSettings, saveSettings } from './settings.js';
import { prepareLanguage, createLaunch } from './launch.js';
import { CAMERAS, createCameraRig } from './camera.js';
import { Telemetry } from '../physics/telemetry.js';
import { createTelemetryPanel } from './telemetryPanel.js';
import { createTuningPanel } from './tuning.js';
import { causeOf, engineFlash } from './engineNews.js';
import { bodyDef, wheelDef } from '../garage/detach.js';
import { CORNERS } from '../garage/mechanical.js';
import { testCar } from '../physics/testCars.js';
import { createDamageReport, createDash } from './dashboard.js';
import { createPlayerHud } from './playerHud.js';
import { units } from '../ui/units.js';
import { placeForCrash } from '../physics/crashTest.js';
import { TESTS, createRun, evaluate } from '../physics/testSuite.js';
import { garageSession } from '../garage/session.js';
import { ModelCache, createCarVisual, setEnvironment, setTextureRenderer, proxyMaterials, crackedMaterial } from '../garage/visual.js';
import { neutralToneMapping, skyDome, setSky, skyLook, createSkyReflections, createContactShadows } from '../effects/look.js';
import { EffectsDirector } from '../effects/director.js';
import { carEffectsInfo } from '../effects/carInfo.js';
import { createThreeEffects } from '../effects/threeRenderer.js';
import { lightAt } from '../effects/lighting.js';
import { createEffectsPanel } from './effectsPanel.js';
import { createSession, MODES } from '../physics/race.js';
import { ReplayPlayer, ReplayRecorder } from '../physics/replay.js';
import { tvCameras, nearestCamera, zoom as tvZoom } from '../track/cameras.js';
import { createRaceRecording, createRacePlayer } from '../race/raceReplay.js';
import { CarDamage } from '../garage/carDamage.js';
import { DentBudget, setDentDetail } from '../garage/dents.js';
import { Hints, crashEvents as hintEvents } from '../garage/hints.js';
import { drivability, ownedBySocket } from '../garage/repair.js';
import { createHintCard } from './hintCard.js';
import * as RW2 from './realWorld.js';
import * as MapV3 from '../map/build/render/game.js';
// generated tracks (Phase 5): a world of their own — world file 'track:<code>' (track/scene.js)
import * as TrackScene from '../track/scene.js';
import { loadTrack } from '../track/client.js';
import { trackWorld } from '../track/build.js';
import { trackMarkings } from '../track/render.js';
import { dressMeshes, themeEnvironment, eventConditions } from '../track/renderDress.js';
import { createRain, wetRoad } from '../track/weather.js';
import { createWorldWeather, weatherIdle } from '../play/weather.js';
import { startLights } from '../track/lights.js';
// gameplay on generated tracks (Phase 5 Step 3): race venues, track events, the library, the trip there and back
import { createTrackUi } from '../play/trackUi.js';
import { createTrackTrip } from '../play/trackTrip.js';
import { referenceTimes, createIdbRefCache } from '../track/events/reference.js';
import { lapGhost, ghostFrames } from '../track/events/ghost.js';
import { assetUrl } from '../site/urls.js';
import { directions } from '../play/turnHud.js';
import { createLiveGauges } from '../play/liveGauges.js';
// the real world: Map v3 (map/, MAP_README.md) — or v2's baked world (testtrack/realWorld.js), behind ?map=v2
const rwOf = w => (w?.trackData ? TrackScene : w?.track?.mapV3 ? MapV3 : RW2);
// (every region's own maps too: each region of the real world has its minimap and full map, all but the one on screen
// hidden — not only the first one found by its id, which left another region's minimap over this one, standing still)
const hideRealWorlds = () => { RW2.hideRealWorld(); MapV3.hideRealWorld(); TrackScene.hideRealWorld(); for (const w of worlds.values()) { if (w.track?.mapV3) MapV3.hideRealWorld(w); w.content?.show(false); w.homes?.show(false); } };
// the region of the real world last driven in (scenes/map_v3.json, or ?region=<id>): the page's Real world, and
// leaving the garage, go back there — not to San Francisco; kept in this browser, so the game opens there next time too
const LAST_REAL = 'kr.lastRealWorld.v1';
// ({ file, at }: and when — free roam's saved place, from another computer, wins only if it's newer)
// (or, from the first version of this, the file alone)
let [lastRealFile, lastRealAt] = (() => { try { const raw = localStorage.getItem(LAST_REAL) ?? 'null', v = raw.startsWith('scenes/') ? { file: raw, at: 0 } : JSON.parse(raw); return /^scenes\/map_v3\.json(\?region=[\w-]+)?$/.test(v?.file ?? '') ? [v.file, Number(v.at) || 0] : [null, 0]; } catch { return [null, 0]; } })();
export const realWorldFile = () => lastRealFile;

const TEST_CENTRE = 'scenes/test_centre.json', RESULTS = 'driveWorld.testResults.v1';
// the baked regions of the real world (data/map/baked.json): fast travel reaches any of their quests. Its `inGame`, when
// it has one, keeps the game to those (the others stay baked, for ?regions=all in the address: the tests that race
// elsewhere); the first of them is where the real world opens (scenes/map_v3.json, with no ?region=)
let baked = null, homeRegion = 'sf', inGame = null;
// (?map=v3 / v4 / v5 in the address — or localStorage map.version — a region's other bake, kept beside it for comparing)
const mapWanted = () => { try { const v = new URLSearchParams(location.search).get('map') ?? localStorage.getItem('map.version'); return /^v[345](-[a-z0-9]+)?$/.test(v ?? '') ? v : null; } catch { return null; } };
const allRegions = () => { try { return new URLSearchParams(location.search).get('regions') === 'all'; } catch { return false; } };
const bakedRegions = () => baked ??= fetch('data/map/baked.json', { cache: 'no-cache' }).then(r => r.json()).then(j => {
  const L = j.inGame && !allRegions() ? j.regions.filter(r => j.inGame.includes(r.id)) : j.regions;
  homeRegion = L[0]?.id ?? 'sf'; inGame = new Set(L.map(r => r.id));
  return L;
}).catch(() => []);
const regionFile = id => id === homeRegion ? 'scenes/map_v3.json' : `scenes/map_v3.json?region=${id}`;
// (one name for each region's world, so it's built once: its home region's is the bare file, and a region not in the
// game opens the home region)
async function worldFileOf(file) {
  if (!file.startsWith('scenes/map_v3.json')) return file;
  const L = await bakedRegions(), id = new URLSearchParams(file.split('?')[1] ?? '').get('region');
  return !id || !L.some(r => r.id === id) || id === L[0].id ? 'scenes/map_v3.json' : `scenes/map_v3.json?region=${id}`;
}
const regionIdOf = w => w?.track?.mapV3 ? (w.track.mapV3.manifest.match(/assets\/map\/([^/]+)\//)?.[1] ?? null) : null;

// Display / sound only (not physics):
const FORCE_LINE_M_PER_N = 1 / 4000;           // force arrows: metres of line per newton
const AERO_LINE_M_PER_N = 1 / 600;             // aero arrows (much smaller forces)
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let shared = null, active = null;
const worlds = new Map();
// Debug handle for the browser console: (await import('./testtrack/test-scene.js')).debug.active
// (debug.frame(ms) draws one frame by hand, e.g. in a background tab where the browser pauses animation)
export const debug = { get active() { return active; }, get shared() { return shared; }, frame: now => active && frame(active, now), runTests: (ids, o) => runTests(ids, o),
  // (the graphics settings as shared.prefs.graphics has them now, applied — the tests' and the console's)
  applyGraphics: () => applyGraphics(),
  // (the benchmarks on this computer, as the settings' button runs them)
  runOwnBenchmarks: say => runOwnBenchmarks(say) };
// The page can let the tests switch worlds its own way (so its world buttons follow): switchTo(file)
// toGarage(): tow the car to the garage (the page goes there, open on the damage report)
// openGarage(): the garage, as it opens (a garage building driven through)
export const hooks = { switchTo: null, toGarage: null, openGarage: null };

// The world editor (editor/editor.js) over the world on screen: play pauses safely — nothing is simulated
// (the car holds where it is, mid-air or not), the game's controls and sound are off, an automated test
// running stops, the HUD and panels are hidden — and each frame the editor moves its own camera and the
// world is drawn from it. Off again: play carries on from exactly where it was.
export const editorHooks = { active: false, frame: null, camera: null, hidden: false };
export function editorPause(on) {
  editorHooks.active = on;
  if (!shared) return;
  active?.content?.show(!on);          // (the editor draws its own markers, drafts too)
  active?.homes?.show(!on);
  if (on && shared.tests) { shared.tests.queue.length = 0; shared.tests.stopped = true; }
  shared.input.enabled = !on && !!active;
  shared.hud.style.display = on || !active ? 'none' : 'block';
  for (const p of [shared.panel, shared.tuning, shared.graphs]) if (on) p.hide?.();
  shared.dyno?.hide?.(); shared.report?.hide?.();
  shared.audio?.mute(on || shared.muted);
  if (!on) shared.last = performance.now();
}
export const activeWorld = () => active;

// A route's test drive from the editor (play/testDrive.js): the player's car on a trial (the session keeps
// nothing of it: no damage, no wear; no money either way), on the route's grid, its tracker and HUD on.
// F2 ends it (or the finish, a moment after); onDone(result) is the editor's — back to where it was.
let routeRun = null;
export async function testDriveRoute({ compiled, item, laps = 1, carId = null, autopilot = false, onDone }) {
  const w = active;
  if (!w?.stream || !shared) { onDone?.(null); return { ok: false, error: 'Test drives are in the baked world.' }; }
  routeRun?.end();
  // (your car as it is, or a dealer's car, stock: either way a trial — the session keeps nothing)
  const other = carId && carId !== shared.session.garage.car.id;
  const trial = other ? shared.session.testDrive(carId) : shared.session.testDriveOwn();
  if (trial.ok && other) for (let k = 0; k < 200 && shared.carId !== carId; k++) await new Promise(r => setTimeout(r, 50));
  if (!trial.ok) { onDone?.(null); return { ok: false, error: trial.errors[0] }; }
  const onKey = e => {
    if (!routeRun) return;
    if (e.code === 'F2') { e.preventDefault(); e.stopImmediatePropagation(); routeRun.end(); }
    else if (e.code === 'KeyT') e.stopImmediatePropagation();          // (not the next world, mid-drive)
  };
  addEventListener('keydown', onKey, true);
  routeRun = createRouteRun({ THREE, w, rw: rwOf(w), compiled, course: item.course, laps, autopilot,
    // (a reset: what came loose goes back on, as the session's rules say — the damage stays)
    resetCar: () => { shared.session.attach.reattachAll('reset', { kind: shared.play.kind }); w.sim.vehicle.parts.clear(); },
    onEnd: result => {
      removeEventListener('keydown', onKey, true);
      routeRun = null;
      shared.session.endTestDrive();
      onDone?.(result);
    } });
  return { ok: true };
}
export const routeRunNow = () => routeRun;
export const questPlayNow = () => active?.quests ?? null;

// What the quests need of the game (play/questUi.js, play/questController.js): the player and their cars,
// the route items, the road graph (Set route), and the car — put on a grid slot, held for the countdown,
// let go at GO, reset to a checkpoint, and read every physics tick
function questGame(w) {
  const s = shared, S = w.stream, db = s.session.db, player = s.session.player;
  fetch('data/npc.json', { cache: 'no-cache' }).then(r => r.json()).then(j => { G.npcCfg = j; }).catch(e => console.warn(`No NPC racers: ${e.message}`));
  fetch('data/pursuit.json', { cache: 'no-cache' }).then(r => r.json()).then(j => { G.pursuitCfg = j; }).catch(e => console.warn(`No police pursuits: ${e.message}`));
  let content = null, network = null;
  const car = () => w.sim.vehicle;
  const summary = id => {
    const p = player.profile, c = p.cars[id];
    if (!c) return null;
    const totals = id === p.currentCar ? s.session.stats?.totals : garageFor(p, db, id).stats().totals;
    return { instanceId: id, carId: c.carId, name: db.cars[c.carId]?.name ?? c.carId, className: totals?.rating?.class ?? null, rating: totals?.rating?.index ?? null, kw: totals?.peakPower?.kw ?? 0, kg: totals?.mass ?? 0,
      topSpeed: (totals?.rating?.estimates?.topSpeed ?? 250) / 3.6, value: c.price ?? 0, fingerprint: id === p.currentCar ? s.session.garage.build.fingerprint : null,
      drivable: drivability(db.cars[c.carId], ownedBySocket(db, p, id), db.damage) };
  };
  // the car's condition overall: its body's and every part's on it, averaged (what a delivery's cargo feels)
  const condition = () => {
    const p = player.profile, id = p.currentCar, parts = Object.values(p.parts).filter(x => x.installedOn?.car === id);
    const all = [p.cars[id]?.damage?.condition ?? 100, ...parts.map(x => x.condition ?? 100)];
    return all.reduce((a, b) => a + b, 0) / all.length;
  };
  // (whether the car can carry on, and its condition: worked out again only when the save changes — a crash)
  let drivableNow = true, conditionNow = 100;
  const recheck = () => { const p = player.profile, id = p.currentCar; if (!p.cars[id]) return; drivableNow = drivability(db.cars[p.cars[id].carId], ownedBySocket(db, p, id), db.damage).ok; conditionNow = condition(); };
  recheck();
  const offRecheck = player.on(recheck);
  const G = {
    // (the world gone: its listener off — a generated track's world is dropped for the next one)
    dispose: () => offRecheck(),
    player, db, config: player.quests.config, get prefs() { return s.prefs; }, economy: db.economy, currency: db.economy.currency, projection: S.projection,
    carInstanceId: () => player.profile.currentCar,
    carSummary: summary,
    ownedCars: () => Object.keys(player.profile.cars).map(summary),
    // the published series a quest is in, each with its quests (a series lists its quests; it's near them)
    // fast travel (Phase 4 Step 5): to a quest's start, in this region or another baked one — the loading
    // screen holds until its ground is in and its route loaded, then the car is on its grid and its card opens.
    // (Not offered to players: quests are driven to — the finder's Route. The tests' and tools' way there.)
    regionId: () => regionIdOf(w),
    fastTravel: async item => {
      // (a track event: to its venue, whose card lists it)
      if (item.track && item.venue) { content ??= await worldContent(); item = (await content.service.get(item.venue, { view: 'published' })).item ?? item; }
      const r = regionOf(item.location, await bakedRegions());
      if (!r) { G.say?.('That quest isn\'t in a baked region', 'warn'); return false; }
      let to = w;
      // (another region of the real world: the same world button on the page, so straight in)
      if (r.id !== regionIdOf(w)) { await enter(regionFile(r.id)); to = active; }
      if (!to?.stream) return false;
      await to.quests?.preload(item);
      MapV3.travelTo(to, { lat: item.location.lat, lon: item.location.lon, heading: item.location.heading ?? 0 });
      const t0 = performance.now();
      await new Promise(res => { const tick = () => (!to.spawning || performance.now() - t0 > 30000) ? res() : setTimeout(tick, 100); tick(); });
      to.content?.openCard(item);
      return true;
    },
    travelToRegion: async id => { await enter(regionFile(id)); },
    // (the quest finder's Route: the way to a quest or venue on the maps — driven to, then played there)
    routeTo: item => w.quests?.setGuide(item),
    seriesOf: async quest => {
      content ??= await worldContent();
      const near = (await content.service.query({ lat: quest.location.lat, lon: quest.location.lon, km: 25, view: 'published', kinds: ['series'], limit: 50 })).items ?? [];
      const mine = near.map(x => x.item).filter(S => S.quests?.includes(quest.id));
      return Promise.all(mine.map(async S => ({ item: S, quests: (await Promise.all(S.quests.map(id => content.service.get(id, { view: 'published' })))).map(r => r.item).filter(Boolean) })));
    },
    routeItem: async id => { content ??= await worldContent(); return (await content.service.get(id, { view: 'published' })).item ?? (await content.service.get(id)).item; },
    network: () => network ??= (async () => {
      const url = new URL(w.track.mapV3.manifest, document.baseURI), manifest = await (await fetch(url)).json();
      const G = await gunzipJson(await fetch(new URL(manifest.files.graph, url)));
      return createNetwork(G, { P: S.projection, region: manifest.region ?? manifest.id, version: manifest.version, bbox: manifest.bbox ?? null });
    })(),
    carNow() {
      const b = car().body, p = b.translation(), q = b.rotation(), v = b.linvel(), [x, z] = S.toWorld(p.x, p.z);
      const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), m = Math.hypot(fx, fz) || 1, g = car().drivetrain.gear;
      return { x, z, heading: Math.atan2(fx, fz) * 180 / Math.PI, kmh: Math.hypot(v.x, v.z) * 3.6, forward: (v.x * fx + v.z * fz) / m, gear: g > 0 ? String(g) : g === 0 ? 'N' : 'R' };
    },
    repairEstimate: () => { const p = player.profile; return p.cars[p.currentCar] ? carWork(db, p, p.currentCar).full : 0; },
    pause(on) { if (!on) s.last = performance.now(); },
    openSettings: () => s.panel.show?.() ?? s.panel.toggle(),
    toGarage: () => { w.sim.vehicle.parts.clear(); if (hooks.toGarage) void tow(w, { confirmed: true }); else s.flash.show('Towed', 'ok', 2, 'no garage on this page'); },
    towFee: () => cash(towFee()),
    say: (text, kind = 'ok') => s.flash.show(text, kind, 2),
    // polish: the game's mute, first-time hints (data/hints.json), a setting changed from the quest's pause menu
    muted: () => s.muted,
    hint: when => hint(when),
    // the race replay (race/raceReplay.js): whether the last run has one, and watching it
    canReplay: () => !!(w.raceRec?.duration > 2 || w.raceRecording),
    watchReplay: opts => watchReplay(w, opts),
    // a replay kept on the server (the library's: a record's, or the player's own) — on this track
    watchStoredReplay: (recording, meta = null) => watchReplay(w, { recording, title: meta?.title }),
    replaying: () => shared.raceReplay?.w === w,
    setPref(k, v) { s.prefs[k] = v; saveSettings(s.prefs); applyHudScale(); },
    // ---------- races against NPCs (race/race.js) ----------
    npcCfg: null,
    // an NPC's car model: its sockets, wheels and damage boxes (from its glb)
    async prepareNpc(n) {
      const glb = await glbOf(n.spec.model.file), car = db.cars[n.build.carId];
      Object.assign(n, { sockets: socketsFromGlb(glb, n.spec.model), rig: modelRig(glb, n.spec.model), boxes: nodeBoxes(glb, n.spec.model, [...(car.model.breakables ?? []).map(b => b.node), 'body_shell']) });
    },
    startRace({ quest, course, npcs, playerSession, seed, rubberBand }) {
      const frustum = new THREE.Frustum(), m = new THREE.Matrix4();
      const isVisible = (x, z) => { const [sx, sz] = S.toSim(x, z), y = car().body.translation().y; m.multiplyMatrices(w.camera.projectionMatrix, w.camera.matrixWorldInverse); frustum.setFromProjectionMatrix(m); return frustum.containsPoint(new THREE.Vector3(sx, y, sz)); };
      const race = createRace({ sim: w.sim, frame: { toWorld: S.toWorld, toSim: S.toSim, probeAbove: S.probeAbove ?? null }, course, quest, qcfg: player.quests.config, cfg: this.npcCfg, db, sessionRules: db.sessions, playerSession, npcs, seed, collisions: quest.params?.collisions ?? s.play.collisions, rubberBand, isVisible });
      w.npcRace = race;
      // their looks: each its own model and build, in its driver's colour
      for (const r of race.npcs) npcVisual(w, r).catch(e => console.warn(`NPC car ${r.name}: ${e.message}`));
      return race;
    },
    // ---------- police pursuits (play/pursuitPlay.js; docs/PURSUIT.md) ----------
    pursuitCfg: null,
    // the police: real cars in the physics, built from the parts system for the player's car's rating × the heat's, in the
    // police livery with a light bar (play/pursuitPlay.js), their crashes' sparks and dents drawn here
    async startPursuit({ quest, course, session, rating, net = null, peer = null, remote = null }) {
      const cfg = this.pursuitCfg ?? await (await fetch('data/pursuit.json', { cache: 'no-cache' })).json();
      this.pursuitCfg = cfg;
      const N = await this.network(), self = this;
      const models = cfg.police.models.filter(id => db.cars[id] && !db.cars[id].hidden);
      const P = createPursuit({ THREE, RAPIER, w, frame: { toWorld: S.toWorld, toSim: S.toSim }, cfg, quest, course, network: N, session, db, net,
        debug: new URLSearchParams(location.search).has('pursuitDebug'), audio: () => s.audio?.A ?? null,
        game: {
          rating: rating ?? 400, peer, remote,
          ready: () => !w.spawning,
          health: () => ({ drivable: drivableNow, condition: conditionNow }),
          async buildPolice({ rating: target, seed }) {
            const carId = models[seed % Math.max(1, models.length)] ?? 'starter_car';
            const build = buildNpcCar(db, { carId, quest: { entry: {} }, target, seed, cfg: self.npcCfg, qcfg: player.quests.config });
            const n = { build, spec: build.stats.spec };
            await self.prepareNpc(n);
            return n;
          },
          showPolice: (carId, n) => policeVisual(w, carId, n, cfg.police.livery),
          setDamage: (carId, view3d) => w.others.get(carId)?.setDamage(view3d, db.damage),
          impact: (carId, impact, result) => (w.pursuitFx ??= []).push({ carId, impact, result }),
        } });
      w.pursuit = P;
      return P;
    },
    // (a cinematic: the car's pose for its shots — sim frame, forward and left; put down moving where a skipped one would
    // have left it — the wheels turning, in the gear for that speed: physics/vehicle.js reset; the physics' clock)
    carPose() { const b = car().body, p = b.translation(), q = b.rotation(); return { p: [p.x, p.y, p.z], f: [2 * (q.x * q.z + q.w * q.y), 2 * (q.y * q.z - q.w * q.x), 1 - 2 * (q.x * q.x + q.y * q.y)], l: [1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.y + q.w * q.z), 2 * (q.x * q.z - q.w * q.y)] }; },
    putCar({ x, z, heading, speed = 0 }) {
      const [sx, sz] = S.toSim(x, z), y = groundHeight(car(), sx, sz) ?? car().body.translation().y;
      if (w.pinned) rwOf(w).releaseCar(w);
      car().reset({ position: [sx, y + 0.05, sz], headingDeg: heading, speed });
      w.rig.reset();
    },
    simTime: () => w.sim.time,
    // (a co-op pursuit: the party's leader starts it — the hub makes its race room and takes the party there: docs/PURSUIT.md)
    partyStart(item) {
      const M = s.mpS;
      if (!M) { s.flash.show(t('pursuit.partyOnly'), 'warn', 3); return { ok: false, error: 'no multiplayer' }; }
      M.hubSend({ t: 'party-pursuit', questId: item.id });
      s.flash.show('Starting the co-op pursuit with your party…', 'ok', 3);
      return { ok: true, party: true };
    },
    endPursuit(P) { P.dispose(); if (w.pursuit === P) w.pursuit = null; w.pursuitFx = null; },
    endRace(race) {
      for (const r of race.npcs) { const vis = w.others.get(r.carId); if (vis) { dropCar(vis); w.others.delete(r.carId); } }
      race.dispose();
      if (w.npcRace === race) w.npcRace = null;
    },
    // where an NPC's car is on screen (its name over it), or null
    screenOf(r) {
      const p = r.car.vehicle.body.translation(), v = new THREE.Vector3(p.x, p.y + 1.6, p.z), cam = w.camera.position, dist = cam.distanceTo(v);
      if (r.cheap || dist > 220) return null;
      v.project(w.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
      return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, dist };
    },
    adapters() {
      let wantHold = false, detachers = [], spin = null;
      // the run recorded, every car in it (race/raceReplay.js: the race replay after it)
      startRaceRecording(w, detachers);
      return {
        onStep: fn => { const d = w.sim.onStep(sim => fn(sim.time, sim.dt)); detachers.push(d); return d; },
        place: pt => { rwOf(w).travelTo(w, { xz: [pt.x, pt.z], heading: pt.heading }); },
        hold: () => { wantHold = true; },
        release: ({ speed = 0 } = {}) => {
          wantHold = false; rwOf(w).releaseCar(w);
          if (speed > 0) { const b = car().body, q = b.rotation(), fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), m = Math.hypot(fx, fz) || 1; b.setLinvel({ x: fx / m * speed, y: 0, z: fz / m * speed }, true); spin = speed; }
        },
        resetTo: pt => {
          s.session.attach.reattachAll('reset', { kind: s.play.kind });
          car().parts.clear();
          rwOf(w).travelTo(w, { xz: [pt.x, pt.z], heading: pt.heading });
          w.rig.reset();
        },
        ready: () => !w.spawning,
        carState() {
          const b = car().body, p = b.translation(), q = b.rotation(), l = b.linvel(), [x, z] = S.toWorld(p.x, p.z);
          const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), m = Math.hypot(fx, fz) || 1;
          return { x, y: p.y, z, q: [q.x, q.y, q.z, q.w], vx: l.x, vy: l.y, vz: l.z, fx: fx / m, fz: fz / m, throttle: s.lastInput?.throttle ?? 0,
            drivable: drivableNow, condition: conditionNow, impulse: w.quests.takeHit() };
        },
        // each frame: the car held on its slot once it's down on the road
        frame() { if (wantHold && !w.spawning && !w.pinned) rwOf(w).holdCar(w); },
        // the race replay so far, finished (Phase 6: kept on the server with the run — play/trackServer.js)
        raceReplay: () => raceRecording(w),
        dispose() { for (const d of detachers) d(); detachers = []; if (w.pinned) rwOf(w).releaseCar(w); },
      };
    },
  };
  return G;
}
// a car model's glb (kept: NPCs share models — the least recently used let go when the heap is over its budget)
const glbs = new Map();     // file → { p, bytes, usedAt }
const glbOf = file => {
  let e = glbs.get(file);
  if (!e) { e = { p: fetch(file).then(r => r.arrayBuffer()), bytes: 0 }; e.p.then(b => { e.bytes = b.byteLength; }, () => glbs.delete(file)); glbs.set(file, e); }
  e.usedAt = performance.now();
  return e.p;
};
const glbBytes = () => { let n = 0; for (const e of glbs.values()) n += e.bytes; return n; };
function evictGlbs(want) {
  let freed = 0;
  for (const [f, e] of [...glbs.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt)) { if (freed >= want) break; if (performance.now() - e.usedAt < 60000) continue; glbs.delete(f); freed += e.bytes; }
  return freed;
}
// the memory budgets (perf/memory.js): the tier the graphics preset is for (data/performance.json tiers.*.memoryMB)
const tierOfPreset = p => ({ low: 'low', medium: 'medium', high: 'high', ultra: 'high' })[p] ?? 'medium';
function memoryBudget() {
  // (what the world holds, walked a little each frame — memoryFrame — the last whole walk's totals what's checked)
  const meter = shared.sceneMeter = createSceneMeter(() => active?.scene), scene = () => meter.last;
  const budgets = () => shared.perfCfg.tiers[tierOfPreset(shared.G.preset)].memoryMB;
  // (car models no car uses now: kept up to an eighth of the meshes' budget, for the next race's)
  const keep = () => { shared.models.keepBytes = budgets().meshes * 1048576 / 8; };
  keep();
  return createMemoryBudget({ budgets: () => { keep(); return budgets(); }, sources: [
    { name: 'the world', kind: 'meshes', bytes: () => scene().meshes },
    { name: 'the world', kind: 'textures', bytes: () => scene().textures },
    { name: 'car models kept', kind: 'meshes', bytes: () => shared.models.idleBytes(), evict: b => shared.models.trim(Math.max(0, shared.models.idleBytes() - b)) },
    { name: 'sound', kind: 'audio', bytes: () => (audioSystem()?.bankMB ?? 0) * 1048576 },
    { name: 'model files', kind: 'heap', bytes: glbBytes, evict: evictGlbs },
    { name: 'heap', kind: 'heap', bytes: () => performance.memory?.usedJSHeapSize ?? 0 },
  ] });
}
// An NPC's car as drawn: its own model and build (from the parts system), in its driver's colour, its
// wheels and lamps like any car's, its dents from its own crash damage
async function npcVisual(w, r) {
  const s = shared, db = s.session.db, G = r.build.garage;
  const vis = await createCarVisual({ car: G.car, finishes: db.finishes, models: s.models, paint: { colour: r.profile.colour ?? '#c8452f', finish: 'metallic' } });
  await vis.applyBuild(G.build, G.view);
  vis.fixedPaint = true;
  vis.spec = r.spec ?? r.build.stats?.spec ?? null;          // (its own wheels: their mounts, size, spacers and camber — placeCar)
  vis.wheelVis = Object.fromEntries(Object.entries(r.rig?.wheels ?? s.rig.wheels).map(([k, rig]) => [k, { pivot: vis.wheels[k], rig }]));
  vis.details = { taillamp: null, lampOff: 1, lampOn: 1, glass: null, glassOpacity: 1, steeringWheel: null };
  if (!w.npcRace || !w.npcRace.npcs.includes(r)) { dropCar(vis); return; }     // (the race was over before it loaded)
  await precompile(vis.group, w);
  if (!w.npcRace || !w.npcRace.npcs.includes(r)) { dropCar(vis); return; }
  w.scene.add(vis.group);
  w.others.set(r.carId, vis);
}
// A police car as drawn (play/pursuitPlay.js): its own build from the parts system, in the police livery (fixed: not the
// player's paint), its wheels and lamps like any car's; its dents from its own crash damage
async function policeVisual(w, carId, n, livery) {
  const s = shared, db = s.session.db, G = n.build.garage;
  const vis = await createCarVisual({ car: G.car, finishes: db.finishes, models: s.models, paint: { colour: livery.body, finish: livery.finish } });
  await vis.applyBuild(G.build, G.view);
  vis.fixedPaint = true;
  vis.spec = n.spec ?? n.build.stats?.spec ?? null;
  vis.wheelVis = Object.fromEntries(Object.entries(n.rig?.wheels ?? s.rig.wheels).map(([k, rig]) => [k, { pivot: vis.wheels[k], rig }]));
  vis.details = { taillamp: null, lampOff: 1, lampOn: 1, glass: null, glassOpacity: 1, steeringWheel: null };
  const alive = () => w.pursuit && w.sim.cars.some(c => c.id === carId);
  if (!alive()) { dropCar(vis); return null; }
  await precompile(vis.group, w);
  if (!alive()) { dropCar(vis); return null; }
  w.scene.add(vis.group);
  w.others.set(carId, vis);
  return vis;
}
// a pursuit's crashes each frame: the police cars' sparks, bits and sounds (their damage is the pursuit's own)
function pursuitEvents(w) {
  if (!w.pursuitFx?.length) return;
  for (const e of w.pursuitFx.splice(0)) {
    const c = w.sim.cars.find(x => x.id === e.carId);
    if (!c) continue;
    if (e.impact?.strength > 5) shared.audio?.env.cheer('crash', Math.min(1, e.impact.strength / 20));
    w.fx.play(w.fx.impactEvent(e.carId, e.impact, e.result, groundUnder(c.vehicle)));
  }
}
// a race's goings-on each frame: crashes (sparks, sounds, dents), resets (a quick fade)
function npcRaceEvents(w) {
  const race = w.npcRace;
  if (!race) return;
  for (const e of race.drain()) {
    const r = race.racers.find(x => x.id === e.id), vis = r && w.others.get(r.carId);
    if (e.type === 'impact' && r) {
      if (e.impact?.strength > 5) { shared.audio?.env.cheer('crash', Math.min(1, e.impact.strength / 20)); w.raceRec?.note(w.sim.time, 'crash', { id: r.carId }); }
      w.fx.play(w.fx.impactEvent(r.carId, e.impact, e.result, groundUnder(r.car.vehicle)));
      if (vis && e.result && (e.result.dents?.length || e.result.broken?.length)) vis.setDamage(r.damage.view3d, shared.session.db.damage);
    } else if (e.type === 'npc-reset' && vis) {
      vis.group.visible = false;
      setTimeout(() => { vis.group.visible = true; }, (e.fade ?? 0.6) * 1000);
    }
  }
}

// ---------- the race replay (Phase 5 Step 4: race/raceReplay.js) ----------
// A run recorded from its start, every car in it (yours: 0; the NPCs by their cars' ids): their poses on
// the recording's beat, the overtakes (the order once a second) and big hits noted to skip to
function startRaceRecording(w, detachers) {
  const R = w.raceRec = createRaceRecording({ hz: 20 }), car = () => w.sim.vehicle;
  w.raceRecording = null;
  let next = -Infinity, order = null, orderAt = -Infinity;
  const pose = (b, extra) => { const p = b.translation(), q = b.rotation(), v = b.linvel(); return { x: p.x, y: p.y, z: p.z, q: [q.x, q.y, q.z, q.w], vx: v.x, vy: v.y, vz: v.z, ...extra }; };
  const d = w.sim.onStep(sim => {
    if (w.raceRec !== R || sim.time < next) return;
    next = sim.time + 1 / 20 - 1e-6;
    const race = w.npcRace, list = [pose(car().body, { id: 0, player: true, name: 'You' })];
    for (const r of race?.npcs ?? []) {
      const e = pose(r.car.vehicle.body, { id: r.carId, name: r.name, colour: r.profile?.colour ?? null });
      // (one out of the physics, far off: its body only follows along — facing its way along the line)
      if (r.cheap) { const yaw = Math.atan2(r.cheap.vx, r.cheap.vz); e.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; e.vx = r.cheap.vx; e.vz = r.cheap.vz; }
      list.push(e);
    }
    R.sample(sim.time, list);
    // (a place changed hands: noted, the car that gained it the one to watch)
    if (race && sim.time - orderAt >= 1) {
      orderAt = sim.time;
      const now = race.standings().map(x => x.player ? 0 : race.racers.find(y => y.id === x.id)?.carId);
      if (order) now.forEach((id, k) => { const was = order.indexOf(id); if (was > k) { R.note(sim.time, 'overtake', { id }); shared.audio?.env.cheer('overtake'); } });
      order = now;
    }
  });
  detachers.push(d);
}
// the recording so far, finished (once: what the replay plays)
function raceRecording(w) {
  if (!w.raceRec) return w.raceRecording;
  if (w.raceRec.duration > 2) w.raceRecording = w.raceRec.finish();
  w.raceRec = null;
  return w.raceRecording;
}
// The replay: the world held, every car where the recording has it, the view the player's (TV cameras on
// a generated track, chase, in-car); its controls on screen and on the keyboard. onEnd: when it's closed
function watchReplay(w, { onEnd = null, recording = null } = {}) {
  const rec = recording ?? raceRecording(w);
  if (!rec || shared.raceReplay) return false;
  const P = createRacePlayer(rec, { cameras: w.tvCams, data: w.trackData ?? null });
  const ui = document.createElement('div');
  ui.id = 'raceReplay';
  ui.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:60;display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 32px);font:600 13px/1.2 "JetBrains Mono",monospace;color:#fff;background:rgba(10,14,20,.78);padding:8px 12px;border-radius:12px';
  const btn = (k, label, title) => `<button data-k="${k}" title="${title}" style="font:inherit;color:#fff;background:#2a3340;border:0;border-radius:7px;padding:5px 9px;cursor:pointer">${label}</button>`;
  ui.innerHTML = `<span data-tag style="color:#ffd24a;margin-right:4px">REPLAY</span>${btn('back', '⏪ 10s', 'Back 10 s (←)')}${btn('play', '⏯', 'Play / pause (Space)')}${btn('on', '10s ⏩', 'On 10 s (→)')}${btn('event', 'Next action ⏭', 'The next overtake or crash (N)')}${btn('slower', '−', 'Slower (−)')}<span data-speed></span>${btn('faster', '+', 'Faster (+)')}${btn('cam', 'TV', 'Camera: TV / chase / in-car (C)')}${btn('car', 'Car ▸', 'Watch another car (Tab)')}<span data-time style="min-width:110px;text-align:center"></span>${btn('exit', 'Close', 'Close the replay (Esc)')}`;
  document.body.appendChild(ui);
  // (the race's HUD and everything else on screen hidden while it plays: the picture and its controls)
  if (!document.getElementById('raceReplayCss')) { const st = document.createElement('style'); st.id = 'raceReplayCss'; st.textContent = 'body.replaying > *:not(canvas):not(#raceReplay):not(#trackLabel):not(style):not(script) { visibility: hidden !important; }'; document.head.appendChild(st); }
  document.body.classList.add('replaying');
  const act = k => {
    if (k === 'back') P.skip(-10); else if (k === 'on') P.skip(10); else if (k === 'play') P.toggle(); else if (k === 'event') P.nextEvent();
    else if (k === 'slower') P.faster(-1); else if (k === 'faster') P.faster(1); else if (k === 'cam') P.cycleMode(); else if (k === 'car') P.nextCar(1); else if (k === 'exit') close();
  };
  ui.onclick = e => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) act(k); };
  const keys = { Space: 'play', ArrowLeft: 'back', ArrowRight: 'on', KeyN: 'event', Minus: 'slower', NumpadSubtract: 'slower', Equal: 'faster', NumpadAdd: 'faster', KeyC: 'cam', Tab: 'car', Escape: 'exit' };
  const onKey = e => { const k = keys[e.code]; if (!k) return; e.preventDefault(); e.stopImmediatePropagation(); act(k); };
  addEventListener('keydown', onKey, true);
  function close() {
    if (shared.raceReplay?.P !== P) return;
    shared.raceReplay = null;
    removeEventListener('keydown', onKey, true); ui.remove(); document.body.classList.remove('replaying');
    for (const vis of w.others.values()) vis.group.visible = true;
    w.rig.reset(); shared.last = performance.now();
    onEnd?.();
  }
  shared.raceReplay = { P, w, ui, close };
  return true;
}
function raceReplayFrame(w, now, seconds) {
  const RR = shared.raceReplay;
  if (RR.w !== w) { RR.close(); return false; }
  const P = RR.P;
  P.step(seconds);
  // the cars where they were (one not yet recorded, or gone: hidden)
  for (const c of P.cars) {
    const vis = c.player ? w.carVis : w.others.get(c.id);
    if (!vis) continue;
    const p = P.pose(c.id);
    vis.group.visible = !!p;
    if (!p) continue;
    vis.group.position.fromArray(p.position);
    vis.group.quaternion.set(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w);
    replayWheels(RR, vis, c.id, p, P.t);
  }
  const cam = P.camera();
  if (cam) {
    w.camera.position.fromArray(cam.position);
    w.camera.lookAt(new THREE.Vector3(...cam.target));
    if (Math.abs(w.camera.fov - cam.fov) > 0.01) { w.camera.fov = cam.fov; w.camera.updateProjectionMatrix(); }
  }
  const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, focus = P.cars.find(c => c.id === P.focus);
  RR.ui.querySelector('[data-time]').textContent = `${fmt(P.t)} / ${fmt(P.end)}`;
  RR.ui.querySelector('[data-speed]').textContent = `×${P.speed}`;
  RR.ui.querySelector('[data-k="cam"]').textContent = { tv: `TV${cam?.kind === 'tv' ? ` · ${cam.name}` : ''}`, chase: 'Chase', incar: 'In-car' }[P.mode];
  RR.ui.querySelector('[data-k="car"]').textContent = `${focus?.player ? 'You' : focus?.name ?? '?'} ▸`;
  RR.ui.querySelector('[data-tag]').textContent = P.paused ? 'PAUSED' : 'REPLAY';
  daylight(w, hoursNow());
  w.rain?.update(w.camera, seconds); floodFrame(w);
  shared.gfx.render(w.fxDraw, w.scene, w.camera);
  return true;
}

// A replayed car's wheels: turning and steering as it moved (race/replayWheels.js)
function replayWheels(RR, vis, id, p, t) {
  const SP = vis.spec?.wheels ? vis.spec : shared.spec, W = SP.wheels;
  RR.wheels ??= createReplayWheels({ radius: W.radius ?? 0.3 });
  const { spin, steer } = RR.wheels.at(id, p, t);
  for (const [name, v] of Object.entries(vis.wheelVis ?? {})) {
    if (!v?.pivot || !v.rig) continue;
    const tr = wheelTransform(v.rig, NO_TURN, W.front?.includes(name) ? steer : 0, spin, 0, W.offsets?.[name] ?? 0, camberOf(SP, name));
    v.pivot.quaternion.fromArray(tr.rotation);
    v.pivot.position.fromArray(tr.position);
    vis.setWheelSpin?.(name, v.rig.axle, spin);
  }
}

// ---------- generated tracks from the real world (Phase 5 Step 3) ----------
// The track library and race venues' cards (play/trackUi.js), and the trip to a track and back
// (play/trackTrip.js): the spot in the real world kept, the loading screen while the track's made and its
// AI reference times worked out (once per track: kept by code), the event started on the grid; back, the
// car on the same spot. Damage is the session's (the player's car): it comes and goes with the car.
let trackProgress = null;
const refCache = typeof indexedDB !== 'undefined' ? createIdbRefCache() : null;
let trackCfgs = null;
const trackConfigs = () => trackCfgs ??= Promise.all(['data/trackEvents.json', 'data/tracks.json', 'data/npc.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => r.json()))).then(([events, tracks, npc]) => ({ events, tracks, npc }));
async function trackGame(game) {
  if (shared.trackUi) return;
  const C = await trackConfigs(), s = shared;
  const content = (await worldContent()).service;
  const realFile = () => s.trip?.spot?.file;
  const trip = createTrackTrip({ config: s.session.player.quests.config, adapters: {
    spot() {
      const w = active, b = w.sim.vehicle.body, p = b.translation(), q = b.rotation(), [x, z] = w.stream ? w.stream.toWorld(p.x, p.z) : [p.x, p.z];
      return { file: w.file, x, y: p.y, z, heading: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180 / Math.PI };
    },
    async load(code, { onProgress }) {
      trackProgress = onProgress;
      try { const file = `track:${code}`; if (!worlds.has(file)) worlds.set(file, await buildWorld(file)); return { file, w: worlds.get(file), data: worlds.get(file).trackData }; }
      finally { trackProgress = null; }
    },
    async reference(h, carClass, { onProgress }) {
      const db = s.session.db, socketsOf = async spec => socketsFromGlb(await glbOf(spec.model.file), spec.model);
      const makeSim = async spec => {
        const sim = createSimulation(RAPIER, { settings: s.settings, spec, sockets: await socketsOf(spec), track: h.w.track });
        sim.vehicle.body.enableCcd(true);
        const reset = sim.resetCar.bind(sim);
        sim.resetCar = pose => { const [x, y, z] = pose.position; reset({ ...pose, position: [x, TrackScene.nearestOnTrack(h.data, x, z, y || null).h + 0.6, z] }); };
        return { sim, frame: { toWorld: (x, z) => [x, z], toSim: (x, z) => [x, z], probeAbove: h.data.crossing ? 4 : null }, free: () => sim.vehicle.world.free() };
      };
      return referenceTimes({ data: h.data, carClass, makeSim, socketsOf, db, npcCfg: C.npc, qcfg: s.session.player.quests.config, sessionRules: db.sessions, cache: refCache, cfg: C.events, onProgress });
    },
    async enter(h, prepared) {
      await switchWorld(h.file);
      const w = worlds.get(h.file);
      // the race: the event on its grid (its course, hash and rating: track/events/prepare.js), a ghost if asked
      // its conditions: the event's time of day and weather (its theme's where it says 'any')
      if (w.trackData?.look) applyConditions(w, eventConditions(prepared.event.conditions, w.trackData.look, w.trackCfg?.conditions));
      const ghost = s.trackUi.ghostWanted ? await bestLapGhost(prepared.event) : null;
      const r = await w.quests.start(prepared.event, { ghost });
      if (!r.ok) s.flash.show(r.error ?? 'Couldn\'t start', 'warn', 3);
    },
    async back(spot) {
      await switchWorld(spot.file);
      const w = worlds.get(spot.file);
      rwOf(w).travelTo(w, { xz: [spot.x, spot.z], heading: spot.heading });
      w.rig.reset();
    },
    fade: on => on ? s.trackUi.loading.show(s.trip?.going?.track?.name ?? 'Track', s.trip?.going?.name ?? '') : s.trackUi.loading.hide(),
  } });
  s.trip = trip;
  s.trackUi = createTrackUi({ events: C.events, tracks: C.tracks, content, trip, game: { ...game,
    busy: () => !!active?.quests?.active || trip.state === 'loading',
    venues: async () => loadVenues(content, await bakedRegions()),
    pause: on => game.pause(on),
    go: async (event, { ghost } = {}) => {
      if (active?.quests?.active) return { ok: false, error: 'Finish or quit the race you\'re in first.' };
      trip.going = event;
      active?.content?.hideCard?.();
      const r = await trip.go(event, { onProgress: (step, share) => s.trackUi.loading.progress(step, share) });
      trip.going = null;
      return r;
    },
    leave: () => leaveTrack(),
    // a replay kept on the server: on its own track only (its cars where they raced)
    watchStoredReplay: (recording, meta = null) => {
      const w = active;
      if (!w || (meta?.code && w.trackData?.code !== meta.code)) { s.flash.show('Go to that track first: its replay plays there (the library → its event).', 'warn', 4); return false; }
      return watchReplay(w, { recording });
    },
  } });
}
async function leaveTrack() {
  const w = active;
  if (w?.quests?.active) w.quests.stop();
  if (shared.trip?.state === 'track') await shared.trip.leave();
}
// (another world through the page's own switch, so its world buttons follow)
async function switchWorld(file) { file = await worldFileOf(file); if (hooks.switchTo) { const ok = await hooks.switchTo(file); if (ok !== false && active?.file === file) return; } await enter(file); }
// the best lap of the player's record on this track (for their car's class), as a ghost
async function bestLapGhost(event) {
  const p = shared.session.player.profile, cls = shared.session.stats?.totals?.rating?.class ?? 'open';
  const R = Object.values(p.trackRecords ?? {}).find(r => r.code === event.track.code && r.carClass === cls && r.recording);
  if (!R) return null;
  const got = await shared.session.player.getRecording(R.recording);
  const lap = got.ok ? lapGhost(got.recording, R.bestLaps?.length ? R.bestLaps : [R.bestTime]) : null;
  return lap ? { frames: ghostFrames(lap), lap: lap.meta.lap, perLap: event.track.layout !== 'p2p' } : null;
}
// the ghost car: the player's car's look, see-through
function showGhost(w, pose) {
  if (!pose) { if (w.ghostCar) w.ghostCar.visible = false; return; }
  if (!w.ghostCar) {
    w.ghostCar = w.car.clone(true);
    w.ghostCar.traverse(o => { if (o.isMesh) { o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(m => { const c = m.clone(); c.transparent = true; c.opacity = 0.32; c.depthWrite = false; return c; }); if (o.material.length === 1) o.material = o.material[0]; o.castShadow = false; } });
    w.scene.add(w.ghostCar);
  }
  const [sx, sz] = w.stream ? w.stream.toSim(pose.x, pose.z) : [pose.x, pose.z];
  w.ghostCar.position.set(sx, pose.y, sz);
  w.ghostCar.quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
  w.ghostCar.visible = true;
}
export const trackTrip = () => shared?.trip ?? null;
export const trackUiNow = () => shared?.trackUi ?? null;

export async function enter(file) {
  file = await worldFileOf(file);
  if (!shared) {
    try { shared = await createShared(); applyHudScale(); applyGraphics(); }
    catch (e) { startup?.fail(e); throw e; }
  }
  shared.hud.style.display = 'block';
  shared.audio?.mute(shared.muted);
  shared.input.enabled = true;
  if (!worlds.has(file)) {
    shared.info.textContent = 'Building world…';
    try { worlds.set(file, await buildWorld(file)); }
    catch (e) { shared.info.textContent = `Couldn't build this world: ${e?.message ?? e}`; console.error(e); throw e; }
  }
  active = worlds.get(file);
  // (the time only when the region changes: the page opening where it was, or San Francisco the first time, isn't a choice)
  if (file.startsWith('scenes/map_v3.json')) { if (file !== lastRealFile) lastRealAt = lastRealFile ? Date.now() : 0; lastRealFile = file; try { localStorage.setItem(LAST_REAL, JSON.stringify({ file, at: lastRealAt })); } catch { /* not kept */ } }
  for (const w of worlds.values()) if (w !== active) dropNpcVoices(w);
  // (the graphics settings on this world: its shadows, scenery, render distance)
  applyWorldGraphics(active);
  hideRealWorlds();
  if (active.stream) { rwOf(active).showRealWorld(active); active.content?.show(true); active.homes?.show(true); }
  // record this world's car; the gearbox mode carries over between worlds
  shared.stopTelemetry?.();
  shared.stopTelemetry = shared.telemetry.attach(active.sim);
  shared.telemetry.label = active.name;
  active.sim.vehicle.drivetrain.mode = shared.gearMode;
  active.rig.reset();
  // (back from the garage: out of the far side of the building driven through, or the one towed to)
  const out = shared.garageExit; shared.garageExit = null;
  if (out && active.stream && inRegion(active, out)) { rwOf(active).travelTo(active, { lat: out.lat, lon: out.lon, heading: 180 - out.bearing }); shared.cameOutAt = Date.now(); }
  shared.renderer.domElement.style.display = 'block';
  shared.last = performance.now();
  if (!shared.looping) { shared.looping = true; requestAnimationFrame(loop); }
  // (Phase 7: ?mp, or online by itself — this world's room, the other players in it; and races: the menu, lobbies, the queue)
  if (multiplayerOptions()) { void startMultiplayer(active); void startMpRaces(); }
  // (the shaders it will need, compiled now)
  void warmShaders(active);
  void shared.launch?.entered(active);
  // (the first launch: a short benchmark picks the graphics preset — not under automation, which says what it wants)
  if (shared.prefs.graphics == null && (!navigator.webdriver || new URLSearchParams(location.search).has('autodetect'))) void detectGraphics(false);
}

export function exit() {
  active = null;
  if (shared?.mp) { void shared.mp.leave(); shared.mp = null; shared.mpRoom = null; shared.roam = null; }
  hideRealWorlds();
  if (!shared) return;
  shared.renderer.domElement.style.display = 'none';
  shared.hud.style.display = 'none';
  shared.dyno.hide();
  shared.panel.hide();
  shared.tuning.hide();
  shared.graphs.hide();
  if (shared.tests) finishTests();
  shared.audio?.mute(true);
  shared.input.enabled = false;
  shared.flash.hide();
  shared.launch?.exited();
}

// Starting up, on screen: which step it's on, a note if one takes long, and what went wrong if it
// fails (never a silent 'Loading physics…' for ever)
let startup = null;
function startupStatus(hud, info) {
  let name = '', since = performance.now();
  const show = () => { info.textContent = `Loading physics… (${name})${performance.now() - since > 15000 ? ' — still waiting. If this doesn\'t move, the browser console (⌥⌘J / Ctrl+Shift+J) says why.' : ''}`; };
  const timer = setInterval(show, 1000);
  return {
    hud,
    step(n) { name = n; since = performance.now(); show(); },
    done() { clearInterval(timer); },
    fail(e) {
      clearInterval(timer);
      console.error(`Couldn't start (${name}):`, e);
      info.innerHTML = '';
      const t = document.createElement('div');
      t.style.cssText = 'color:#ff8a80;white-space:pre-wrap;max-width:420px';
      t.textContent = `Couldn't start — ${name}: ${e?.message ?? e}\n(reload to try again; the browser console has the details)`;
      info.appendChild(t);
    },
  };
}

// Things every world shares: the screen, HUD, controls, the car spec and model, the physics engine
async function createShared() {
  startup?.hud.remove();     // (an earlier try that failed)
  const hud = document.createElement('div'), info = document.createElement('div');
  hud.id = 'testHud';
  hud.appendChild(info);
  document.body.appendChild(hud);
  startup = startupStatus(hud, info);
  startup.step('settings and car');
  const flash = engineFlash();
  document.body.appendChild(flash.el);
  const getJson = async url => (await fetch(url, { cache: 'no-cache' })).json();
  // the car: built from its parts by the garage (data/cars, data/parts); `spec` is the one live object
  // every car drives on, rebuilt in place when parts change (window.garage in the console)
  const [settings, session, effectsCfg, perfCfg] = await Promise.all([getJson('physics/settings.json'), garageSession(), getJson('data/effects.json'), getJson('data/performance.json')]);
  const spec = session.spec;
  const tacho = createTacho(spec.engine), dyno = createDyno(spec.engine), dash = createDash(), report = createDamageReport();
  hud.prepend(tacho.canvas);
  tacho.canvas.after(dash.el);
  document.body.appendChild(report.el);
  document.body.appendChild(dyno.el);
  // (the players' HUD, playerHud.js; this one — #testHud, its full numbers on H — is the admins', index.html)
  const playerHud = createPlayerHud(), playerDash = createDash();
  playerHud.warnings.append(playerDash.el);
  document.body.appendChild(playerHud.el);
  // the car's body model: where its sockets are (the physics) and how its wheels turn (the drawing)
  startup.step(`car model ${spec.model.file}`);
  const glbRes = await fetch(spec.model.file);
  if (!glbRes.ok) throw new Error(`${spec.model.file}: HTTP ${glbRes.status}`);
  const glb = await glbRes.arrayBuffer();
  const sockets = socketsFromGlb(glb, spec.model), rig = modelRig(glb, spec.model);
  // (where the body shell, its glass and its lights are, for crash damage)
  const damageBoxes = nodeBoxes(glb, spec.model, [...(session.garage.car.model.breakables ?? []).map(b => b.node), 'body_shell']);
  startup.step('physics engine (Rapier)');
  await RAPIER.init();

  startup.step('graphics (WebGL)');
  // (anti-aliasing is the graphics settings' — perf/graphics.js: the canvas has none of its own, so it can change while playing)
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  setTextureRenderer(renderer);       // (compressed (KTX2) model textures are decoded for it: garage/visual.js)
  const prof = createProfiler({ renderer, stutterFactor: perfCfg.stutterFactor });
  // the picture's tone mapping (effects/look.js): colours as they are, only the brightest — the sun on clear coat, the
  // sky's glow — rolled off to white
  neutralToneMapping(THREE, renderer, 1);
  // what paint, glass, chrome and the like reflect (the graphics settings' reflections: sky): the sky as each world's
  // light has it (daylight) — made first at midday, so the first cars are made with something to reflect
  const skyRefl = createSkyReflections(THREE, renderer);
  skyRefl.update(skyLookOf(lightAt(13)));
  setEnvironment(skyRefl.texture);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  Object.assign(renderer.domElement.style, { position: 'fixed', inset: '0', zIndex: '1', display: 'none' });
  document.body.appendChild(renderer.domElement);

  // Player settings (aids, brake bias, input device and bindings), kept in this browser
  startup.step('settings and controls');
  const prefs = loadSettings(spec), input = new InputManager(prefs);
  // (a known wheel seen for the first time: its own layout — testtrack/input.js WHEEL_PROFILES — kept, and said)
  input.onProfile = name => { saveSettings(prefs); shared?.flash.show(t('controls.profile.title', { name }), 'ok', 5, t('controls.profile.text')); };
  // (Phase 8 Step 4: the player's language and accessibility first — every screen after this is in them)
  const languages = await prepareLanguage(prefs);
  // (the speedometer in km/h or mph: the settings' units, else the language's region's)
  const speedUnit = () => playerHud.setSpeedUnit(units({ system: prefs.units ?? 'auto' }).speedUnit);
  speedUnit();
  // the graphics settings (perf/quality.js, perf/graphics.js; data/performance.json quality): the preset, or custom
  const gfx = createGraphics({ renderer, cfg: perfCfg.quality });
  // (?graphics=<preset>: that preset for this visit, not saved — the benchmarks and tests)
  const askedPreset = new URLSearchParams(location.search).get('graphics');
  if (perfCfg.quality.presets[askedPreset]) prefs.graphics = { preset: askedPreset };
  gfx.set(graphicsOf(prefs.graphics, perfCfg.quality));
  prof.target = gfx.targetMs;
  const panel = createSettingsPanel(prefs, spec, input, () => { speedUnit(); if (shared) { shared.play = sessionFrom(prefs, session.db); applyHudScale(); applyGraphics(); shared.launch?.settingsChanged(); } audioSettings(soundPrefs(prefs)); },
    { languages, sync: { status: () => shared?.launch?.syncStatus() }, onTutorial: () => shared?.launch?.tutorial(), onPrivacy: v => shared?.launch?.consent(v),
      onRehint: () => { session.player.resetHints?.(); if (shared) { shared.hints.shown.clear(); shared.launch?.onboarding.reset(); } }, graphics: { cfg: perfCfg.quality, stats: () => gfx.stats, detect: () => detectGraphics(true), bench: () => runOwnBenchmarks(t => shared.flash.show('Benchmarks', 'ok', 6, t)), benchResult: () => shared?.ownBench ?? null, tiers: perfCfg.tiers } });
  document.body.appendChild(panel.el);
  // Telemetry: your driving, and the last automated test
  const telemetry = new Telemetry({ seconds: 600, stepHz: settings.stepHz }), testTelemetry = new Telemetry({ seconds: 300, stepHz: settings.stepHz });
  const graphs = createTelemetryPanel(() => [{ id: 'drive', name: 'your driving', telemetry }, ...(testTelemetry.count ? [{ id: 'test', name: `test: ${testTelemetry.label}`, telemetry: testTelemetry }] : [])]);
  document.body.appendChild(graphs.el);
  // Tuning panel: edits `spec` in place, which every world's cars drive on
  let results = {};
  try { results = JSON.parse(localStorage.getItem(RESULTS) || '{}'); } catch { /* none kept */ }
  const tuning = createTuningPanel({ spec, carId: session.garage.car.id, save: (edited, put) => session.saveEdits(edited, put), onChange: retuned, tests: { list: TESTS, run: (ids, o) => runTests(ids, o), stop: () => { if (shared.tests) shared.tests.queue.length = 0, shared.tests.stopped = true; }, crash: (kmh, target) => crashTest(kmh, target) } });
  document.body.appendChild(tuning.el);
  // (the car's test targets, and how hard the test robot drives it: tests/targets/<carId>.json)
  startup.step('car test targets');
  const targets = await getJson(`tests/targets/${session.garage.car.id}.json`).catch(() => ({}));
  tuning.setTests({ results, targets });
  // the session (a test drive or a race: the settings), the dent budget, the hints
  const hintCard = createHintCard();
  document.body.appendChild(hintCard.el);
  const hints = new Hints(session.db.hints, { seen: () => session.player.profile?.hints, mark: id => session.player.markHint(id) });
  const s = {
    hud, info, flash, tacho, dyno, dash, report, playerHud, playerDash, mechSave: 0, settings, spec, session, glb, sockets, rig, damageBoxes, renderer, prof, prefs, input, panel, debug: false, camMode: 0, last: 0, hudTimer: 0, fps: 60, looping: false, effectsCfg,
    perfCfg, gfx, G: gfx.settings, skyRefl, perfOverlay: createPerfOverlay({ prof, gfx, renderer }),
    damageView: false, lastCrash: null,
    play: null, dents: new DentBudget(settings.budget?.dentsMs ?? 2), hints, hintCard, replay: null, replayDue: null, towArmed: 0,
    models: new ModelCache(), visuals: new Set(), copies: [],
    audio: null, muted: false, gearMode: spec.gearbox.mode, compact: false, telemetry, testTelemetry, graphs, tuning, targets, results, tests: null,
    carId: session.garage.car.id, switching: null,
  };
  s.play = sessionFrom(prefs, session.db);
  // (Phase 8 Step 4: touch controls, the sound cues, the first launch, the driving school, photo mode, music, statistics)
  s.launch = createLaunch(s, {
    THREE, renderer, MapV3, active: () => active, regionId: regionIdOf,
    switchTo: file => hooks.switchTo ? hooks.switchTo(file) : enter(file),
    toGarage: tab => hooks.toGarage?.(tab),
    travelToRegion: id => enter(regionFile(id)),
    routeItem: id => active?.questGame?.routeItem?.(id), fastTravel: item => active?.questGame?.fastTravel?.(item),
  });
  // parts fitted or taken off (garage console, K): every car re-derives, and that's the new saved setup
  session.onChange(() => {
    // (another car: picked in the garage, or a test drive — every world swaps to it)
    if (session.garage.car.id !== shared.carId) { switchCar(); return; }
    // (another engine — a swap — or another part's sound: the sound follows)
    s.audio?.setSpec(spec);
    for (const w of worlds.values()) w.sim.retune();
    tuning.rebase();
    // (a blown engine written back: the car can't be driven until it's repaired)
    const d = session.drivable;
    for (const w of worlds.values()) w.sim.vehicle.immobilized = d.ok ? null : d.reasons;
  });
  // parts fitted or taken off, the paint: every car drawn changes what's different (AI cars keep their paint)
  // normal play: the garage changes the car only while it's standing still (garage.debugMode(true): any time)
  session.addChangeGate(() => active && !shared.tests && Math.abs(active.sim.vehicle.forwardSpeed()) > 0.5 ? 'Stop the car first: parts, tuning and condition only change in the garage (standing still). garage.debugMode(true) lets them change while driving.' : null);
  session.onLook(() => {
    if (session.garage.car.id !== shared.carId) return;          // (another car: switchCar draws it)
    const d = session.drivable;
    for (const w of worlds.values()) w.sim.vehicle.immobilized = d.ok ? null : d.reasons;
    const paint = session.paint;
    for (const v of shared.visuals) {
      v.applyBuild(session.garage.build, session.garage.view);
      if (!v.fixedPaint) { v.setDamage(session.damage, session.db.damage); if (shared.damageView) v.showCondition(conditionsNow()); }
      if (!v.fixedPaint && (v.paint.colour !== paint.colour || v.paint.finish !== paint.finish)) v.setPaint(paint);
    }
  });
  // the effects' debug panel (.): each effect on demand, and what they cost
  s.fxPanel = createEffectsPanel(() => active, s);
  document.body.appendChild(s.fxPanel.el);
  // (parts, paint or tyre smoke changed: what the effects know about your car)
  const fxInfo = () => { for (const w of worlds.values()) w.fx.setCar(0, carEffectsInfo(session, s.damageBoxes)); };
  session.onLook(fxInfo); session.onChange(fxInfo);
  debugCommands(session);
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    gfx.resize();
    for (const w of worlds.values()) { w.camera.aspect = innerWidth / innerHeight; w.camera.updateProjectionMatrix(); }
  });
  // sound may only start after a user gesture
  // (the game's sound: audio/system.js starts it on this key or click; then your car's, its engine started)
  audioSettings(soundPrefs(s.prefs));
  const startAudio = () => {
    if (s.audio || s.noAudio || s.audioStarting || !active) return;
    s.audioStarting = true;
    startSound(soundPrefs(s.prefs)).then(A => {
      s.audioStarting = false;
      if (!A) { s.noAudio = true; return; }
      A.setFullVoices?.(s.G.fullEngineSounds);
      s.audio = createGameAudio(A, { spec, occluded: (from, to) => active ? occludedRay(active.sim.vehicle.world, RAPIER, from, to) : false });
      s.audio.mute(s.muted || !active || editorHooks.active);
      s.audio.start();
      s.launch?.audioStarted(A);
      s.audioOverlay ??= createAudioOverlay(A, () => s.audio);
    });
  };
  addEventListener('keydown', e => {
    if (!active) return;
    if (s.replay) { e.preventDefault(); s.replay.player.skip(); return; }      // (any key skips a crash replay)
    startAudio();
    if (e.code === 'Enter') s.dyno.rerun();
    if (e.code === 'Escape' && panel.open) panel.hide();
    else if (e.code === 'Escape' && s.tests) { s.tests.queue.length = 0; s.tests.stopped = true; }
  });
  addEventListener('pointerdown', startAudio);
  // (a click on a marker in the world: its card)
  renderer.domElement.addEventListener('click', e => { if (active?.content && !editorHooks.active) active.content.click(e, active.camera, renderer.domElement); });
  startup.done();
  return s;
}

// Another car (picked in the garage, or a test drive from the dealership): every world's car is swapped
// for it where it stands — its model's sockets and wheels, its collider, its drawing — and the dials,
// the sound and the tests' targets are the new car's
function switchCar() {
  const s = shared;
  return s.switching ??= (async () => {
    try {
      while (s.carId !== s.session.garage.car.id) {
        const spec = s.spec, car = s.session.garage.car;
        s.carId = car.id;
        if (s.tests) finishTests();
        const glb = await (await fetch(spec.model.file)).arrayBuffer();
        Object.assign(s, { glb, sockets: socketsFromGlb(glb, spec.model), rig: modelRig(glb, spec.model), damageBoxes: nodeBoxes(glb, spec.model, [...(car.model.breakables ?? []).map(b => b.node), 'body_shell']) });
        for (const w of worlds.values()) {
          w.sim.replaceCar(spec, s.sockets);
          for (const p of w.pieces?.values?.() ?? []) p.object?.removeFromParent();
          w.pieces?.clear?.();
          const old = w.carVis, vis = await carVisual();
          w.scene.add(vis.group);
          vis.group.add(w.comMarker);
          dropCar(old);
          Object.assign(w, { carVis: vis, car: vis.group, wheelVis: vis.wheelVis, details: vis.details });
          const d = s.session.drivable;
          w.sim.vehicle.immobilized = d.ok ? null : d.reasons;
          w.sim.vehicle.drivetrain.mode = s.gearMode = spec.gearbox.mode;
          w.rig.reset();
        }
        if (active) { s.stopTelemetry?.(); s.stopTelemetry = s.telemetry.attach(active.sim); }
        // the dials, the sound, the tests' targets
        const tacho = createTacho(spec.engine);
        s.tacho.canvas.replaceWith(tacho.canvas);
        s.tacho = tacho;
        const dyno = createDyno(spec.engine);
        s.dyno.el.replaceWith(dyno.el);
        s.dyno = dyno;
        if (s.audio) restartAudio();
        s.targets = await (await fetch(`tests/targets/${car.id}.json`, { cache: 'no-cache' })).json().catch(() => ({}));
        s.tuning.setTests({ results: s.results, targets: s.targets });
        s.tuning.rebase();
      }
    } catch (err) { console.error(`Couldn't switch to the ${s.session.garage.car.name}: ${err.message ?? err}`); }
    finally { s.switching = null; }
  })();
}
// The engine's sound again (another engine, or another car): the sound follows the spec
function restartAudio() { shared.audio?.setSpec(shared.spec); }
// The settings' sound (volumes for each group, quality) as audio/system.js takes them
function soundPrefs(prefs) { const S = prefs.sound ?? {}; return { volumes: { master: S.master ?? 1, engine: S.engine ?? 1, tyres: S.tyres ?? 1, impacts: S.impacts ?? 1, environment: S.environment ?? 1, others: S.others ?? 1, ui: S.ui ?? 1, music: S.music ?? 1 }, quality: S.quality ?? 'high' }; }

// A world let go of (a generated track's, for the next one): its physics, its quests, and what it drew on
// the GPU — nothing of it kept
function disposeWorld(w) {
  dropNpcVoices(w);
  if (shared.raceReplay?.w === w) shared.raceReplay.close();
  try { w.quests?.dispose(); } catch { /* gone */ }
  try { w.questGame?.dispose(); } catch { /* gone */ }
  try { w.roadbook?.dispose(); } catch { /* gone */ }
  try { w.weather?.dispose(); } catch { /* gone */ }
  try { w.sim.vehicle.world.free(); } catch { /* gone */ }
  // (the cars: their own way — their models are shared through the model cache; the ghost's materials are its own)
  const skip = new Set();
  for (const g of [w.car, w.ghostCar]) g?.traverse(o => skip.add(o));
  w.ghostCar?.traverse(o => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) m.dispose?.(); });
  for (const vis of w.others?.values?.() ?? []) dropCar(vis);
  if (w.carVis) dropCar(w.carVis);
  const seen = new Set(), drop = x => { if (x && !seen.has(x)) { seen.add(x); x.dispose?.(); } };
  w.scene.traverse(o => {
    if (skip.has(o)) return;
    drop(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) { for (const v of Object.values(m)) if (v?.isTexture) drop(v); drop(m); }
  });
  w.scene.clear();
}

// The player's saved place in free roam (the API's /roam/me: where they left off, as play/roam.js would put them back),
// asked for while a real-world region's files load: the world is then built round it straight away, not round the
// region's spawn and travelled from there. Nothing (null) when there's no multiplayer, no account, nothing saved, the
// garage, or no answer in a few seconds — the spawn, as before.
async function savedPlace() {
  const o = multiplayerOptions();
  if (!o || Date.now() - (shared.cameOutAt ?? 0) < 60000) return null;
  const ask = (async () => {
    const A = await accountNow();
    if (!o.player && !A?.me) return null;
    const b = await A.api.get(o.player ? `/roam/me?player=${encodeURIComponent(o.player)}` : '/roam/me');
    return b && !b.garage && b.region && Array.isArray(b.pos) && b.pos.every(Number.isFinite) ? b : null;
  })().catch(() => null);
  return Promise.race([ask, new Promise(r => setTimeout(() => r(null), 4000))]);
}

async function buildWorld(file) {
  // (a baked region of the real world: scenes/map_v3.json?region=<id> — fast travel to its quests)
  const [path, query] = file.split('?'), region = new URLSearchParams(query ?? '').get('region');
  const saved = path.startsWith('scenes/map_v3.json') ? savedPlace() : null;
  // (a generated track: made, or from this browser's cache — track/client.js)
  const trackData = path.startsWith('track:') ? await loadTrack({ code: path.slice(6) }, { onProgress: (step, share) => { shared.info.textContent = `Making the track… ${step} ${Math.round(share * 100)}%`; trackProgress?.(step, share); } }) : null;
  if (trackData) for (const [f, other] of worlds) if (other.trackData && f !== file && other !== active) { worlds.delete(f); disposeWorld(other); }     // (one generated track kept at a time)
  const track = trackData ? trackWorld(trackData) : await (await fetch(path)).json();
  if (track.mapV3) { const L = await bakedRegions(), r = L.find(x => x.id === region) ?? L[0]; if (r) { track.mapV3 = { ...track.mapV3, manifest: r.manifest }; track.name = r.name; } }
  // (a region baked as Map v4 or v5: ?map=v3, v4 or v5 in the address — or localStorage map.version — loads that bake
  // of it instead, kept beside the default for comparing; off by default. Map v3's is the region's own manifest; a
  // named slice baked beside them, ?map=v5-heysen, its own folder's)
  const wantMap = mapWanted();
  if (wantMap && /\/v[45]\/manifest\.json$/.test(track.mapV3?.manifest ?? '')) track.mapV3 = { ...track.mapV3, manifest: track.mapV3.manifest.replace(/\/v[45]\/manifest\.json$/, wantMap === 'v3' ? '/manifest.json' : `/${wantMap}/manifest.json`) };
  // (the baked regions' files are on the tiles address when there is one — docs/DEPLOYMENT.md: everything that
  // streams in finds its files from here)
  if (track.mapV3) track.mapV3 = { ...track.mapV3, manifest: assetUrl(track.mapV3.manifest) };
  if (track.streamed) track.streamed = { ...track.streamed, manifest: assetUrl(track.streamed.manifest) };
  // (the real world: its ground streams in from the baked tiles — testtrack/realWorld.js)
  if (track.streamed) await RW2.prepareTrack(track);
  if (track.mapV3) {
    const b = await saved;
    await MapV3.prepareTrack(track, { startAt: b ? { region: b.region, xz: [b.pos[0], b.pos[2]], heading: b.heading ?? 0 } : null });
    // (started where they left off: free roam then has nothing to move — play/roam.js startedThere)
    if (track._landAt) shared.startedAtSaved = { region: b.region, pos: b.pos };
  }
  const { settings, spec, sockets, glb } = shared;
  const sim = createSimulation(RAPIER, { settings, spec, sockets, track });
  const terrain = terrainOf(track);

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x9cc9f0);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, terrain ? 250 : 150, terrain ? 900 : 450);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 2000);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x556655, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 150 });
  scene.add(sun, sun.target);
  // the sky round the world, and the soft shadows right under the cars (effects/look.js: daylight sets the sky;
  // carShadowsFrame lays the shadows)
  const skyBall = skyDome(THREE), contact = createContactShadows(THREE);
  scene.add(skyBall, contact.mesh);

  // Fixed shapes (same as the colliders)
  const trees = [];
  let trackRoad = null;                             // (not `roadMesh`: that's the function drawing a road, below)
  for (const s of trackShapes(track)) {
    if (s.tree) { trees.push(s.tree); continue; }
    if (s.hidden) continue;                          // (a dressed track's barriers, kerbs, scenery: track/render.js draws them)
    if (s.kind === 'heightfield') { scene.add(terrainMesh(s.terrain, s.colour, track.terrain?.rockColour ?? '#8a7d66')); continue; }
    if (s.kind === 'trimesh') {
      // (a generated track's road: the same arrays as its collider)
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
      if (s.colours) geo.setAttribute('color', new THREE.BufferAttribute(s.colours, 3, true));
      geo.setIndex(new THREE.BufferAttribute(s.indices, 1));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: !!s.colours, color: s.colours ? 0xffffff : 0x404246, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      mesh.receiveShadow = true;
      scene.add(mesh);
      if (trackData) trackRoad = mesh;         // (the weather: wet, darker — track/weather.js)
      continue;
    }
    let geo;
    if (s.kind === 'box') geo = new THREE.BoxGeometry(s.halfExtents[0] * 2, s.halfExtents[1] * 2, s.halfExtents[2] * 2);
    else geo = new THREE.CapsuleGeometry(s.radius, s.halfHeight * 2, 6, 16);
    const mat = s.ground ? groundMaterial(s, !terrain) : new THREE.MeshLambertMaterial({ color: s.colour });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...s.centre);
    mesh.quaternion.set(s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w);
    mesh.receiveShadow = true;
    mesh.castShadow = !s.ground;
    scene.add(mesh);
  }
  const heightAt = (x, z) => terrain ? terrain.heightAt(x, z) : 0;
  for (const road of track.roads || []) {
    scene.add(roadMesh(road, heightAt));
    if (road.startArch && road.startLine) scene.add(startArch(road, heightAt));
  }
  for (const p of track.pads || []) scene.add(padMesh(p, heightAt));
  for (const p of track.paint || []) if (p.type === 'skidpad') scene.add(skidpadMesh(p, heightAt));
  if (trees.length) scene.add(...treeMeshes(trees, track.trees));
  const cones = sim.propDefs.map(p => { const m = coneMesh(p); scene.add(m); return m; });

  // Car
  const carVis = await carVisual();
  scene.add(carVis.group);
  const { group: car, wheelVis, details } = carVis;
  // the centre of mass (with the debug lines, G): an orange ball on the car's axes
  const comMarker = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 10), new THREE.MeshBasicMaterial({ color: '#ff9a1f', depthTest: false }));
  ball.renderOrder = 999;
  const comAxes = new THREE.AxesHelper(0.35);
  comAxes.material.depthTest = false; comAxes.renderOrder = 999;
  comMarker.add(ball, comAxes);
  comMarker.visible = false;
  car.add(comMarker);
  { const d = shared.session.drivable; sim.vehicle.immobilized = d.ok ? null : d.reasons; }

  // Debug lines: suspension rays, spring / grip / drive forces
  const MAX_LINES = 96;
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LINES * 6), 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_LINES * 6), 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
  lines.renderOrder = 10;
  lines.frustumCulled = false;
  scene.add(lines);

  // The effects (effects/: sparks, smoke, steam, dust, debris, skid marks…): marks sit just above whatever
  // is drawn on the ground (roads are drawn a few cm above the terrain); every car's, yours is 0
  const surfaces = track.surfaces ?? {};
  const fx = new EffectsDirector(shared.effectsCfg, { level: shared.G.effects, surfaces, markLift: terrain ? 0.075 : 0.012 });
  const fxDraw = createThreeEffects(fx, { renderer: shared.renderer, scene });
  fx.setCar(0, carEffectsInfo(shared.session, shared.damageBoxes));

  const w = {
    file, name: track.name, track, sim, scene, camera, sun, hemi, skyBall, contact, car, carVis, wheelVis, details, comMarker, cones, lines, surfaces, fx, fxDraw, heightAt, others: new Map(),
    roadLines: (track.roads || []).map(roadLine), rig: createCameraRig(),
    aiDamage: new Map(),                 // AI car id → its own crash damage (garage/carDamage.js)
    recorder: new ReplayRecorder(shared.session.db.sessions.replay),
    fxLog: [],                           // (the effects' events of the last 20 s, by the simulation's time: a crash replay plays them again)
  };
  fx.onEvent(e => {
    if (w.fxReplaying) return;
    const log = w.fxLog, t = w.sim.time;
    log.push({ t, e: structuredClone(e) });
    while (log.length && log[0].t < t - 20) log.shift();
  });
  if (track.streamed) await RW2.attachRealWorld(w, shared, { RAPIER });
  if (trackData) {
    TrackScene.attachTrackWorld(w, trackData, { THREE, RAPIER });
    w.stream.world.add(trackMarkings(THREE, trackData));
    // its TV cameras (track/cameras.js): the race replay's, and a crash replay's here
    w.tvCams = trackData.dress ? tvCameras(trackData) : null;
    const span = trackData.terrain.size;
    w.camera.far = Math.max(2000, span * 1.2); w.camera.updateProjectionMatrix();
    scene.fog.near = 600; scene.fog.far = Math.max(1600, span);
    // dressed (Phase 5 Step 2): kerbs, barriers, the start and pits, scenery (track/renderDress.js); its
    // theme's sky, light and weather; the start lights following the countdown
    if (trackData.dress) {
      w.trackCfg = (await trackConfigs()).tracks;
      // (at the graphics settings' detail: scenery, the crowd, shadows — trackDetailOf)
      dressTrack(w);
      w.roadMesh = trackRoad;
      w.camera.far = Math.max(2000, span * 6); w.camera.updateProjectionMatrix();
      // its time of day and weather: the theme's (an event's own when one starts: applyConditions)
      applyConditions(w, null);
      w.lightsNow = () => {
        const r = routeRun?.state;
        // (a multiplayer race's: the server's countdown)
        if (shared.mpRace?.run?.course) { const l = shared.mpRace.lights(); if (l.red || l.green) return l; }
        if (r?.phase === 'countdown') return startLights({ phase: 'countdown', left: r.count, total: 3 });
        if (r?.phase === 'driving') return startLights({ phase: 'go', since: r.sinceGo ?? 99 });
        // (a track event's countdown: quest/session.js)
        const Q = w.quests?.controller?.session?.state;
        if (Q?.state === 'countdown' && Q.tGo != null) return startLights({ phase: 'countdown', left: Math.max(0, Q.tGo - Q.t), total: Q.config.start.countdown });
        if (Q?.state === 'racing' && Q.tGo != null) return startLights({ phase: 'go', since: Q.t - Q.tGo });
        return startLights();
      };
    }
  }
  // a generated track's events (Phase 5 Step 3): the quests' own play, the course the track's
  if (trackData) {
    const game = w.questGame = questGame(w);
    game.trackCourse = item => shared.trip?.prepared?.event?.id === item.id ? shared.trip.prepared.course : null;
    game.leaveTrack = () => leaveTrack();
    game.showGhost = pose => showGhost(w, pose);
    w.quests = createQuestPlay({ THREE, w, game, autopilot: new URLSearchParams(location.search).has('questBot') });
  }
  if (track.mapV3) {
    shared.savePrefs ??= () => saveSettings(shared.prefs);
    await MapV3.attachRealWorld(w, shared, { RAPIER });
    // the world's published content: quest starts and the rest, in the world and on the maps
    // and its quests (play/questUi.js): the card, starting one, the run, the results
    const game = w.questGame = questGame(w);
    w.quests = createQuestPlay({ THREE, w, game, autopilot: new URLSearchParams(location.search).has('questBot') });
    trackGame(game);
    w.content = createContentLayer({ THREE, RAPIER, sim: w.sim, onGarage: (it, side, building) => garageVisit(w, it, side, building), world: w, carNow: () => { const t = shared.session.stats?.totals; return t ? { className: t.rating?.class ?? null, kw: t.peakPower?.kw ?? 0, kg: t.mass } : null; },
      questCard: (it, el) => { prefetchAround(w, it.location); return w.quests.card(it, el); }, venueCard: (it, el) => shared.trackUi?.venueCard(it, el) ?? false, stateOf: id => w.quests.stateOf(id), busy: () => w.quests.active,
      guide: { set: it => w.quests.setGuide(it), clear: () => w.quests.clearGuide(), to: () => w.quests.guideFor } });
    shared.session.player.on(({ what }) => { if (what === 'quest') w.content?.refresh(); });
    // your own garages (play/homes.js; docs/HOMES.md): built beside their roads for you alone, the My garages panel, building one
    w.homes = (await import('../play/homes.js')).createHomes({ THREE, RAPIER, w, shared, onGarage: (it, side, building) => garageVisit(w, it, side, building), busy: () => w.quests.active || !!shared.mpRace?.racing || document.body.classList.contains('kr-in-race'),
      travel: async (lat, lon, heading) => MapV3.travelTo(w, { lat, lon, heading }), guide: { set: it => w.quests.setGuide(it), clear: () => w.quests.clearGuide(), to: () => w.quests.guideFor } });
    // finding quests: the full map's panel (recommended, filters, regions, routes to them) and the notices
    w.finder = createQuestFinder({ w, game, content: w.content, regions: await bakedRegions(), notices: () => shared.prefs?.questNotices !== false });
    // the ROADBOOK while driving: where the car's been (to the server), the Expedition on screen (play/roadbook.js;
    // docs/ROADBOOK.md) — and kr.roadbook in the console for testing it
    // the weather (play/weather.js; docs/WEATHER.md): changing every few minutes, the same for everyone — the road wet,
    // flooded, white or icy under every car's tyres, the wind on them, the sky, the fog, rain and snow falling
    try { w.weather = await createWorldWeather({ THREE, w, shared }); } catch (e) { console.warn(`No weather: ${e.message}`); }
    w.roadbook = (await import('../play/roadbook.js')).createRoadbookPlay({ THREE, w, carInstanceId: () => shared.session?.testDriving ? null : shared.session?.player?.profile?.currentCar ?? null,
      travel: async (lat, lon, heading) => MapV3.travelTo(w, { lat, lon, heading }),
      quests: () => w.quests, setHours: h => { shared.timeOverride = h; } });
  }
  return w;
}

function loop(now) {
  if (!active) { shared.looping = false; return; }
  requestAnimationFrame(loop);
  // (the frame rate cap — the settings', or power saver's: the screen's frames in between not drawn)
  if (!shared.gfx.due(now)) return;
  frame(active, now);
}

function frame(w, now) {
  // (the frame profiler: each stage's time, the frames' steadiness, what caused a stutter — perf/profiler.js)
  const PF = shared.prof;
  PF.frameStart();
  const frameMs = now - shared.last, seconds = Math.min(Math.max(frameMs / 1000, 0), 0.25);
  shared.last = now;
  // (dynamic resolution: the last frame's time against the target; the profiler's stutters judged against it too)
  if (frameMs > 0 && frameMs < 1000) shared.gfx.frameDone(frameMs, now);
  PF.target = shared.gfx.targetMs;
  shared.fps += ((seconds > 0 ? 1 / seconds : 0) - shared.fps) * 0.05;
  globalThis.__krFps = shared.fps;        // (Phase 6 Step 5: the feedback button sends it with a message — account/status.js)
  // the editor's on: it flies its camera, nothing else moves
  if (editorHooks.active) { editorHooks.frame?.(w, seconds, now); PF.lap('game'); if (!editorHooks.hidden) w.fxDraw.render(w.scene, editorHooks.camera ?? w.camera); PF.lap('render'); PF.frameEnd(); return; }

  // Input (keyboard / gamepad / wheel), and the game's own actions
  const inp = shared.input.poll(), P = shared.prefs, v = w.sim.vehicle;
  // (photo mode: the world holds still and its free camera draws — online, the world carries on underneath: below)
  if (shared.launch?.photo.on && !shared.mp && !shared.mpRace) { for (const act of inp.pressed) if (act === 'photo' || act === 'settings') handleAction(w, act, inp); daylight(w, hoursNow()); shared.launch.drawFrame(w, seconds); PF.lap('render'); PF.frameEnd(); return; }
  // the race replay (after a race): it's what's drawn, and the world waits
  if (shared.raceReplay) { if (raceReplayFrame(w, now, seconds)) { PF.lap('render'); PF.frameEnd(); return; } }
  // a crash replay playing (or due): it's what's drawn, and the world waits
  // (a quest's finish line crossed: no crash shown — a replay a crash just before it had queued is dropped)
  if (shared.replayDue && !shared.replay && w.quests?.over) shared.replayDue = null;
  if (shared.replay || (shared.replayDue && now >= shared.replayDue.at)) { if (replayFrame(w, now, seconds, inp)) { PF.lap('render'); PF.frameEnd(); return; } }
  for (const act of inp.pressed) handleAction(w, act, inp);
  PF.lap('input');
  // the real world: its ground streamed round the car; it waits while the ground ahead is loading
  const rw = w.stream ? rwOf(w).realWorldFrame(w, shared, seconds) : null;
  if (w.content) { const p = v.body.translation(); w.content.frame(seconds, [p.x, p.y, p.z], w.camera); }
  w.homes?.frame(seconds);
  // (the next turn, when the game's giving directions: play/turnHud.js — the routes are in the world frame)
  { const p = v.body.translation(), [x, z] = w.stream ? w.stream.toWorld(p.x, p.z) : [p.x, p.z]; directions.update({ x, z }); }
  waterFrame(w, v, now);
  nitroSound(v.nitro?.active ? 1 + (v.spec.nitro?.power ?? 0) : 0);
  PF.lap('streaming');
  shared.trackUi?.frame(!!w.trackData && shared.trip?.state === 'track', !!w.quests?.active);
  // (a generated track's weather and floodlights)
  if (w.rain) w.rain.update(w.camera, seconds);
  // (the open world's weather: play/weather.js)
  if (w.weather) w.weather.frame(seconds); else weatherIdle();
  if (w.trackData) floodFrame(w);
  if ((w.finder || w.roadbook) && w.stream) { const p = v.body.translation(), [wx, wz] = w.stream.toWorld(p.x, p.z), [lat, lon] = w.stream.projection.toLatLon(wx, wz); w.finder?.frame(seconds, { lat, lon }, !!w.quests?.active); w.roadbook?.frame(seconds, { lat, lon }); }
  if (w.stream) w.sim.vehicle.surfaceAt = w.stream.surfaceAt;
  const paused = shared.panel.open || !!rw?.hold || !!w.quests?.paused || !!shared.photoPaused;   // the settings panel (or a quest's pause menu) pauses the car
  // player settings → the car
  Object.assign(v.aids, P.aids);
  v.mechanical.enabled = (P.damage ?? 'full') === 'full';        // (visual only, off: it drives as new)
  if (w.altitudeOffset !== P.altitude) { w.sim.setAltitudeOffset(P.altitude); w.altitudeOffset = P.altitude; }
  if (v.brakes.bias !== P.brakeBias) v.brakes.setBias(P.brakeBias);
  v.handbrakeClutch = P.handbrakeClutch;
  shared.lastInput = inp;
  // the session's collisions between cars (ghosting: none)
  if (w.sim.collisions !== shared.play.collisions) w.sim.setCollisions(shared.play.collisions);
  // An automated test running here is what's drawn (your car waits); otherwise your car drives, each
  // physics step with the input from its own moment
  const T = shared.tests?.world === w ? shared.tests : null;
  let view = T ? stepTests(T, seconds) : null;
  if (!view && shared.switching) view = w.sim.advance(0, { throttle: 0, brake: 0, steer: 0, handbrake: false, device: inp.device });   // (another car on its way: hold still)
  if (!view) {
    let input = paused ? { throttle: 0, brake: 0, steer: 0, handbrake: false, device: inp.device } : routeRun?.auto ? routeRun.autoInput() : w.quests?.cinematic ? () => w.quests.cinematicInput(w.sim.dt) : shared.mpRace?.cinematic ? () => shared.mpRace.cinematicInput(w.sim.dt) : w.quests?.auto ? () => w.quests.autoInput(w.sim.dt) : shared.mpRace?.auto ? () => shared.mpRace.autoInput(w.sim.dt) : (start, end) => shared.input.stepInput(inp, now + start * 1000, now + end * 1000);
    // (a quest over: the car braked to a stop and held while its results show — play/questUi.js stopInput)
    // (a cinematic just handed over: its AI's input eased into yours — no lurch as the car becomes yours: play/questUi.js)
    if (!paused && w.quests?.handingOver) { const was = input; input = (start, end) => w.quests.handover(typeof was === 'function' ? was(start, end) : was); }
    else if (!paused && shared.mpRace?.handingOver) { const was = input; input = (start, end) => shared.mpRace.handover(typeof was === 'function' ? was(start, end) : was); }
    if (!paused && w.quests?.stopping) { const was = input; input = (start, end) => w.quests.stopInput(typeof was === 'function' ? was(start, end) : was); }
    // (a multiplayer race keeps real time on a computer that draws slowly: the physics catches up to a second a frame)
    const simSeconds = shared.simFrameCap ? Math.min(Math.max((now - (shared.lastSim ?? now)) / 1000, 0), shared.simFrameCap) : seconds;
    shared.lastSim = now;
    PF.lap('game');
    view = w.sim.advance(paused ? 0 : simSeconds, input);
    PF.lap('physics'); PF.add('ai', w.sim.perf.takeAi(), 'physics');
    shared.gearMode = v.drivetrain.mode;
    effectsCars(w, view.current, view.stepsThisFrame * w.sim.dt);     // (simulation time: the effects keep pace with the physics)
    if (view.stepsThisFrame) w.recorder.record(w.sim.time, view.current);
    engineEvents(w, v);
    crashEvents(w, v, now);
    partsEvents(w, v);
    mechanicalEvents(w, v, paused ? 0 : seconds);
  }
  const { previous: a, current: b, alpha, stepsThisFrame } = view, sim = T?.sim ?? w.sim;
  // (the route's clock: the time simulated — a slow frame that couldn't keep up doesn't count extra)
  routeRun?.frame(paused || T ? 0 : stepsThisFrame * w.sim.dt);
  // (a quest's own clock is the physics' ticks: this is its intro, HUD and the like)
  w.quests?.frame(T ? 0 : seconds);
  npcRaceEvents(w);
  pursuitEvents(w);
  PF.lap('game');
  // (a multiplayer race: its run on the server's clock, the others' cars, the screens — play/mpRace.js, mpScreens.js)
  if (shared.mpRace && !T) { shared.mpView = view; shared.mpRace.frame(seconds); shared.mpScreens?.frame(seconds); }
  PF.lap('network');
  // (in a race too: parts shaken loose or torn off go to the others — the race's own connection)
  const RM = !T && shared.mpRace?.racing ? shared.mpRace.drawn : null;
  if (RM) {
    const now = mpAttach(), was = shared.mpRaceParts ?? {};
    for (const [k, st] of Object.entries(now)) if (was[k] !== st) RM.part(k, st);
    for (const k of Object.keys(was)) if (!now[k]) RM.part(k, 'attached');
    shared.mpRaceParts = now;
  }
  // (rubbing on another player's car: a scrape like the physics' own — its sound and sparks; docs/CONTACT.md)
  const rub = !T ? shared.mpRace?.scrape?.() : null;
  if (rub && (!b.scrape || rub.amount > b.scrape.amount)) b.scrape = rub;

  // Draw everything part-way between the last two physics states
  const place = (obj, pa, pb) => {
    obj.position.set(pa.position[0] + (pb.position[0] - pa.position[0]) * alpha, pa.position[1] + (pb.position[1] - pa.position[1]) * alpha, pa.position[2] + (pb.position[2] - pa.position[2]) * alpha);
    obj.quaternion.set(pa.rotation.x, pa.rotation.y, pa.rotation.z, pa.rotation.w)
      .slerp(new THREE.Quaternion(pb.rotation.x, pb.rotation.y, pb.rotation.z, pb.rotation.w), alpha);
  };
  placeCar(w.carVis, a, b, alpha);
  w.cones.forEach((m, i) => place(m, a.props[i], b.props[i]));

  updateCarDetails(w.carVis, a, b, alpha);
  liveGaugesFrame(w.carVis, b);
  if (!T) drawParts(w, b);
  syncParts(w.carVis, b);
  if (!T) updateOtherCars(w, a, b, alpha, seconds);
  PF.lap('game');
  if (shared.mp && !T) mpFrame(w, view, seconds);
  PF.lap('network');
  if (!paused && !T) shared.input.feedback(b, seconds);

  b.bonnetUp = T ? 0 : bonnetUp(b);
  w.rig.update(w.camera, w.car, b, seconds, CAMERAS[shared.camMode], shared.spec.camera, shared.launch?.motion);
  w.quests?.camera(w.camera);                               // (a quest's intro flies its own camera)
  shared.mpRace?.camera(w.camera, seconds);                 // (watching a multiplayer race: any car, any camera)
  const inside = CAMERAS[shared.camMode] === 'cockpit' || CAMERAS[shared.camMode] === 'bonnet', D = w.carVis.details;
  if (D.glass) D.glass.opacity = inside ? 0.1 : D.glass.userData.opacity ?? D.glassOpacity;
  const light = daylight(w, hoursNow());
  PF.lap('game');
  updateEffects(w, light, T ? 0 : stepsThisFrame * w.sim.dt);
  PF.lap('effects');
  shared.flash.update(seconds);
  PF.lap('game');
  const heard = shared.audio ? audioFrame(w, b) : null;
  if (shared.audio) shared.audio.update(b, seconds, heard);
  // (a police pursuit: the light bars, the sirens, its debug overlay)
  w.pursuit?.frame(T ? 0 : seconds, { listener: heard?.listener ?? null });
  shared.audioOverlay?.update(seconds);
  shared.perfOverlay.update();
  PF.lap('audio');
  shared.tacho.draw(b.engine);
  updateDebug(w, b);
  w.sun.position.copy(w.car.position).addScaledVector(w.sunDir, 40); // shadows follow the car
  w.sun.target.position.copy(w.car.position);

  shared.hudTimer -= seconds;
  if (shared.hudTimer <= 0) { shared.hudTimer = 0.1; updateHud(w, b, stepsThisFrame, sim); updateDash(b); }
  shared.graphs.update(now);
  shared.dents.flush();                                     // (denting, at most its budget a frame)
  shared.hintCard.update(seconds);
  carDetailFrame(w, now);
  (shared.memory ??= memoryBudget()).frame(now);
  shared.sceneMeter.step(400);
  // (live reflections: a face of the cube round your car, your car itself left out of it)
  if (shared.liveRefl) { const p = w.car.position; shared.liveRefl.update(w.scene, [p.x, p.y + 0.8, p.z], hide => { w.car.visible = !hide; }); }
  shared.launch?.frame(w, b, seconds);
  PF.lap('game');
  if (!(shared.launch?.photo.on && shared.launch.drawFrame(w, seconds))) shared.gfx.render(w.fxDraw, w.scene, w.camera, { speed: shared.launch?.motion.speedEffects === false ? 0 : Math.abs(v.forwardSpeed()) });
  PF.lap('render');
  shared.fxPanel.update(w, seconds);
  PF.lap('game');
  PF.frameEnd();
}

// ---------- Sessions (physics/race.js), the crash replay (physics/replay.js), hints (garage/hints.js) ----------

// The session the settings ask for: its kind, and the collisions and replay chosen (the kind's own if none)
function sessionFrom(prefs, db) {
  const kind = db.sessions.kinds[prefs.session] ? prefs.session : 'test';
  return createSession(db.sessions, kind, { ...(MODES.includes(prefs.collisions) && { collisions: prefs.collisions }), replay: db.sessions.kinds[kind].replay && prefs.crashReplay !== false });
}
// The HUDs' size (Accessibility: prefs.hudScale): the driving HUD here, the quest HUD its own (play/questUi.js)
function applyHudScale() {
  if (!shared) return;
  const k = shared.prefs.hudScale ?? 1;
  Object.assign(shared.hud.style, { transform: k === 1 ? '' : `scale(${k})`, transformOrigin: 'top left' });
}
// A hint for something that happened on the road (once ever: the save keeps it)
function hint(when) {
  if (shared.prefs.hints === false) return;
  const h = shared.hints.note(when, 'drive');
  if (h) shared.hintCard.show(h.title, h.text);
}
// One frame of the crash replay (or its start, once its wait is up): the cars and torn-off pieces where
// the recording has them, in slow motion, from the replay's camera; your car's dents as they were before
// the crash until it happens. Any key, or a button, skips it. Returns whether it drew the frame
function replayFrame(w, now, seconds, inp) {
  const s = shared, due = s.replayDue;
  if (!s.replay) {
    s.replayDue = null;
    const frames = w.recorder.window(due.time, s.session.db.sessions.replay.before, s.session.db.sessions.replay.after);
    if (frames.length < 4) return false;
    s.replay = { player: new ReplayPlayer(frames, { speed: s.session.db.sessions.replay.speed, at: due.time, focus: due.focus }), before: due.before, crashed: false, world: w,
      // (on a generated track: filmed from its nearest TV camera, zoomed on the car)
      tv: w.tvCams ? nearestCamera(w.tvCams, ...due.focus) : null };
    w.raceRec?.note(due.time, 'crash', { id: 0 });
    w.carVis.setDamage(due.before, s.session.db.damage);
    // (the sparks and bits in the air now are the crash's: gone, to come again as the replay reaches them)
    w.fx.clearAir();
    s.replay.fxT = s.replay.player.t;
    // (and the marks on the road: their clock set back to the moment shown, so those made since aren't there yet)
    s.replay.marks = { time: w.fx.marks.time, simTime: w.sim.time };
    hint('replay');
  }
  const R = s.replay;
  if (R.world !== w || inp.pressed.length) R.player.skip();
  const { a, b, alpha, done } = R.player.step(seconds);
  if (!R.crashed && R.player.afterCrash) { R.crashed = true; w.carVis.setDamage(s.session.damage, s.session.db.damage); }
  if (done) {
    w.fx.marks.time = R.marks.time;
    s.replay = null;
    w.carVis.setDamage(s.session.damage, s.session.db.damage);
    w.rig.reset();
    s.last = now;
    return false;
  }
  // the cars where the recording has them
  const byId = f => new Map(f.cars.map(c => [c.id, c]));
  const A = byId(a), B = byId(b);
  placeCar(w.carVis, A.get(0), B.get(0), alpha);
  updateCarDetails(w.carVis, A.get(0), B.get(0), alpha);
  for (const [id, vis] of w.others) { const ca = A.get(id), cb = B.get(id); if (ca && cb) placeCar(vis, ca, cb, alpha); }
  drawParts(w, { ...B.get(0), debris: b.debris });
  replayEffects(w, R, B);
  const cam = R.player.camera();
  if (R.tv) {
    const c0 = A.get(0), c1 = B.get(0), at = [0, 1, 2].map(k => c0.position[k] + (c1.position[k] - c0.position[k]) * alpha);
    cam.position = [R.tv.x, R.tv.y, R.tv.z]; cam.target = [at[0], at[1] + 0.6, at[2]]; cam.fov = tvZoom(Math.hypot(R.tv.x - at[0], R.tv.y - at[1], R.tv.z - at[2]));
  }
  w.camera.position.fromArray(cam.position);
  w.camera.lookAt(new THREE.Vector3(...cam.target));
  const fov = cam.fov ?? 42;
  if (w.camera.fov !== fov) { w.camera.fov = fov; w.camera.updateProjectionMatrix(); }
  s.dents.flush();
  s.hintCard.update(seconds);
  s.info.innerHTML = `<div class="world">${w.name}</div><div class="test">REPLAY <b>×${s.session.db.sessions.replay.speed}</b> · any key skips</div>`;
  updateEffects(w, daylight(w, hoursNow()), Math.max(0, R.player.t - (R.fxDrawn ?? R.player.t)), R.marks.time - (R.marks.simTime - R.player.t));
  R.fxDrawn = R.player.t;
  s.gfx.render(w.fxDraw, w.scene, w.camera);
  return true;
}
// The effects in a crash replay: each event the effects played (sparks, glass, a part off…) again as the replay
// reaches the moment it happened, where the recording has the cars then; in slow motion with the rest
function replayEffects(w, R, cars) {
  const t = R.player.t;
  for (const [id, c] of cars) w.fx.updateCar(id, c, 0);
  w.fxReplaying = true;
  try { for (const x of w.fxLog) if (x.t > R.fxT && x.t <= t) w.fx.play(structuredClone(x.e)); }
  finally { w.fxReplaying = false; }
  R.fxT = Math.max(R.fxT, t);
}
// The garage: driven to (a garage building in the real world — play/garageBuilding.js) or towed to for a fee
// (data/economy.json tow). Out again, you come out of that building's far side; towed, out of the nearest one.
const inRegion = (w, at) => { const b = w.stream?.manifest?.bbox; return !b || (at.lon >= b[0] && at.lon <= b[2] && at.lat >= b[1] && at.lat <= b[3]); };
function garageVisit(w, it, side, building = null) {
  // (not mid-race online, nor with the editor's camera flying through it)
  if (!hooks.openGarage || active !== w || shared.mpRace?.racing || document.body.classList.contains('kr-in-race') || editorHooks.active) return;
  // (out on the road as it really is beside the way out — the building's fit — else as the item says it runs)
  const out = building?.exit?.(side) ?? garageFrame(it, w.stream.projection).out(side);
  shared.garageExit = { lat: out.lat, lon: out.lon, bearing: out.bearing };
  shared.flash.show(it.name || 'Garage', 'ok', 1.5, it.home ? 'into your garage' : 'into the garage');
  // (arrived: its route off the maps)
  if (w.quests?.guideFor === it.id) w.quests.clearGuide();
  // (one of your own: the garage dressed as you left it — garage/garage.js setHome)
  void import('../garage/garage.js').then(G => { G.setHome(it.homeId ?? null); hooks.openGarage(); });
}
const towFee = () => Math.max(0, shared?.session.db.economy?.tow?.fee ?? 0);
const cash = n => `${shared?.session.db.economy?.currency ?? '$'}${Math.round(n).toLocaleString('en-GB')}`;
// Backspace twice (or the dock's Tow twice, or a wrecked car's results): towed to the garage for the fee — the
// session over (a race back to a test drive), the garage open on the damage report
async function tow(w, { confirmed = false } = {}) {
  const s = shared, ok = s.play.allows('tow');
  if (!ok.ok) { s.flash.show('No tow', 'warn', 1.5, ok.why); return; }
  if (s.towing) return;
  if (!confirmed && performance.now() - s.towArmed > 2500) { s.towArmed = performance.now(); s.flash.show(`Tow to a garage? ${cash(towFee())}`, 'warn', 2.4, 'again to confirm: ends the session, the car to the nearest garage'); return; }
  s.towArmed = 0; s.towing = true;
  try {
    const r = await s.session.player.towCar();
    if (!r.ok) { s.flash.show('No tow', 'warn', 2.5, r.error ?? 'the tow couldn\'t be paid for'); return; }
    if (s.play.race) { s.prefs.session = 'test'; delete s.prefs.collisions; saveSettings(s.prefs); s.play = sessionFrom(s.prefs, s.session.db); }
    for (const c of [...w.sim.cars]) w.sim.removeCar(c.id);
    // (the nearest garage building: out of it when you leave; none near — back on the road where you were)
    const at = w.stream ? (() => { const p = w.sim.vehicle.body.translation(), [wx, wz] = w.stream.toWorld(p.x, p.z), [lat, lon] = w.stream.projection.toLatLon(wx, wz); return { lat, lon }; })() : null;
    let g = at && w.content ? await w.content.nearestGarage(at.lat, at.lon) : null;
    // (one of your own with the tows perk, if it's nearer — docs/HOMES.md)
    const mine = at ? w.homes?.nearestTow(at.lat, at.lon) : null;
    if (mine && (!g || mine.km < g.km)) g = mine;
    await import('../garage/garage.js').then(G => G.setHome(g?.item.homeId ?? null));
    resetCar(w, true);
    w.rig.reset();
    if (g && inRegion(w, g.out)) s.garageExit = { lat: g.out.lat, lon: g.out.lon, bearing: g.out.bearing };
    s.flash.show(`Towed${g ? ` to ${g.item.name}` : ' to the garage'}`, 'ok', 2, `${r.cost ? cash(r.cost) : 'free'} · the damage report is open`);
    if (hooks.toGarage) hooks.toGarage(); else s.flash.show('Towed', 'ok', 2, 'no garage on this page: the car is back at the start');
  } finally { s.towing = false; }
}
// (the dock's Tow: the same, asked twice)
export function towToGarage() { if (active) void tow(active); }

// ---------- Effects (effects/director.js, effects/threeRenderer.js) ----------

// Every car's state into the effects: yours (0) and the AI cars' — tyres, steam, smoke, drips, and the
// scrapes (sparks) worked out from each one's snapshot
function effectsCars(w, b, dt) {
  const fx = w.fx;
  if (fx.level !== shared.G.effects) fx.setQuality(shared.G.effects);
  fx.updateCar(0, b, dt);
  fx.sense(0, b);
  for (const o of b.others ?? []) {
    if (!fx.cars.has(o.id)) fx.setCar(o.id, carEffectsInfo(shared.session, shared.damageBoxes, { paint: AI_PAINT }));
    fx.updateCar(o.id, o, dt);
    fx.sense(o.id, o);
  }
  for (const id of fx.cars.keys()) if (id !== 0 && !b.others?.some(o => o.id === id)) fx.dropCar(id);
}
// The light at this time of day (effects/lighting.js): the sun (or the moon), the sky, the fog — set
// when the time changes; and your car's headlights at night
// A generated track's conditions (Phase 5 Step 4): its time of day and weather — an event's (quest
// conditions), else its theme's — the sky, sun, fog and floodlights (a circuit at night), rain and a wet road,
// and a wet road's grip for every car in the race (data/tracks.json conditions: physics/sim.js setGrip)
// ---------- the graphics settings (Phase 8 Step 2: perf/quality.js, perf/graphics.js; docs/PERFORMANCE.md) ----------
// The settings changed (the panel, the first launch's benchmark, the console): the renderer's (resolution, the cap,
// anti-aliasing, bloom, motion blur), the effects', the sound's, and each world's. Never the physics.
function applyGraphics() {
  const G = shared.G = graphicsOf(shared.prefs.graphics, shared.perfCfg.quality);
  shared.gfx.set(G);
  shared.prof.target = shared.gfx.targetMs;
  audioSystem()?.setFullVoices?.(G.fullEngineSounds);
  // (damage detail: how fine a dentable copy of a mesh is, and the share of the denting's time a frame)
  const Q = shared.perfCfg.quality;
  setDentDetail(Q.damageEdgeM[G.damageDetail]);
  shared.dents.ms = (shared.settings.budget?.dentsMs ?? 2) * Q.damageBudget[G.damageDetail];
  setReflections(G.reflections);
  for (const w of worlds.values()) applyWorldGraphics(w);
}
// The first launch's benchmark (perf/autodetect.js): once the car's on the ground, a few seconds at each preset from
// the top down; the first that keeps its frame rate is kept (and saved). Run again from the settings (manual).
async function detectGraphics(manual) {
  if (shared.detecting) return;
  shared.detecting = true;
  try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (let k = 0; k < 600 && (!active || active.spawning || (active.stream && !active.stream.readyAround?.(...(p => [p.x, p.z])(active.sim.vehicle.body.translation()), 60))); k++) await sleep(250);
    const { detectPreset } = await import('../perf/autodetect.js');
    const Q = shared.perfCfg.quality, P = shared.prof;
    const r = await detectPreset({ cfg: Q, renderer: shared.renderer,
      apply: G => { shared.G = G; shared.gfx.set(G); for (const w of worlds.values()) applyWorldGraphics(w); },
      frames: async seconds => { const c0 = P.count; await sleep(seconds * 1000); return P.recent(Math.max(0, P.count - c0)); },
      say: text => shared.flash.show('Graphics', 'ok', 2, text) });
    shared.prefs.graphics = withPreset(shared.prefs.graphics ?? {}, Q, r.preset);
    saveSettings(shared.prefs);
    applyGraphics();
    shared.graphicsDetected = r;
    shared.flash.show('Graphics', 'ok', 5, `${r.preset[0].toUpperCase()}${r.preset.slice(1)}${manual ? '' : ' — picked for this computer'} · change it in the settings (O)`);
    console.info('graphics: picked', r.preset, '—', r.why, r.tried);
  } catch (e) { console.warn('graphics test:', e); applyGraphics(); }
  finally { shared.detecting = false; }
}
// a generated track's dressing at the settings' detail (data/tracks.json performance.detail's form): the share of
// scenery, trees in full within a share of the render distance, the crowd, the dressing's shadows
function trackDetailOf(G) {
  return { level: G.preset, scenery: G.scenery, treeNear: Math.round(G.renderDistance * 0.23), spectators: G.spectators, shadows: G.shadows !== 'off', shadowMap: G.shadows === 'off' ? 0 : shared.perfCfg.quality.shadowMap[G.shadows] };
}
const detailKey = d => `${d.scenery}|${d.treeNear}|${d.spectators}|${d.shadows}`;
function dressTrack(w) {
  const detail = w.detail = trackDetailOf(shared.G);
  if (w.trackDress && w.dressKey === detailKey(detail)) return;
  w.trackDress?.dispose();
  w.trackDress = dressMeshes(THREE, w.trackData, { spectators: detail.spectators, floodMasts: w.trackCfg.conditions?.floodlit?.masts !== false, detail });
  w.dressKey = detailKey(detail);
  w.stream.world.add(w.trackDress.group);
  if (w.theme) w.trackDress.setNight(!!w.theme.floodlit);
}
// one world: the sun's shadows (and their map's size), a track's dressing, the real world's render distance and scenery
function applyWorldGraphics(w) {
  const G = shared.G, size = G.shadows === 'off' ? 0 : shared.perfCfg.quality.shadowMap[G.shadows];
  w.sun.castShadow = size > 0;
  if (size && w.sun.shadow.mapSize.x !== size) { w.sun.shadow.mapSize.set(size, size); w.sun.shadow.map?.dispose(); w.sun.shadow.map = null; }
  if (w.trackDress) dressTrack(w);
  w.stream?.setGraphics?.({ renderDistance: G.renderDistance, scenery: G.scenery });
  w.fx?.setQuality && w.fx.level !== G.effects && w.fx.setQuality(G.effects);
}
// ---------- the benchmarks on this computer (Settings → Graphics → "Run the benchmarks"; docs/PERFORMANCE.md) ----------
// Nothing kept: a ten-car pile-up in the test centre (the AI cars taken away after), a drive through downtown San
// Francisco on the autopilot (a trial: the session keeps nothing), each measured at the graphics settings as they are
// — the frame rate, the worst 1%, stutters — against the targets of the tier the preset is for; then back where you were
async function runOwnBenchmarks(say = () => {}) {
  if (shared.ownBench?.running) return shared.ownBench;
  const sleep = ms => new Promise(r => setTimeout(r, ms)), back = active?.file, P = shared.prof;
  const tier = tierOfPreset(shared.G.preset), T = shared.perfCfg.tiers[tier].targets, out = [];
  const R = shared.ownBench = { running: true, tier, preset: shared.G.preset, targets: T, scenes: out, at: new Date().toISOString() };
  const ready = file => active && active.file === file && !active.spawning && (!active.stream || active.stream.readyAround?.(...(p => [p.x, p.z])(active.sim.vehicle.body.translation()), 60));
  const go = async file => { if (active?.file !== file) await (hooks.switchTo ? hooks.switchTo(file) : enter(file)); for (let k = 0; k < 600 && !ready(file); k++) await sleep(250); };
  const measure = async (name, seconds) => {
    await sleep(3000); P.reset(); await sleep(seconds * 1000);
    const st = P.stats();
    out.push({ name, fps: st.fps, low1PctFps: st.low1PctFps, stutterShare: st.stutters.share, calls: st.calls, ok: st.fps >= T.fps * 0.95 && st.low1PctFps >= T.low1PctFps && st.stutters.share <= T.stutterShare });
  };
  try {
    say('A ten-car pile-up…');
    await go(TEST_CENTRE);
    await pileup(active, 9, 60);
    await measure('A ten-car pile-up', 15);
    for (const c of [...active.sim.cars]) active.sim.removeCar(c.id);
    say('Downtown on the autopilot…');
    await go('scenes/map_v3.json');
    const w = active, N = await w.questGame.network(), { newRoute, saveCourse } = await import('../route/model.js');
    // (the home region's: Market Street and Powell Street, or O'Connell Street to King William Road — tests/map/realRoutes.ts)
    const WP = { sf: [[37.7936, -122.3955], [37.7880, -122.4075], [37.7765, -122.4170]], adelaide: [[-34.9070, 138.5970], [-34.9140, 138.5988], [-34.9190, 138.5990]] }[regionIdOf(w)] ?? [];
    const saved = saveCourse(N, { ...newRoute(N.region, 'p2p'), waypoints: WP.map(([lat, lon]) => ({ lat, lon })) });
    if (WP.length && saved?.course) {
      await testDriveRoute({ compiled: viewCourse(saved.course, w.stream.projection), item: { course: saved.course }, autopilot: true });
      await measure('Downtown on the autopilot', 20);
      routeRun?.end();
    }
  } catch (e) { R.error = String(e?.message ?? e); console.warn('benchmarks:', e); }
  finally {
    if (back) await go(back).catch(() => {});
    R.running = false;
    R.ok = out.length > 0 && out.every(x => x.ok);
    console.info('benchmarks on this computer:', JSON.stringify(R));
    say(`${R.ok ? 'On target' : 'Below target'} for the ${tier} tier: ${out.map(x => `${x.name.toLowerCase()} ${x.fps.toFixed(0)} fps (worst 1% ${x.low1PctFps.toFixed(0)})`).join(' · ')}`);
  }
  return R;
}

// A quest's card open (where the player may well go next — its start, by fast travel or driving): the map round it
// fetched into the cache meanwhile (map/render/streamer.ts prefetch), so getting there loads from this computer
function prefetchAround(w, loc) {
  if (!w?.stream?.prefetch || !loc || !Number.isFinite(loc.lat)) return;
  const [x, z] = w.stream.projection.toXZ(loc.lat, loc.lon);
  w.stream.prefetch(x, z, 700);
}

// ---------- shaders compiled before they're needed (no stutter the first time something appears) ----------
// An object about to appear (another player's car, an NPC's): its materials compiled now, lit as the world is, while
// it's still hidden — in the background where the browser can (KHR_parallel_shader_compile)
async function precompile(object, w = active) {
  if (!w || !object) return;
  const was = object.visible;
  object.visible = true;
  const p = compileFor(object, w);
  object.visible = was;
  try { await p; } catch { /* drawn when it's drawn */ }
}
// (compiled for where they'll be drawn: through the finishing passes the picture is drawn into a target of its own,
// which takes other versions of the shaders than the screen — no tone mapping, linear colour — so compiled for the
// screen they'd be compiled again at first sight; the versions are settled before compileAsync's first await)
function compileFor(object, w, scene = w.scene) {
  const R = shared.renderer, was = R.getRenderTarget();
  R.setRenderTarget(shared.gfx?.drawsToTarget ? (shared.compileTarget ??= new THREE.WebGLRenderTarget(1, 1)) : null);
  try { return R.compileAsync(object, w.camera, scene); } finally { R.setRenderTarget(was); }
}
// A world once built: what's in it, and what comes later — the one-piece cars (near and far), a window and a lamp
// broken (garage/visual.js crackedMaterial), lit as this world is. (The materials kept: a program goes when the last
// material using it does.)
async function warmShaders(w) {
  if (w.warmed) return;
  w.warmed = true;
  const warm = new THREE.Group(), geo = new THREE.BoxGeometry(0.05, 0.05, 0.05), P = proxyMaterials();
  const mats = [P.body, P.ghost];
  for (const b of shared.session.garage.car.model.breakables ?? []) w.carVis?.nodes.get(b.node)?.traverse(o => { if (o.isMesh && !Array.isArray(o.material)) mats.push(crackedMaterial(o.material, b.kind, o.geometry)); });
  for (const m of mats) warm.add(new THREE.Mesh(geo, m));
  (shared.warmKeep ??= []).push(...mats.slice(2));
  const t0 = performance.now();
  try { await compileFor(w.scene, w, null); await compileFor(warm, w); } catch (e) { console.warn('shaders:', e); }
  w.warmMs = performance.now() - t0;
}

// Other cars' detail (the graphics settings' car detail and detailed cars), four times a second: the nearest few within
// the car detail's distance drawn whole, the rest as one piece (garage/visual.js setDetail) — and every car's shadow
// its one-piece copy's. (A little further to go back to one piece than to come out of it: no flicking at the edge.)
function carDetailFrame(w, now) {
  if (now - (w.detailAt ?? 0) < 250) return;
  w.detailAt = now;
  const G = shared.G, far = shared.perfCfg.quality.carDetailM[G.carDetail] ?? 300, cam = w.camera.position, list = [];
  // (this world's cars only: its NPCs and AI cars, and the other players' drawn in its scene)
  const seen = new Set(), inScene = g => { let o = g; while (o.parent) o = o.parent; return o === w.scene; };
  const add = vis => { if (vis && !seen.has(vis) && vis !== w.carVis && vis.setDetail && inScene(vis.group)) { seen.add(vis); list.push({ vis, d: vis.group.position.distanceTo(cam) }); } };
  for (const vis of w.others.values()) add(vis);
  for (const vis of shared.visuals) add(vis);
  list.sort((a, b) => a.d - b.d);
  // (making a car's one-piece copy takes a few milliseconds: a few each time, nearest first — the rest as they were)
  const t0 = performance.now(), canMake = () => performance.now() - t0 < 3;
  if (w.carVis?.setDetail) w.carVis.setDetail('full', canMake());
  list.forEach(({ vis, d }, i) => vis.setDetail(i < G.detailedCars && d < far * (vis.detail === 'simple' ? 1 : 1.1) ? 'full' : 'simple', canMake()));
}
// what paint and chrome reflect: nothing (matte), the sky, or the surroundings (a cube map round your car)
function setReflections(kind) {
  if (kind === 'live' && !shared.liveRefl) shared.liveRefl = createLiveReflections(THREE, shared.renderer);
  if (kind !== 'live' && shared.liveRefl) { shared.liveRefl.dispose(); shared.liveRefl = null; }
  // (the sky's: as the world on screen has it — made again if its light changed while reflections were off)
  if (kind === 'sky' && active?.skyLook && shared.skyFor !== active.skyLook) { shared.skyRefl.update(active.skyLook); shared.skyFor = active.skyLook; }
  const env = kind === 'off' ? null : kind === 'live' ? shared.liveRefl.texture : shared.skyRefl.texture;
  if (shared.envNow === env) return;
  shared.envNow = env;
  setEnvironment(env);
  for (const v of shared.visuals) v.setEnvironment?.(env);
  for (const w of worlds.values()) { w.carVis?.setEnvironment?.(env); for (const v of w.others.values()) v.setEnvironment?.(env); }
}
function applyConditions(w, cond = null) {
  const D = w.trackData, C = w.trackCfg?.conditions;
  if (!D?.look) return;
  w.theme = themeEnvironment(D.look, { ...(cond ?? {}), conditions: C, closed: D.closed });
  const span = D.terrain?.size ?? 2000;
  w.scene.fog.near = w.theme.fog.near; w.scene.fog.far = Math.max(w.theme.fog.far, w.theme.fog.far < 600 ? 0 : span * 1.5);
  w.hours = null;                          // (the light worked out again: daylight)
  wetRoad(w.roadMesh?.material, w.theme.wet);
  w.trackDress?.setNight(!!w.theme.floodlit);
  if (w.theme.rain) { w.rain?.dispose(); w.rain = createRain(THREE, w.scene, { rate: w.theme.rain }); } else { w.rain?.dispose(); w.rain = null; }
  w.gripScale = w.theme.applyGrip ? w.theme.grip : 1;
  w.sim?.setGrip?.(w.gripScale);
  // the floodlights' pools of light: the few lamps nearest the camera (moved as it goes)
  for (const l of w.floodPools ?? []) l.removeFromParent();
  w.floodPools = w.theme.floodlit && w.trackDress?.lampsAt?.length ? [0, 1, 2, 3].map(() => { const l = new THREE.SpotLight(0xfff1d6, 0, 140, 0.95, 0.6, 1.4); w.scene.add(l, l.target); return l; }) : [];
}
export function trackConditions(cond) { if (active?.trackData) applyConditions(active, cond); }
// the nearest lamps' pools (every half second)
function floodFrame(w) {
  if (!w.floodPools?.length) return;
  const now = performance.now();
  if (now - (w.floodAt ?? 0) < 500) return;
  w.floodAt = now;
  const c = w.camera.position, lamps = w.trackDress.lampsAt.map(p => [p, (p[0] - c.x) ** 2 + (p[2] - c.z) ** 2]).sort((a, b) => a[1] - b[1]);
  w.floodPools.forEach((l, k) => { const L = lamps[k]?.[0]; if (!L) { l.intensity = 0; return; } l.position.set(L[0], L[1], L[2]); l.target.position.set(L[0], L[1] - 20, L[2]); l.intensity = 2600 * (w.light?.night ?? 1); });
}

// the hour the world's lit for: an Expedition's while one's under way (shared.timeOverride — play/roadbook.js), else the
// player's own (the settings)
const hoursNow = () => shared?.timeOverride ?? shared?.prefs?.timeOfDay ?? 13;

function daylight(w, hours) {
  // (a dressed track: its theme's time of day and weather — track/renderDress.js themeEnvironment)
  if (w.theme) hours = w.theme.hours;
  // (the open world's weather: its cloud, snow on the ground, lightning — play/weather.js)
  const WL = !w.theme ? w.weather?.look ?? null : null;
  if (w.hours !== hours || (WL && w.wxKey !== WL.key)) {
    w.hours = hours; w.wxKey = WL?.key;
    const L = w.light = lightAt(hours);
    w.sunDir = new THREE.Vector3(...L.key.dir);
    const srgb = THREE.SRGBColorSpace;            // (lighting.js's colours are as they look on screen)
    w.sun.color.setRGB(...L.key.colour, srgb); w.sun.intensity = L.key.intensity;
    w.hemi.color.setRGB(...L.ambient.sky, srgb); w.hemi.groundColor.setRGB(...L.ambient.ground, srgb); w.hemi.intensity = L.ambient.intensity;
    w.scene.background.setRGB(...L.background, srgb); w.scene.fog.color.setRGB(...L.fog, srgb);
    if (w.theme) {
      const T = w.theme, day = 1 - L.night, sky = new THREE.Color(T.sky), hz = new THREE.Color(T.horizon), grey = new THREE.Color('#9ea4aa').multiplyScalar(0.1 + 0.9 * day);   // (cloud by night: dark)
      w.scene.background.lerp(sky, 0.65 * day).lerp(grey, T.grey); w.scene.fog.color.lerp(hz, 0.65 * day).lerp(grey, T.grey);
      w.sun.intensity *= T.sunScale; w.sun.color.lerp(new THREE.Color(T.sun.colour), 0.4);
      // (dawn and dusk: warmer — the sun and the sky's edge toward gold)
      if (T.warm) { const gold = new THREE.Color('#ffae5e'); w.sun.color.lerp(gold, T.warm * 0.6); w.scene.fog.color.lerp(gold, T.warm * 0.35 * day); w.scene.background.lerp(new THREE.Color('#f0a070'), T.warm * 0.25 * day); }
      // (a floodlit circuit after dark: the lights' own — a cool ambient, a key from above)
      if (T.floodlit && L.night > 0.3) {
        const F = T.floodlit;
        w.hemi.color.set(F.ambient); w.hemi.groundColor.set('#40444c'); w.hemi.intensity = F.ambientIntensity * L.night + w.hemi.intensity * (1 - L.night);
        w.sun.color.set(F.key); w.sun.intensity = F.keyIntensity; w.sunDir = new THREE.Vector3(0.25, 1, 0.15).normalize();
      }
    }
    // (cloud: the sun dimmer, the sky toward grey — dark grey by night; snow on the ground: more light thrown up off it;
    // a lightning flash: everything lit white for a moment)
    let wxTheme = null;
    if (WL) {
      const day = 1 - L.night, grey = 0.85 * WL.cloud, dull = new THREE.Color('#9aa1a8').multiplyScalar(0.1 + 0.9 * day);
      w.sun.intensity *= 1 - 0.8 * WL.cloud;
      w.hemi.intensity *= 1 - 0.2 * WL.cloud;
      w.scene.background.lerp(dull, grey); w.scene.fog.color.lerp(dull, grey);
      if (WL.snowCover) { w.hemi.groundColor.lerp(new THREE.Color('#e8eef4'), 0.6 * WL.snowCover); w.hemi.intensity *= 1 + 0.25 * WL.snowCover; }
      if (WL.flash) { w.hemi.intensity += 2.5 * WL.flash; w.hemi.color.lerp(new THREE.Color('#dfe6ff'), WL.flash); w.scene.background.lerp(new THREE.Color('#c9d2ea'), 0.6 * WL.flash); }
      if (WL.cloud > 0.15) wxTheme = { grey, sunScale: 1 - 0.8 * WL.cloud };
    }
    // the sky round the world (effects/look.js), and the haze the world's edge fades into: its horizon
    w.skyLook = skyLookOf(L, { sky: w.scene.background, fog: w.scene.fog.color, sunColour: w.sun.color, sunDir: w.sunDir, theme: w.theme ?? wxTheme, floodlit: !!(w.theme?.floodlit && L.night > 0.3) });
    setSky(w.skyBall, w.skyLook);
    w.scene.fog.color.copy(w.skyLook.horizon); w.scene.background.copy(w.skyLook.horizon);
  }
  const lamps = w.carVis.headlights;
  // (and on in the gloom: thick cloud, fog, snow — play/weather.js)
  const gloom = !w.theme && w.weather?.look ? Math.max(w.weather.look.fog, w.weather.look.cloud > 0.85 ? 0.6 : 0) : 0;
  if (lamps) for (const l of lamps) l.intensity = Math.max(w.light.night, gloom) * 60;
  // (what the cars reflect: this world's sky — made again only when it's changed, and not with reflections off)
  if (w === active && shared.skyFor !== w.skyLook && shared.G.reflections === 'sky') setReflections('sky');
  carShadowsFrame(w);
  return w.light;
}
// The sky for a light (effects/look.js): the zenith a deeper blue than the sky's colour, the horizon the fog's (a plain
// world's paler than its sky: haze), the sun's disc and glow where its light comes from (the moon's, faint, at night;
// none under a floodlit circuit's lights or thick cloud)
const ZENITH = new THREE.Color(0.5, 0.7, 0.98), WHITE = new THREE.Color(1, 1, 1), GROUND = new THREE.Color('#4a4743');
function skyLookOf(L, { sky = null, fog = null, sunColour = null, sunDir = null, theme = null, floodlit = false } = {}) {
  const srgb = THREE.SRGBColorSpace, day = 1 - L.night, grey = theme?.grey ?? 0;
  sky ??= new THREE.Color().setRGB(...L.background, srgb); fog ??= new THREE.Color().setRGB(...L.fog, srgb);
  const horizon = fog.clone();
  if (!theme) horizon.lerp(WHITE, 0.3 * day);
  const zenith = sky.clone().multiply(ZENITH).lerp(sky, grey);
  const ground = GROUND.clone().multiplyScalar(0.08 + 0.92 * day).lerp(horizon, 0.15);
  const sun = floodlit ? 0 : 16 * L.key.intensity * (1 - grey) * (theme?.sunScale ?? 1);
  return skyLook({ zenith, horizon, ground, sunDir: sunDir?.clone() ?? new THREE.Vector3(...L.key.dir), sunColour: sunColour?.clone() ?? new THREE.Color().setRGB(...L.key.colour, srgb), sun, glow: floodlit ? 0 : day * (1 - grey) });
}
// the soft shadows under this world's cars: yours, the NPCs' and AI cars', the other players' drawn here — darker
// without the sun's shadows (they're all there is under a car then)
function carShadowsFrame(w) {
  const list = w.shadowCars ??= [], inScene = g => { let o = g; while (o.parent) o = o.parent; return o === w.scene; };
  list.length = 0;
  if (w.carVis) list.push(w.carVis);
  for (const vis of w.others.values()) list.push(vis);
  for (const vis of shared.visuals) if (!list.includes(vis) && inScene(vis.group)) list.push(vis);
  w.contact.update(list, shared.G.shadows === 'off' ? 0.8 : 0.6);
}
// Move the effects on and get them ready to draw (seen from the camera, in the world's wind)
// (marksTime: the marks' clock, set — a crash replay's moment)
function updateEffects(w, light, dt, marksTime = null) {
  w.fx.setViewer(w.camera.position.toArray());
  w.fx.setWind(w.weatherWind ?? w.track.wind ?? null);
  w.fx.update(dt);
  if (marksTime != null) w.fx.marks.time = marksTime;
  w.fxDraw.update(light, dt);
}
// The lit road ahead of your car at night: two headlights (lamps: the model's front lights, if it says
// where they are)
function addHeadlights(vis) {
  const boxes = shared.damageBoxes, front = Object.entries(boxes).filter(([n, b]) => /light|lamp/i.test(n) && !/tail|rear/i.test(n) && (b.min[2] + b.max[2]) > 0);
  const at = front.length ? front.map(([, b]) => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]) : [[0.6, 0.65, 2], [-0.6, 0.65, 2]];
  vis.headlights = at.slice(0, 2).map(p => {
    const l = new THREE.SpotLight(0xfff2dc, 0, 60, 0.5, 0.45, 1.2);
    l.position.fromArray(p);
    l.target.position.set(p[0], p[1] - 1.2, p[2] + 12);
    vis.group.add(l, l.target);
    return l;
  });
}

// ---------- Automated tests (physics/testSuite.js) in the test centre ----------

// Run tests (ids) in the test centre, switching to it if need be. watch: in real time (× speed) so you
// can follow the car; otherwise as fast as the frame allows (still drawn, in fast-forward).
async function runTests(ids, { watch = false, speed = 1 } = {}) {
  if (shared.tests) return;
  if (active?.file !== TEST_CENTRE) {
    if (hooks.switchTo) await hooks.switchTo(TEST_CENTRE); else await enter(TEST_CENTRE);
  }
  const w = worlds.get(TEST_CENTRE);
  if (!w || active !== w) return;
  shared.tests = { world: w, queue: [...ids], watch, speed, run: null, sim: null, clock: 0, lastPanel: 0, ctx: { RAPIER, settings: shared.settings, spec: shared.spec, sockets: shared.sockets, track: w.track, pace: shared.targets?.pace } };
}

// One frame of the running test: take its physics steps, record its telemetry, and hand back the two
// states to draw (null once every test is done)
function stepTests(T, seconds) {
  const dt = 1 / shared.settings.stepHz;
  if (T.stopped && T.run) { T.run = null; T.detach?.(); T.sim = null; }
  if (!T.run) {
    const id = T.queue.shift();
    if (!id) { finishTests(); return null; }
    T.run = createRun(T.ctx, id);
    T.acc = 0;
    T.clock = 0;
    shared.testTelemetry.clear();
    shared.testTelemetry.label = TESTS.find(t => t.id === id).name;
    shared.graphs.select('test');
  }
  const run = T.run;
  // the test starts a new simulation for each run (the slalom makes several): follow it
  const follow = () => {
    if (run.sim === T.sim || !run.sim) return;
    T.detach?.();
    T.sim = run.sim;
    shared.testTelemetry.lastVel = null;
    T.detach = T.sim.onStep(s => { T.clock += s.dt; shared.testTelemetry.record(s.vehicle, T.clock, s.dt); });
    T.prev = T.cur = T.sim.snapshot();
    T.world.rig.reset();
  };
  let steps = Infinity, n = 0;
  const t0 = performance.now();
  if (T.watch) { T.acc += seconds * T.speed; steps = Math.min(Math.floor(T.acc / dt), 64); T.acc -= steps * dt; }
  while (n < steps && !run.done) {
    follow();
    if (T.watch && n === steps - 1 && T.sim) T.prev = T.sim.snapshot();
    run.next(1);
    n++;
    if (!T.watch && performance.now() - t0 > 14) break;      // flat out, but keep the page drawing
  }
  follow();
  if (T.sim && n) { T.cur = T.sim.snapshot(); if (!T.watch) T.prev = T.cur; }
  const test = TESTS.find(t => t.id === run.id);
  T.status = `${test.name}${run.status ? ' · ' + run.status : ''}`;
  if (run.done) {
    const r = evaluate([run.result], shared.targets)[0];
    shared.results[run.id] = { last: r, prev: shared.results[run.id]?.last ?? null };
    try { localStorage.setItem(RESULTS, JSON.stringify(shared.results)); } catch { /* not kept */ }
    T.detach?.();
    T.run = null;
    T.sim = null;
  }
  if (performance.now() - T.lastPanel > 200 || run.done) {
    T.lastPanel = performance.now();
    shared.tuning.setTests({ results: shared.results, running: { name: test.name, status: run.status, progress: run.progress } });
  }
  return T.cur ? { previous: T.prev, current: T.cur, alpha: T.watch ? T.acc / dt : 1, stepsThisFrame: n } : null;
}

function finishTests() {
  const T = shared.tests;
  shared.tests = null;
  T.detach?.();
  T.world.rig.reset();
  shared.tuning.setTests({ results: shared.results, running: null });
}

// The car spec was edited in the tuning panel (path: what changed, null: all of it)
function retuned(path) {
  const s = shared, P = s.prefs, spec = s.spec, all = path === null;
  for (const w of worlds.values()) w.sim.retune();
  // the settings that the player also has in the settings panel (O) follow the spec
  if (all || path === 'brakes.bias') P.brakeBias = spec.brakes.bias;
  if (all || path === 'brakes.handbrake.disengageClutch') P.handbrakeClutch = spec.brakes.handbrake.disengageClutch;
  for (const [k, id] of [['abs', 'abs'], ['tractionControl', 'tc'], ['stability', 'esc'], ['countersteer', 'countersteer'], ['steering', 'steering'], ['drift', 'drift'], ['revProtection', 'revProtection']])
    if ((all || path === `assists.${k}.enabled`) && spec.assists[k]) P.aids[id] = spec.assists[k].enabled;
  if (all || path === 'assists.tractionControl.strength') P.aids.tcStrength = spec.assists.tractionControl.strength;
  if (all || path === 'gearbox.mode') { s.gearMode = spec.gearbox.mode; for (const w of worlds.values()) w.sim.vehicle.drivetrain.mode = s.gearMode; }
  saveSettings(P);
}

function updateDebug(w, s) {
  w.lines.visible = shared.debug;
  w.comMarker.visible = shared.debug;
  if (!shared.debug) return;
  w.comMarker.position.fromArray(shared.spec.centreOfMass);
  const pos = w.lines.geometry.attributes.position.array, col = w.lines.geometry.attributes.color.array;
  let n = 0;
  const line = (p, q, rgb) => { pos.set(p, n * 6); pos.set(q, n * 6 + 3); col.set(rgb, n * 6); col.set(rgb, n * 6 + 3); n++; };
  const along = (p, dir, len) => [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len];
  const { restLength } = shared.spec.suspension, radius = shared.spec.wheels.radius, down = s.up.map(v => -v);
  const q = new THREE.Quaternion(s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w);
  for (const wh of s.wheels) {
    if (!wh.origin) continue;
    line(wh.origin, along(wh.origin, down, restLength + radius), wh.grounded ? [0.2, 1, 0.3] : [1, 0.25, 0.2]); // ray
    if (!wh.grounded) continue;
    line(wh.contact, along(wh.contact, s.up, wh.load * FORCE_LINE_M_PER_N), [1, 0.6, 0.1]);                  // spring + damper
    const heading = new THREE.Vector3(Math.sin(wh.steerAngle), 0, Math.cos(wh.steerAngle)).applyQuaternion(q);
    line(wh.contact, along(wh.contact, heading.toArray(), 0.7), [0.9, 0.9, 0.9]);                            // where the wheel points
    // Tyre force arrow, green → yellow → red as the tyre runs out of grip
    const len = Math.hypot(...wh.force) * FORCE_LINE_M_PER_N;
    if (len < 0.02) continue;
    const g = wh.gripUsed, rgb = g < 0.7 ? [0.3, 1, 0.4] : g < 1 ? [1, 1 - (g - 0.7) / 0.3 * 0.7, 0.2] : [1, 0.2, 0.2];
    const dir = wh.force.map(v => v / (len / FORCE_LINE_M_PER_N)), tip = along(wh.contact, dir, len);
    const side = new THREE.Vector3(...dir).cross(new THREE.Vector3(...s.up)).normalize().toArray(), head = Math.min(0.25, len * 0.35);
    line(wh.contact, tip, rgb);
    line(tip, along(along(tip, dir, -head), side, head * 0.5), rgb);
    line(tip, along(along(tip, dir, -head), side, -head * 0.5), rgb);
  }
  // aero: drag (orange) at the centre of mass, lift (red, up) / downforce (blue, down) at the front,
  // rear and any parts (purple)
  for (const ar of s.aero.arrows) {
    const len = Math.hypot(...ar.force) * AERO_LINE_M_PER_N;
    if (len < 0.03) continue;
    const dir = ar.force.map(v => v * AERO_LINE_M_PER_N / len), tip = along(ar.point, dir, len);
    const up = ar.kind !== 'drag' && dot3(ar.force, s.up) > 0;
    const rgb = ar.kind === 'drag' ? [1, 0.55, 0.1] : ar.kind === 'part' ? [0.75, 0.4, 1] : up ? [1, 0.3, 0.3] : [0.3, 0.6, 1];
    const side = new THREE.Vector3(...dir).cross(new THREE.Vector3(...(ar.kind === 'drag' ? s.up : [1, 0, 0]))).normalize().toArray(), head = Math.min(0.3, len * 0.3);
    line(ar.point, tip, rgb);
    line(tip, along(along(tip, dir, -head), side, head * 0.5), rgb);
    line(tip, along(along(tip, dir, -head), side, -head * 0.5), rgb);
  }
  w.lines.geometry.setDrawRange(0, n * 2);
  w.lines.geometry.attributes.position.needsUpdate = true;
  w.lines.geometry.attributes.color.needsUpdate = true;
}

// ---------- Crashes (physics/impacts.js, garage/damage.js) ----------

// What the cars hit this frame: your car's damage (session.crash writes it to the car, and the drawing
// follows through onLook), the sound, the camera's jolt, and a marker in the damage view; an AI car's
// its own (garage/carDamage.js) — a hit between two cars damages both, by the session's collisions — and
// a big one of yours is replayed. now: the frame's time (ms)
function crashEvents(w, v, now) {
  const s = shared, mode = s.prefs.damage ?? 'full', rules = s.session.db.damage;
  // (and another player's car's: the hit the race server agreed — its damage, scaled by the race's collision mode;
  // its sparks and sound played as it happened, play/mpRace.js contactEffect)
  const impacts = [...v.sensor.take(), ...(s.contactHits?.splice(0) ?? [])];
  // (the AI cars' own hits: their damage, their sparks, bits and dust — each car's drawing given its
  // dents once a frame, however many hits)
  const looks = new Set();
  for (const c of w.sim.cars) for (const impact of c.vehicle.sensor.take()) {
    const cd = w.aiDamage.get(c.id), scale = s.play.scale(impact), r = cd && mode !== 'off' && scale > 0 ? cd.hit(impact, { scale }).result : null;
    if (r && (r.dents.length || r.broken.length)) looks.add(c.id);
    w.fx.play(w.fx.impactEvent(c.id, impact, r, groundUnder(c.vehicle)));
  }
  for (const id of looks) w.others.get(id)?.setDamage(w.aiDamage.get(id).view3d, rules);
  if (!impacts.length) return;
  // (a quest's finish line crossed — or the quest out — until its results are closed: your car takes no damage at all,
  // whatever it hits: no dents, nothing broken or torn off, no crash replay; the owner's call, 2026-10-16)
  if (w.quests?.over) return;
  const C = rules.classes;
  for (const impact of impacts) {
    w.quests?.noteHit(impact.strength);                     // (a quest: a drift's wall hit, the cargo's damage)
    const brokenBefore = new Set(s.session.damage.shell?.broken ?? []), before = s.session.damage;
    const { result, saved } = s.session.crash(impact, { mode, boxes: s.damageBoxes, scale: impact.agreedScale ?? s.play.scale(impact) });
    (s.mp ?? s.mpRace?.drawn)?.crash(result, s.session.garage.build);   // (the others see your dents — in a race too: play/multiplayer.js)
    if (impact.strength > 5) s.audio?.env.cheer('crash', Math.min(1, impact.strength / 20));
    // a big crash: replayed (after a moment, to see what happened next) — from your car's place then
    const R = s.session.db.sessions.replay;
    if (s.play.replay && !s.tests && !s.replay && !s.replayDue && result.strength >= R.threshold && now - (s.lastReplay ?? -Infinity) > R.cooldown * 1000) {
      const p = v.body.translation();
      s.replayDue = { at: now + R.wait * 1000, time: w.sim.time, focus: [p.x, p.y, p.z], before };
      s.lastReplay = now;
    }
    // the first damage, a part hanging off, something bent: a hint, once ever
    for (const e of hintEvents(result, mode)) hint(e);
    saved.then(() => { if (!drivability(s.session.garage.car, ownedBySocket(s.session.db, s.session.player.profile, s.session.player.profile.currentCar), rules).ok) hint('undrivable'); });
    const [lo, hi] = result.class === 'tap' ? [C.tap, C.crunch] : result.class === 'crunch' ? [C.crunch, C.crash] : [C.crash, C.crash * 2.2];
    if (!impact.quiet) s.audio?.crash.impact(result.class, impact.sound ?? impact.material, (result.strength - lo) / (hi - lo));
    for (const b of result.broken) if (!brokenBefore.has(b)) { if (/glass/.test(b)) s.audio?.crash.glass(); else s.audio?.crash.light(); }
    // the effects: sparks off metal, bits of what was hit, dust on loose ground, glass shards
    if (!impact.quiet) w.fx.play(w.fx.impactEvent(0, impact, result, groundUnder(v)));
    for (const e of w.fx.breakEvents(0, result.broken, brokenBefore, s.damageBoxes)) w.fx.play(e);
    w.rig.shake((result.class === 'tap' ? 0.05 : Math.min(1, result.strength / 14)) * (shared.launch?.motion.cameraShake ?? 1));
    shared.launch?.crash(result.strength);
    s.lastCrash = { ...result, at: performance.now() };
    impactMarker(w, result);
    saved.then(r => { if (r && !r.ok) console.warn(`The crash damage wasn't saved: ${r.error}`); });
  }
}
// (the surface under a car: its first wheel on the ground's)
function groundUnder(v) { return v.wheels.find(x => x.grounded && x.surface)?.surface?.name ?? null; }
// every fitted part's condition, and the body shell's (for the damage view)
function conditionsNow() {
  const sn = shared.session, parts = sn.garage.state.parts, sockets = {};
  for (const [socket, id] of Object.entries(sn.garage.build.sockets)) if (id) sockets[socket] = parts[id]?.condition ?? 100;
  return { shell: sn.damage.shell?.condition ?? 100, sockets };
}
// the damage view (U): parts coloured by condition, the hits marked
function setDamageView(on) {
  const s = shared;
  s.damageView = on;
  for (const v of s.visuals) if (!v.fixedPaint) v.showCondition(on ? conditionsNow() : null);
  for (const w of worlds.values()) for (const m of w.markers ?? []) m.visible = on;
}
// A marker where a hit landed (on the car, car frame): a ball coloured by how hard, and its strength;
// the last dozen, each for half a minute
function impactMarker(w, r) {
  const colour = { tap: '#5ec8ff', crunch: '#ffcc33', crash: '#ff4d3d' }[r.class], g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.04 + Math.min(0.1, r.strength / 150), 12, 8), new THREE.MeshBasicMaterial({ color: colour, depthTest: false })));
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  canvas.width = 512; canvas.height = 64;
  ctx.font = '600 30px system-ui, sans-serif';
  const text = `${r.strength.toFixed(1)} m/s ${r.class} · ${r.hit?.name ?? ''}`, width = Math.min(512, ctx.measureText(text).width + 20);
  ctx.fillStyle = 'rgba(12,16,22,0.8)'; ctx.fillRect(0, 10, width, 44); ctx.fillStyle = colour; ctx.fillText(text, 10, 43);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  label.center.set(0, 0.5); label.scale.set(0.8, 0.1, 1); label.position.set(0.08, 0.1, 0);
  g.add(label);
  g.traverse(o => { o.renderOrder = 999; });
  g.position.fromArray(r.point);
  g.visible = shared.damageView;
  w.carVis.group.add(g);
  (w.markers ??= []).push(g);
  const drop = m => { m.removeFromParent(); m.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); w.markers = w.markers.filter(x => x !== m); };
  while (w.markers.length > 12) drop(w.markers[0]);
  setTimeout(() => { if (w.markers.includes(g)) drop(g); }, 30000);
}
// The crash test: into the test centre's wall, metal barrier or along the guardrail at kmh (scenes/
// test_centre.json tests.crash; physics/crashTest.js): the car put down just short of it, going at that
// speed, coasting in — front first, reversing in (rear) or sliding in side-on (side), angleDeg off square
async function crashTest(kmh = 60, target = 'wall', side = 'front', angleDeg = 0) {
  if (shared.tests) return;
  if (active?.file !== TEST_CENTRE) { if (hooks.switchTo) await hooks.switchTo(TEST_CENTRE); else await enter(TEST_CENTRE); }
  const w = worlds.get(TEST_CENTRE);
  if (!w?.track.tests.crash?.[target]) { console.warn(`No crash test target "${target}": wall, barrier or guardrail.`); return; }
  shared.session.attach.reattachAll('crash test');
  placeForCrash(w.sim, kmh, target, { side, angleDeg });
  w.rig.reset();
  shared.flash.show(`Crash test: ${kmh} km/h`, 'warn', 1.2, target === 'guardrail' ? 'along the guardrail (steer right to keep it on)' : `${{ front: 'front first', rear: 'reversing', side: 'side-on' }[side] ?? side}${angleDeg ? ` at ${angleDeg}°` : ''} into the ${target === 'wall' ? 'concrete wall' : 'metal barrier'}`);
}

// ---------- Loose and torn-off parts (garage/detach.js, physics/looseParts.js) ----------

// The physics and the drawing follow the session's states (loose, torn off, back on); a part that pulls
// too hard on its fixings tears off; bits on the road clatter
function partsEvents(w, v) {
  const s = shared, mode = s.prefs.damage ?? 'full';
  for (const e of v.parts.take()) s.session.attach.set(e.socket, 'detached', { mode, reason: `pulled off (${Math.round(e.load)} N)` });
  syncLoose(w, v);
  for (const e of w.sim.debris.take()) s.audio?.crash.clatter(e.strength);
}
function syncLoose(w, v) {
  const s = shared, sn = s.session, states = sn.attach.states, car = sn.garage.car, pieces = (w.pieces ??= new Map());   // socket → { id, object }
  // (every part something has off the car: the session, the physics, the pieces, the drawing)
  const wheels = new Map(CORNERS.map(k => [car.model.sockets[k], k]));
  for (const socket of new Set([...Object.keys(states), ...v.parts.parts.keys(), ...pieces.keys(), ...w.carVis.offCar.keys()])) {
    if (wheels.has(socket)) continue;                          // (wheels: below)
    const want = states[socket]?.state ?? 'attached', have = pieces.has(socket) ? 'detached' : v.parts.has(socket) ? 'loose' : 'attached';
    if (want === 'attached') {
      if (have !== 'attached' || w.carVis.partState(socket) !== 'attached') { v.parts.reattach(socket); pieces.get(socket)?.object?.removeFromParent(); pieces.delete(socket); w.carVis.reattachPart(socket); }
      continue;
    }
    if (want === have) continue;
    const id = sn.garage.build.sockets[socket], part = id && sn.db.parts[sn.garage.state.parts[id]?.partId], sdef = car.sockets.find(x => x.name === socket);
    if (!part || !sdef) continue;
    const def = bodyDef(part, sdef, sn.db.parts, Math.random, car.id);
    if (want === 'loose') { if (v.parts.loosen(socket, def)) w.carVis.loosenPart(socket); continue; }
    const pieceId = v.parts.detach(socket, def, w.sim.time, socket), object = w.carVis.detachPart(socket);
    if (object) {
      // (where it was on the car, drawn, until the next snapshot has its body)
      object.matrixAutoUpdate = false; w.scene.add(object);
      w.carVis.group.updateMatrixWorld(true);
      w.carVis.pieceMatrix(socket, w.carVis.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(...sdef.position)), object.matrix);
    }
    pieces.set(socket, { id: pieceId, object });
    s.audio?.crash.tear();
    w.fx.play({ type: 'partOff', car: 0, socket, point: sdef.position });
  }
  // wheels torn off (garage/mechanical.js): the wheel's pivot off the car, a rolling cylinder in the world
  for (const [socket, k] of wheels) {
    const want = states[socket]?.state === 'detached', piece = pieces.get(socket);
    if (!want) {
      if (piece || w.carVis.wheelOff(k)) { v.parts.reattach(socket); piece?.object?.removeFromParent(); pieces.delete(socket); w.carVis.reattachWheel(k); }
      continue;
    }
    if (piece) continue;
    const wh = v.wheels.find(x => x.name === k), centre = [wh.socket[0], wh.socket[1] - wh.length, wh.socket[2]];
    const here = car.sockets.filter(x => (x.node ?? x.name) === socket).map(x => sn.db.parts[sn.garage.state.parts[sn.garage.build.sockets[x.name]]?.partId]).filter(Boolean);
    const id = v.parts.detach(socket, wheelDef(here, { centre, radius: wh.radius ?? s.spec.wheels.radius, spin: wh.omega }), w.sim.time, socket), off = w.carVis.detachWheel(k);
    if (off) { w.scene.add(off.object); off.object.matrix.copy(w.carVis.group.matrixWorld).multiply(off.inCar); }
    pieces.set(socket, { id, object: off?.object ?? null, inCar: off?.inCar ?? null, offset: off ? new THREE.Matrix4().makeTranslation(-centre[0], -centre[1], -centre[2]).multiply(off.inCar) : null });
    s.audio?.crash.tear();
    w.fx.play({ type: 'partOff', car: 0, socket, point: centre });
    s.flash.news({ type: 'wheelOff', wheel: k });
  }
}
// where the loose parts hang and the torn-off pieces lie now
const poseMatrix = (p, q) => new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1));
// (a crash replay's frames from before a part came loose or off have it as it was then: on the car)
function drawParts(w, b) {
  const loose = new Set((b.looseParts ?? []).map(p => p.socket));
  if (b.looseParts?.length) {
    const inv = poseMatrix(b.position, b.rotation).invert();
    for (const p of b.looseParts) w.carVis.setPartPose(p.socket, inv.clone().multiply(poseMatrix(p.position, p.rotation)));
  }
  // (loose now, not in this snapshot: where it sits on the car)
  for (const [socket, x] of w.carVis.offCar) {
    if (x.state !== 'loose' || loose.has(socket)) continue;
    const at = shared.session.garage.car.sockets.find(s => s.name === socket)?.position;
    if (at) w.carVis.setPartPose(socket, new THREE.Matrix4().makeTranslation(...at));
  }
  if (!w.pieces?.size) return;
  const byId = new Map((b.debris ?? []).map(d => [d.id, d])), alive = new Set(w.sim.debris.pieces.map(p => p.id));
  for (const [socket, piece] of w.pieces) {
    if (!alive.has(piece.id)) { piece.object?.removeFromParent(); continue; }     // (cleared away: too old, too far, too many)
    if (!piece.object) continue;
    const d = byId.get(piece.id);
    if (!d) {
      // (torn off since this snapshot: on the car, where it was — a wheel on its corner, a part on its socket)
      const rest = piece.offset ? piece.inCar : w.carVis.offCar.get(socket)?.restCar;
      if (rest) { if (piece.object.parent !== w.carVis.group) w.carVis.group.add(piece.object); piece.object.matrix.copy(rest); piece.object.matrixWorldNeedsUpdate = true; }
      continue;
    }
    if (piece.object.parent !== w.scene) w.scene.add(piece.object);
    if (piece.offset) piece.object.matrix.multiplyMatrices(poseMatrix(d.position, d.rotation), piece.offset);   // (a wheel)
    else w.carVis.pieceMatrix(socket, poseMatrix(d.position, d.rotation), piece.object.matrix);
    piece.object.matrixWorldNeedsUpdate = true;
  }
}
// how far up a loose bonnet is (0 shut … 1 up: it blocks the bonnet and cockpit cameras)
function bonnetUp(b) {
  const p = b.looseParts?.find(x => x.socket === 'socket_bonnet');
  if (!p) return 0;
  const q = new THREE.Quaternion(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w).invert().multiply(new THREE.Quaternion(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w));
  return Math.min(1, 2 * Math.acos(Math.min(1, Math.abs(q.w))) / 1.0);
}
// which sockets a debug command means: a socket (socket_bonnet or bonnet) or a part fitted (its id)
function socketsFor(which) {
  const sn = shared.session, names = sn.garage.car.sockets.map(s => s.name);
  if (names.includes(which)) return [which];
  if (names.includes(`socket_${which}`)) return [`socket_${which}`];
  return Object.entries(sn.garage.build.sockets).filter(([, id]) => id && sn.garage.state.parts[id]?.partId === which).map(([s]) => s);
}

// ---------- Mechanical damage (garage/mechanical.js, physics/mechanical.js) ----------

// What the physics said this frame (your car only): a kerb strike or heavy landing damages its corner;
// warnings (overheating, limp mode, a flat tyre…); and every saveEvery seconds what's changed while
// driving (tyre pressures, coolant, clutch wear) is written back to the parts
function mechanicalEvents(w, v, dt) {
  const s = shared, sn = s.session, mode = s.prefs.damage ?? 'full', M = v.mechanical;
  for (const c of w.sim.cars) c.vehicle.mechanical.take();        // (the AI cars': not yours)
  for (const e of M.take()) {
    if (e.type === 'strike') {
      const r = sn.mechanical.strike(e.wheel, e.strength, { mode, kind: e.kind });
      s.lastStrike = { ...e, effects: r.effects, at: performance.now() };
      s.input.pulse(Math.min(1, 0.3 + e.strength / 12), 0.2);
      if (e.strength > 2) { w.rig.shake(Math.min(0.5, e.strength / 25) * (shared.launch?.motion.cameraShake ?? 1)); s.audio?.crash.impact(e.strength > 8 ? 'crunch' : 'tap', 'metal', Math.min(1, e.strength / 10)); }
      r.saved.then(x => { if (x && !x.ok) console.warn(`The ${e.kind} damage wasn't saved: ${x.error}`); });
      continue;
    }
    s.flash.news(e);
  }
  s.mechSave += dt;
  if (s.mechSave >= sn.db.damage.mechanical.saveEvery) {
    s.mechSave = 0;
    const live = M.changes();
    if (live) sn.mechanical.writeBack(live).then(x => { if (x && !x.ok) console.warn(`What's changed while driving wasn't saved: ${x.error}`); });
  }
}
// (the exhaust loose or torn off: it's all holes, for the sound)
function exhaustOff() { const st = shared.session.attach.stateOf('socket_exhaust'); return st === 'detached' ? 1 : st === 'loose' ? 0.5 : 0; }
// the dashboard's gauge and lamps, and the damage report when it's open
function updateDash(b) {
  const s = shared, rows = s.session.mechanical.report(b.mechanical);
  s.dash.update(b, rows, s.spec.damage?.rules.cooling, 0.1);
  s.playerDash.update(b, rows, s.spec.damage?.rules.cooling, 0.1);
  s.report.update(rows, b, s.prefs.damage ?? 'full', s.spec.steering.ratio);
}

// ---------- The engine's health (physics/engineHealth.js) ----------

// What the drivetrain said this frame (your car only): warnings, the bang and smoke of a blown engine,
// and the damage written to the player's engine when an over-rev is over
function engineEvents(w, v) {
  const s = shared, events = v.drivetrain.events;
  if (!events.length) return;
  for (const e of events.splice(0)) {
    if (e.type === 'grind') { s.audio?.grind(e.strength); s.input.pulse(0.5 + 0.5 * e.strength, 0.3); s.launch?.cue('grind'); continue; }
    s.flash.news(e);
    // (a money shift: its toll on the gearbox, with full damage)
    if (e.type === 'overRevShift') s.session.mechanical.gearboxWear(e.over * s.session.db.damage.mechanical.effects.gearbox.overRevShift, { mode: s.prefs.damage ?? 'full' });
    if (e.type === 'bent') s.audio?.clunk?.(1);
    if (e.type === 'blown') { s.audio?.bang?.(); w.fx.play({ type: 'engineBlow', car: 0 }); }
    if (e.type === 'incident') s.session.wearEngine(e.condition, causeOf(e)).then(r => { if (!r.ok) console.warn(`The engine damage wasn't saved: ${r.errors.join(' ')}`); });
  }
}
// (the HUD's line on it)
function healthText(h) {
  const c = Math.round(h.condition);
  if (h.blown) return 'engine <b class="off">BLOWN</b> (repair it in the garage)';
  return `engine condition <b class="${c < 70 ? 'off' : ''}">${c}%</b>${h.misfire > 0 ? ` · <b class="off">misfiring</b> (${Math.round(h.misfire * 100)}% of firings)` : ''}${h.floating ? ' · <b class="off">VALVE FLOAT</b>' : ''}`;
}

function updateHud(w, s, steps, sim) {
  const deg = r => r * 180 / Math.PI, signed = (x, d) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d);
  const rows = s.wheels.map(wh => {
    const pct = Math.round(wh.gripUsed * 100), sliding = wh.grounded && wh.combinedSlip > 1;
    const colour = wh.gripUsed < 0.7 ? '#4d6' : wh.gripUsed < 1 ? '#fc3' : '#f54';
    return `<tr><td>${wh.grounded ? '<span class="on">●</span>' : '<span class="off">○</span>'} ${wh.name}</td>` +
      `<td>${(wh.compression * 1000).toFixed(0)} mm</td><td>${(wh.load / 1000).toFixed(1)} kN</td>` +
      `<td>${signed(wh.slipRatio, 2)}</td><td>${signed(deg(wh.slipAngle), 1)}°</td>` +
      `<td><div class="bar"><div style="width:${pct}%;background:${colour}"></div></div></td>` +
      `<td>${sliding ? '<b class="off">slide</b>' : pct + '%'}</td>` +
      `<td>${wh.brake.pressureBar.toFixed(0)}</td><td style="color:${wh.brake.temp > 450 ? '#f54' : wh.brake.temp > 250 ? '#fc3' : 'inherit'}">${wh.brake.temp.toFixed(0)}°</td><td>${wh.brake.absActive ? '<b class="abs">ABS</b>' : ''}</td></tr>`;
  }).join('');
  const run = shared.tests?.world === w ? shared.tests : null;
  const testBanner = run ? `<div class="test">TEST <b>${run.status ?? ''}</b> ${run.watch ? `· watching at ${run.speed}×` : '· fast-forward'} · <kbd>Esc</kbd> stop</div>` : '';
  const parked = s.held && Math.abs(s.speed) < 0.5 ? ' <span class="hold">HOLD</span>' : '';
  // (the speedometer reads the wheels, at their actual size; a car missing a part it needs says why it won't go)
  const kmh = Math.round(Math.abs(s.speedometer ?? s.speed) * 3.6);
  const stuck = s.immobilized ? `<div class="test">CAN'T DRIVE · ${s.immobilized.join(' · ')}</div>` : '';
  const e = s.engine, T = s.timer, pct = x => Math.round(x * 100) + '%', radius = shared.spec.wheels.radius;
  const driven = s.wheels.filter(wh => wh.driven);
  shared.playerHud.update({ place: w.name, kmh, gear: e.gear, mode: e.mode, rpm: e.rpm, redline: shared.spec.engine.redlineRpm, held: !!parked, limiter: e.fuelCut, blown: e.health.blown, floating: e.health.floating,
    assists: s.assists, abs: s.absActive, tc: s.tcActive, esc: s.escActive, stuck: s.immobilized ?? null, nitro: s.nitro ?? null,
    lap: s.lap ? { label: w.track.roads.find(r => r.startLine)?.style === 'gravel' ? 'Stage' : 'Lap', time: s.lap.running ? s.lap.t : null, best: s.lap.best, progress: s.lap.running ? s.lap.progress : null } : null });
  // (a nitro kit fitted: its button on the phone's controls too)
  shared.launch?.touch?.setNitro(!!s.nitro?.fitted);
  // (driving: the loading messages done — players see their own HUD from here, index.html)
  shared.hud.classList.add('ready');
  shared.hud.classList.toggle('compact', shared.compact);
  if (shared.compact) {
    shared.info.innerHTML = `
      <div class="world">${w.name}</div>${testBanner}${stuck}
      <div class="big">${kmh} <small>km/h</small>${parked}</div>
      <div class="engine">gear <b>${e.gear}</b> · <b>${Math.round(e.rpm)}</b> rpm${e.fuelCut ? ' <b class="off">LIMITER</b>' : ''}${e.health.blown ? ' <b class="off">ENGINE BLOWN</b>' : e.health.floating ? ' <b class="off">VALVE FLOAT</b>' : ''} ·
        <span class="lamp${s.assists ? ' on' : ''}">AIDS ${s.assists ? 'ON' : 'OFF'}</span> <span class="lamp${s.absActive ? ' lit' : ''}">ABS</span> <span class="lamp${s.tcActive ? ' lit' : ''}">TC</span> <span class="lamp${s.escActive ? ' lit' : ''}" title="${s.escMode || ''}">ESC</span></div>
      ${s.lap ? `<div class="timer stage">${w.track.roads.find(r => r.startLine)?.style === 'gravel' ? 'Stage' : 'Lap'} <b>${s.lap.running ? clock(s.lap.t) : '–'}</b>${s.lap.running ? ` <span class="timing">${Math.round(s.lap.progress * 100)}%</span>` : ''} · best <b>${s.lap.best != null ? clock(s.lap.best) : '–'}</b></div>` : ''}
      ${s.aero.slipstream > 0.05 || s.aero.parts.length ? `<div class="engine">${s.aero.parts.length ? 'spoiler on · ' : ''}${s.aero.slipstream > 0.05 ? `<b>slipstream ${Math.round(s.aero.slipstream * 100)}%</b>` : ''}</div>` : ''}
      <div class="engine">${shared.play.name}${shared.play.collisions !== 'full' ? ` · cars: ${shared.play.collisions === 'off' ? 'ghosting' : 'reduced damage'}` : ''}</div>
      <div class="keys"><kbd>H</kbd> full HUD · <kbd>R</kbd> back on the road · <kbd>⌫</kbd><kbd>⌫</kbd> tow to a garage (a fee) · <kbd>C</kbd> camera: ${CAMERAS[shared.camMode]} · <kbd>O</kbd> settings · <kbd>P</kbd> tuning · <kbd>L</kbd> telemetry · <kbd>T</kbd> next world</div>`;
    return;
  }
  const pf = sim.perf, B = pf.budget, perFrame = pf.stepMs * shared.settings.stepHz / 60, room = B ? Math.floor(B.frameMs / (shared.settings.stepHz / 60) / Math.max(pf.perCarMs, 1e-3)) : null;
  const over = B && (perFrame > B.frameMs || pf.perCarMs > B.carStepMs);
  shared.info.innerHTML = `
    <div class="world">${w.name}</div>${testBanner}${stuck}
    <div class="big">${kmh} <small>km/h</small>${parked}</div>
    <div class="engine">
      gear <b>${e.gear}</b> ${e.mode === 'auto' ? 'automatic' : 'sequential'}${e.shifting ? ' · shifting' : ''} · <b>${Math.round(e.rpm)}</b> rpm${e.fuelCut ? ' <b class="off">LIMITER</b>' : ''}<br>
      throttle ${pct(e.throttle)} · clutch ${pct(e.clutch)} ${e.gear === 'N' || e.clutch === 0 ? 'open' : e.clutchLocked ? 'locked' : `slipping ${Math.round(Math.abs(e.clutchSlipRpm))} rpm`} · ${layoutText(e)}<br>
      engine <b>${e.torque.toFixed(0)}</b> N·m · <b>${e.powerKw.toFixed(0)}</b> kW (${(e.powerKw * 1.341).toFixed(0)} hp) · driven wheels ${driven.map(wh => `${wh.name} ${(wh.omega * radius * 3.6).toFixed(0)}`).join(' / ')} km/h${Math.abs(s.steering.torqueSteer ?? 0) > 0.001 ? ` · torque steer <b>${(s.steering.torqueSteer * 180 / Math.PI).toFixed(1)}°</b>` : ''}<br>
      ${healthText(e.health)} · rev protection ${s.aids.revProtection ? 'on' : 'off'}
    </div>
    ${s.lap ? `<div class="timer stage">${w.track.roads.find(r => r.startLine)?.style === 'gravel' ? 'Stage' : 'Lap'} <b>${s.lap.running ? clock(s.lap.t) : '–'}</b>${s.lap.running ? ` <span class="timing">${Math.round(s.lap.progress * 100)}%</span>` : ' · cross the start line'} · last <b>${s.lap.last != null ? clock(s.lap.last) : '–'}</b> · best <b>${s.lap.best != null ? clock(s.lap.best) : '–'}</b></div>` : ''}
    <div class="timer">0–100 <b>${T.t100 ? T.t100.toFixed(2) + ' s' : '–'}</b> · ¼ mile <b>${T.quarter ? `${T.quarter.toFixed(2)} s @ ${(T.quarterSpeed * 3.6).toFixed(0)} km/h` : '–'}</b> · top <b>${(T.top * 3.6).toFixed(0)} km/h</b> · 100–0 <b>${T.stopping != null ? T.stopping.toFixed(1) + ' m…' : T.stopDistance != null ? T.stopDistance.toFixed(1) + ' m' : '–'}</b>${T.running ? ' <span class="timing">timing</span>' : ''}</div>
    <div class="sub"><span class="lamp${s.assists ? ' on' : ''}">AIDS ${s.assists ? 'ON' : 'OFF'}</span> <span class="lamp${s.absActive ? ' lit' : ''}">ABS</span> <span class="lamp${s.tcActive ? ' lit' : ''}">TC</span> <span class="lamp${s.escActive ? ' lit' : ''}" title="${s.escMode || ''}">ESC</span>
      throttle ${Math.round(s.throttle * 100)}% · brake ${Math.round(s.brake * 100)}% · bias ${Math.round(s.brakeBias * 100)}% front · input <b>${shared.lastInput?.device ?? 'keyboard'}</b></div>
    <div class="sub">steering wheel <b>${signed(deg(s.steering.wheelAngle), 0)}°</b> → front wheels ${signed(deg(s.steering.roadAngle), 1)}° · self-aligning <b>${s.steering.sat.toFixed(0)}</b> N·m <span class="ffb"><span style="left:${50 + 50 * Math.min(0, s.steering.ffb)}%;width:${50 * Math.abs(s.steering.ffb)}%"></span></span>
      · yaw <b>${signed(deg(s.yawRate), 0)}</b>°/s (expected ${signed(deg(s.yawExpected), 0)})</div>
    <div class="sub">aero: front <b>${liftText(s.aero.frontLift)}</b> · rear <b>${liftText(s.aero.rearLift)}</b> · drag <b>${s.aero.drag.toFixed(0)}</b> N · ${s.aero.mixed ? (s.aero.frontLift > 0 ? 'front lifts, rear pressed down' : 'front pressed down, rear lifts') : `balance ${Math.round(s.aero.balance * 100)}% front`}
      · air <b>${s.aero.density.toFixed(3)}</b> kg/m³ at ${Math.round(s.aero.altitude)} m · slipstream <b>${Math.round(s.aero.slipstream * 100)}%</b> · spoiler ${s.aero.parts.find(p => p.slot === 'spoiler') ? `on, ${s.aero.parts.find(p => p.slot === 'spoiler').angle}°` : 'off'}</div>
    <div class="sub">session <b>${shared.play.describe()}</b>${shared.play.replay ? ' · crash replays on' : ''}${shared.dents.pending ? ` · denting ${shared.dents.pending} mesh${shared.dents.pending > 1 ? 'es' : ''}` : ''}</div>
    ${crashLine()}
    ${garageLine()}
    <div class="sub">physics ${shared.settings.stepHz} Hz, ${steps} step${steps === 1 ? '' : 's'} this frame · ${Math.round(shared.fps)} fps ·
      <span class="${over ? 'off' : ''}">cost <b>${pf.stepMs.toFixed(3)}</b> ms a step (car ${pf.vehicleMs.toFixed(3)}, Rapier ${pf.worldMs.toFixed(3)}${pf.cars > 1 ? `, ${pf.cars - 1} other car${pf.cars > 2 ? 's' : ''} ${pf.carsMs.toFixed(3)}` : ''}, slowest ${pf.peakMs.toFixed(2)})
      = ${perFrame.toFixed(2)} ms a frame at 60 fps${B ? ` of a ${B.frameMs} ms budget · room for about ${room} cars` : ''}</span></div>
    <table><tr><th>wheel</th><th>susp</th><th>load</th><th>slip ratio</th><th>slip angle</th><th colspan="2">grip used</th><th>brake bar</th><th>disc</th><th></th></tr>${rows}</table>
    <div class="keys"><kbd>W</kbd><kbd>S</kbd> throttle / brake-reverse (hold <kbd>Shift</kbd> for half) · <kbd>A</kbd><kbd>D</kbd> steer · <kbd>Space</kbd> handbrake ·
    <kbd>Z</kbd> gearbox ${shared.gearMode === 'auto' ? 'auto' : 'manual'} · <kbd>V</kbd> 2H / 4H / 4L · <kbd>[</kbd><kbd>]</kbd><kbd>\\</kbd> diff locks · <kbd>;</kbd> roof · <kbd>Q</kbd><kbd>E</kbd> shift down / up · <kbd>F</kbd> clutch ·
    <kbd>R</kbd> back on the road (<kbd>Shift</kbd>: to the start) · ${shared.play.restore ? '<kbd>B</kbd> reset car (development: repaired) · ' : ''}<kbd>⌫</kbd><kbd>⌫</kbd> tow to a garage (a fee) · <kbd>U</kbd> damage view ${shared.damageView ? 'on' : 'off'} · <kbd>I</kbd> damage report · <kbd>G</kbd> debug lines ${shared.debug ? 'on' : 'off'} · <kbd>C</kbd> camera: ${CAMERAS[shared.camMode]} · <kbd>P</kbd> tuning &amp; tests · <kbd>L</kbd> telemetry · <kbd>M</kbd> sound ${shared.muted ? 'off' : 'on'} · <kbd>X</kbd> all aids ${s.assists ? 'on' : 'off'} · <kbd>O</kbd> settings &amp; controls · <kbd>K</kbd> spoiler · <kbd>N</kbd> sockets · <kbd>J</kbd> AI car ahead · <kbd>Y</kbd> dyno · <kbd>H</kbd> small HUD · <kbd>T</kbd> next world · gamepads and wheels work too</div>
    ${shared.debug ? '<div class="legend"><span style="color:#f93">drag</span> <span style="color:#f55">lift</span> <span style="color:#59f">downforce</span> <span style="color:#b6f">spoiler</span> · <span style="color:#3f5">ray (grounded)</span> <span style="color:#f43">ray (in air)</span> <span style="color:#f91">spring</span> <span style="color:#ddd">wheel heading</span> tyre force: <span style="color:#4f6">grip</span> <span style="color:#fd3">near limit</span> <span style="color:#f44">sliding</span></div>' : ''}`;
}

// Skid marks: dark see-through strips laid behind sliding tyres. A fixed-size ring buffer, so the
// oldest marks are reused once it fills up.
// What the sound needs to know this frame besides the car's snapshot (audio/game.js): the camera, the roof, what the
// tyres are on, the weather, steam, a loose exhaust or panel, the handbrake; the physics' world (the echo's rays,
// whether a building hides another car), the listener (the camera), and where you are (Map v3's area, a track's
// theme and its grandstands)
function audioFrame(w, b) {
  const D = w.trackData, cam = w.camera.position, loose = Object.values(shared.session.attach.states).filter(x => x?.state === 'loose').length;
  w.audioStands ??= D?.dress ? (D.objects ?? []).filter(o => o.k === 'grandstand').map(o => ({ x: o.x, y: (D.centre.h[o.i] ?? 0) + 4, z: o.z })) : [];
  return {
    view: CAMERAS[shared.camMode], roofOpen: roofOpen(shared.spec.roof), surfaces: w.surfaces, wet: w.theme?.wet ? 1 : 0,
    steam: w.fx.cars.get(0)?.steam ?? 0, exhaust: exhaustOff(), flap: Math.min(1, loose), handbrake: !!shared.lastInput?.handbrake, pedal: b.throttle,
    world: w.sim.vehicle.world, RAPIER,
    listener: { pos: [cam.x, cam.y, cam.z], vel: b.velocity ?? [0, 0, 0], toCamera: p => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(w.camera.matrixWorldInverse).toArray() },
    stream: w.track?.mapV3 ? w.stream : null, theme: D?.dress ? D.theme : null, stands: w.audioStands,
  };
}

// ---------- World pieces ----------

// Ground slabs: a 1 m / 10 m grid in the flat lab (easy to read motion), plain grass round terrain
function groundMaterial(s, grid) {
  if (!grid) return new THREE.MeshLambertMaterial({ color: s.colour });
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = s.colour; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
  for (let i = 0; i <= 10; i++) { g.beginPath(); g.moveTo(i * 25.6, 0); g.lineTo(i * 25.6, 256); g.moveTo(0, i * 25.6); g.lineTo(256, i * 25.6); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(s.halfExtents[0] * 2 / 10, s.halfExtents[2] * 2 / 10);
  t.anisotropy = shared.renderer.capabilities.getMaxAnisotropy();
  return new THREE.MeshLambertMaterial({ map: t });
}

// Terrain: one vertex per grid point, split into triangles exactly like the physics heightfield
function terrainMesh(t, colour, rockColour) {
  const V = t.n + 1, pos = new Float32Array(V * V * 3), col = new Float32Array(V * V * 3);
  const base = new THREE.Color(colour), high = new THREE.Color('#8fa866'), low = new THREE.Color('#5a7447'), c = new THREE.Color();
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let col_ = 0; col_ < V; col_++)
    for (let row = 0; row < V; row++) {
      const i = row * V + col_, h = t.at(col_, row);
      pos[i * 3] = -t.half + col_ * t.cell; pos[i * 3 + 1] = h; pos[i * 3 + 2] = -t.half + row * t.cell;
      c.copy(base).lerp(h > 0 ? high : low, Math.min(1, Math.abs(h) / 12)).multiplyScalar(0.94 + rnd() * 0.12);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
  const idx = [];
  for (let row = 0; row < t.n; row++)
    for (let c0 = 0; c0 < t.n; c0++) {
      const i00 = row * V + c0, i10 = i00 + 1, i01 = i00 + V, i11 = i01 + 1;
      idx.push(i00, i01, i10, i10, i01, i11); // diagonal from (-x,+z) to (+x,-z), facing up
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (rockColour) {   // steep banks and cuttings show bare rock / earth
    const rock = new THREE.Color(rockColour), n = geo.attributes.normal;
    for (let i = 0; i < V * V; i++) {
      const k = smoothstep(0.12, 0.3, 1 - n.getY(i));
      if (k > 0) { c.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]).lerp(rock, k); col.set([c.r, c.g, c.b], i * 3); }
    }
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

// Asphalt road following the terrain, with edge lines, centre dashes, corner kerbs and a start line
function roadMesh(road, heightAt) {
  const line = roadCenterline(road, 2), half = road.width / 2, m = line.length, gravel = road.style === 'gravel';
  const pos = [], col = [];
  const asphalt = new THREE.Color(gravel ? '#a08a67' : '#3c3e42'), white = new THREE.Color('#f2f2ee'), red = new THREE.Color('#c8302a');
  const rut = new THREE.Color('#86704f'), verge = new THREE.Color('#b3a07c');
  const at = (p, off, lift) => { const x = p.x - p.tz * off, z = p.z + p.tx * off; return [x, heightAt(x, z) + lift, z]; };
  const strip = (i, j, o1, o2, lift, c) => {
    const a = line[i], b = line[j], q = [at(a, o1, lift), at(a, o2, lift), at(b, o2, lift), at(b, o1, lift)];
    for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(...q[k]); col.push(c.r, c.g, c.b); }
  };
  const smooth = i => { let s = 0; for (let k = -3; k <= 3; k++) s += line[(i + k + m) % m].curvature; return s / 7; };
  const last = road.closed ? m : m - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % m;
    const shade = asphalt.clone().multiplyScalar(0.96 + ((i * 7919) % 10) / (gravel ? 60 : 125));
    strip(i, j, -half, half, 0.04, shade);                                   // surface
    if (gravel) {
      for (const s of [-1, 1]) {
        strip(i, j, s * 0.7, s * 1.5, 0.05, rut.clone().multiplyScalar(0.95 + ((i * 3571) % 7) / 60));   // wheel ruts
        strip(i, j, s * (half - 0.3), s * (half + 0.9), 0.045, verge);                                  // loose stones at the edges
      }
      continue;
    }
    for (const s of [-1, 1]) strip(i, j, s * (half - 0.45), s * (half - 0.25), 0.06, white); // edge lines
    if (Math.floor(i * 2 / 3) % 3 === 0) strip(i, j, -0.1, 0.1, 0.06, white); // centre dashes
    if (Math.abs(smooth(i)) > road.kerbCurvature) {                          // kerbs on the corners
      const c = Math.floor(i / 1) % 2 ? red : white;
      for (const s of [-1, 1]) strip(i, j, s * half, s * (half + 1.2), 0.07, c);
    }
  }
  if (road.startLine) {                                                       // chequered start line
    let best = 0, bd = Infinity;
    line.forEach((p, i) => { const d = Math.hypot(p.x - road.startLine[0], p.z - road.startLine[1]); if (d < bd) { bd = d; best = i; } });
    for (let r = 0; r < 2; r++)
      for (let c = -half; c < half; c += 1) strip((best + r) % m, (best + r + 1) % m, c, c + 1, 0.065, (Math.floor(c + half) + r) % 2 ? white : new THREE.Color('#1c1c1c'));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

// A flat paved area (track.pads): a circle or a rectangle turned by headingDeg
function padMesh(p, heightAt) {
  const geo = p.radius ? new THREE.CircleGeometry(p.radius, 96) : new THREE.PlaneGeometry(p.halfExtents[0] * 2, p.halfExtents[1] * 2);
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: p.colour || '#3c3e42' }));
  m.rotation.set(-Math.PI / 2, 0, (p.headingDeg || 0) * Math.PI / 180, 'YXZ');
  m.position.set(p.centre[0], heightAt(p.centre[0], p.centre[1]) + 0.02, p.centre[1]);
  m.receiveShadow = true;
  return m;
}

function skidpadMesh(p, heightAt) {
  const g = new THREE.Group(), y = heightAt(...p.centre) + 0.03;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(p.surfaceRadius, 96), new THREE.MeshLambertMaterial({ color: '#3c3e42' }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(p.ringRadius - 0.15, p.ringRadius + 0.15, 128), new THREE.MeshLambertMaterial({ color: '#f2f2ee' }));
  for (const m of [disc, ring]) { m.rotation.x = -Math.PI / 2; m.receiveShadow = true; g.add(m); }
  ring.position.y = 0.02;
  g.position.set(p.centre[0], y, p.centre[1]);
  return g;
}

// Low-poly trees; trunks match their solid colliders (radius/height × size)
function treeMeshes(trees, T) {
  const paint = (geo, hex) => {
    geo = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    geo.deleteAttribute('uv');
    return geo;
  };
  const merge = parts => {
    const pos = [], nrm = [], col = [];
    for (const g of parts) { pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); col.push(...g.attributes.color.array); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  };
  const r = T.trunkRadius, h = T.trunkHeight;
  const kinds = {
    broadleaf: merge([
      paint(new THREE.CylinderGeometry(r * 0.8, r, h, 6).translate(0, h / 2, 0), '#6b4a2f'),
      paint(new THREE.IcosahedronGeometry(2.4, 0).scale(1, 1.1, 1).translate(0, h + 1.4, 0), '#557f3c'),
      paint(new THREE.IcosahedronGeometry(1.6, 0).translate(1, h + 2.4, 0.4), '#5f8a44'),
    ]),
    conifer: merge([
      paint(new THREE.CylinderGeometry(r * 0.8, r, h, 6).translate(0, h / 2, 0), '#5e4128'),
      paint(new THREE.ConeGeometry(2.2, 4, 7).translate(0, h + 1.2, 0), '#2f5d3a'),
      paint(new THREE.ConeGeometry(1.6, 3.2, 7).translate(0, h + 3.2, 0), '#34663f'),
    ]),
  };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  return Object.entries(kinds).map(([kind, geo]) => {
    const list = trees.filter(t => t.kind === kind), mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((t, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), new THREE.Vector3(t.size, t.size, t.size))));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
}

// Traffic cone (orange with a white band, on a square base), centred like its physics body
function coneMesh(p) {
  const g = new THREE.Group(), hh = p.halfHeight;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(p.radius, hh * 2, 16), new THREE.MeshLambertMaterial({ color: '#f26a1b' }));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(p.radius * 0.5, p.radius * 0.62, hh * 0.3, 16), new THREE.MeshLambertMaterial({ color: '#f4f4f0' }));
  band.position.y = hh * 0.15;
  const base = new THREE.Mesh(new THREE.BoxGeometry(p.radius * 2.6, 0.04, p.radius * 2.6), new THREE.MeshLambertMaterial({ color: '#d85a15' }));
  base.position.y = -hh + 0.02;
  for (const m of [cone, band, base]) { m.castShadow = true; g.add(m); }
  return g;
}

const clock = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

// R: put the car back on the nearest bit of road, facing the way it was going (worlds with roads);
// Shift+R (or no roads): everything back to the start. The damage stays: what comes back on is the
// session's rule (a test drive: every part that came loose or off, as it is; a race: only a wheel torn off)
function resetCar(w, toStart) {
  shared.mp?.reset();                                            // (the others see a jump, not a slide)
  shared.session.attach.reattachAll('reset', { kind: shared.play.kind });
  w.sim.vehicle.parts.clear();                       // (what's still loose hangs again from where the car is now)
  if (w.stream) { rwOf(w).resetToRoad(w); return; }          // (the real world: onto the nearest road)
  if (toStart || !w.roadLines.length) { w.sim.reset(); return; }
  const p = w.sim.vehicle.body.translation(), q = w.sim.vehicle.body.rotation();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  let best = null, bd = Infinity;
  for (const line of w.roadLines) for (const pt of line) { const d = (pt.x - p.x) ** 2 + (pt.z - p.z) ** 2; if (d < bd) { bd = d; best = pt; } }
  const flip = fwd.x * best.tx + fwd.z * best.tz < 0 ? 180 : 0;
  w.sim.resetCar({ position: [best.x, w.heightAt(best.x, best.z), best.z], headingDeg: Math.atan2(best.tx, best.tz) * 180 / Math.PI + flip });
}

// Start / finish arch over a road: two posts and a banner (scenery only)
function startArch(road, heightAt) {
  const line = roadLine(road);
  let p = line[0], bd = Infinity;
  for (const q of line) { const d = Math.hypot(q.x - road.startLine[0], q.z - road.startLine[1]); if (d < bd) { bd = d; p = q; } }
  const g = new THREE.Group(), span = road.width + 3, post = new THREE.MeshLambertMaterial({ color: '#d8d8d4' });
  for (const s of [-1, 1]) {
    const x = p.x - p.tz * s * span / 2, z = p.z + p.tx * s * span / 2, m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 0.3), post);
    m.position.set(x, heightAt(x, z) + 2.6, z);
    m.castShadow = true;
    g.add(m);
  }
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const x2 = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x2.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f0'; x2.fillRect(i * 32, j * 32, 32, 32); }
  x2.fillStyle = '#e8433a'; x2.fillRect(128, 6, 256, 52);
  x2.fillStyle = '#fff'; x2.font = '700 34px system-ui, sans-serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillText('START · FINISH', 256, 34);
  const banner = new THREE.Mesh(new THREE.BoxGeometry(span, 1, 0.12), new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(c) }));
  const h = Math.max(heightAt(p.x - p.tz * span / 2, p.z + p.tx * span / 2), heightAt(p.x + p.tz * span / 2, p.z - p.tx * span / 2));
  banner.position.set(p.x, h + 4.8, p.z);
  banner.rotation.y = Math.atan2(p.tx, p.tz);   // its length runs across the road
  banner.castShadow = true;
  g.add(banner);
  return g;
}

// Dust: soft round puffs thrown up by tyres on loose ground; they drift, grow and fade (smoke too, with
// its own life, size, how fast it rises and grows)
// Game actions from any input device
function handleAction(w, act, inp) {
  const s = shared, v = w.sim.vehicle;
  if (act === 'settings') { s.panel.toggle(); return; }
  if (s.panel.open) return;
  if (s.launch?.action(act)) return;                  // (photo mode, the driving school)
  // (Shift+P: the performance overlay — perf/overlay.js: frame times, where they go, draw calls, stutters; P: tuning)
  if (act === 'tuning' && (s.input.keys.ShiftLeft || s.input.keys.ShiftRight)) s.perfOverlay.toggle();
  else if (act === 'tuning') s.tuning.toggle();
  if (act === 'telemetry') s.graphs.toggle();
  if (s.tests?.world === w) return;                   // a test is driving
  if (act === 'reset' && routeRun) { routeRun.resetNow(); return; }          // (a route: back to its last checkpoint)
  if (act === 'reset' && w.quests?.active) { w.quests.resetNow(); return; }   // (a quest: the same)
  if (act === 'reset' && shared.mpRace?.racing) { shared.mpRace.resetNow(); return; }   // (a multiplayer race: the same)
  if (act === 'reset') {
    const toStart = !!(s.input.keys.ShiftLeft || s.input.keys.ShiftRight);
    resetCar(w, toStart);
    w.rig.reset();
    if (toStart) s.telemetry.clear();                  // a fresh run to record
  }
  // (gear shifts reach the car through the input's timeline, in the physics step they were pressed in)
  if (act === 'gearbox') s.gearMode = v.drivetrain.mode = s.gearMode === 'auto' ? 'sequential' : 'auto';
  // the drivetrain: a 4WD's transfer case, diff locks (what happens shows through the engine's news)
  const dt = v.drivetrain;
  if (act === 'transfer' && !dt.nextTransfer(v.forwardSpeed()) && !dt.spec.transferCase) s.flash.show('No transfer case', 'warn', 1.2, `${dt.layout}: only a 4WD has 2H / 4H / 4L`);
  for (const [a, which] of [['lockFront', 'front'], ['lockRear', 'rear'], ['lockCentre', 'centre']])
    if (act === a && !dt.setLock(which, !dt.locks[which])) s.flash.show(`No ${which} locker`, 'warn', 1.2, `the ${which} diff can't be locked from the seat (a selectable locker can)`);
  // a convertible's roof: the soft top up or down (a setting on the roof part: while stopped)
  if (act === 'roof') {
    const top = Object.values(s.session.garage.build.sockets).map(id => id && s.session.garage.state.parts[id]).find(p => p && s.session.db.parts[p.partId]?.roof?.kind === 'soft');
    if (!top) s.flash.show('No folding roof', 'warn', 1.2, s.spec.roof ? `the ${s.spec.roof.kind} roof stays put` : 'this car has a fixed roof');
    else s.session.tune(top.instanceId, 'open', s.spec.roof?.open ? 0 : 1, { quiet: true }).then(r => { if (r.ok) s.flash.show(s.spec.roof?.open ? 'Roof down' : 'Roof up', 'ok', 1.2); else s.flash.show('Roof', 'warn', 1.5, r.errors.join(' ')); });
  }
  if (act === 'aids') { const on = !Object.entries(s.prefs.aids).some(([k, x]) => k !== 'tcStrength' && k !== 'revProtection' && x); for (const k of ['abs', 'tc', 'esc', 'countersteer', 'steering', 'drift']) s.prefs.aids[k] = on; saveSettings(s.prefs); }
  if (act === 'camera') s.camMode = (s.camMode + 1) % CAMERAS.length;
  if (act === 'debug') s.debug = !s.debug;
  if (act === 'hud') s.compact = !s.compact;
  if (act === 'dyno') s.dyno.toggle();
  // (Shift+M: the sound's debug overlay — audio/overlay.js: its CPU against the budget, the voices, the limiter, the echo)
  if (act === 'mute' && (s.input.keys.ShiftLeft || s.input.keys.ShiftRight)) s.audioOverlay?.toggle();
  else if (act === 'mute') { s.muted = !s.muted; s.audio?.mute(s.muted); }
  if (act === 'spoiler') {
    // the wing is a part: fitted and taken off through the garage, like any other
    (s.session.isFitted('basic_wing') ? s.session.remove('basic_wing', { quiet: true }) : s.session.install('basic_wing', { quiet: true }))
      .then(r => { if (!r.ok) console.warn(`Can't change the wing: ${r.errors.join(' ')}`); });
  }
  if (act === 'aiCar') toggleAiCar(w);
  if (act === 'damageView') setDamageView(!s.damageView);
  if (act === 'damageReport') { s.report.toggle(); updateDash(v.snapshot()); }
  if (act === 'tow') void tow(w);
  if (act === 'worldMap' && w.stream) rwOf(w).toggleWorldMap(w);
  if (act === 'perfOverlay' && w.stream) rwOf(w).togglePerf(w);
  if (act === 'restore') {
    // development: every part back to 100% (a blown engine runs again), and back on the road — a test
    // drive's reset; a race keeps its damage (tow to the garage)
    const ok = s.play.allows('restore');
    if (!ok.ok) { s.flash.show('No free repairs', 'warn', 2, ok.why); return; }
    s.session.restoreCar().then(r => {
      if (!r.ok) { console.warn(`Couldn't restore the car: ${r.errors.join(' ')}`); return; }
      v.drivetrain.health.sync();
      v.mechanical.cool();
      resetCar(w, false);
      w.rig.reset();
      w.fx.resetCar(0);
      for (const m of [...(w.markers ?? [])]) { m.removeFromParent(); } w.markers = [];
      s.flash.show('Car reset', 'ok', 1.5, 'repaired (development)');
    });
  }
  if (act === 'sockets') window.garage.sockets();
  if (act === 'effects') s.fxPanel.toggle();
}

// Brake lights and the cockpit steering wheel
function updateCarDetails(vis, a, b, alpha) {
  const d = vis.details;
  if (d.taillamp) d.taillamp.emissiveIntensity = b.brakeLights ? d.lampOn : d.lampOff;
  // (about its own z axis, the steering column; sign: a left turn is anticlockwise to the driver)
  const sw = d.steeringWheel;
  if (sw) sw.node.quaternion.fromArray(sw.base).multiply(scratchQ.setFromAxisAngle(Z_AXIS, sw.sign * (a.steering.wheelAngle + (b.steering.wheelAngle - a.steering.wheelAngle) * alpha)));
}
const scratchQ = new THREE.Quaternion(), Z_AXIS = new THREE.Vector3(0, 0, 1);
// The gauge pod fitted (slot "gauges"), reading the engine's own numbers while it's driven (play/liveGauges.js): its
// dials made when its model is on the car, again when the part changes
// The water under the car (the boat kit: physics/boat.js) — the map tiles' water, ten times a second — and the
// outboard's sound while it runs
function waterFrame(w, v, now) {
  if (!w.stream) { v.water = null; return; }
  if (now - (w.waterAt ?? 0) > 100) {
    w.waterAt = now;
    w.waterGround ??= groundOf(w.stream);
    const p = v.body.translation(), [x, z] = w.stream.toWorld(p.x, p.z), y = w.waterGround?.water(x, z);
    // (below the sea's level with no tile water: the sea, out past the coast)
    const ground = w.waterGround?.terrain(x, z), sea = ground != null && ground < -0.3 ? -0.06 : null;
    v.water = y != null || sea != null ? { level: Math.max(y ?? -Infinity, sea ?? -Infinity) } : null;
  }
  outboardSound(v.inWater?.motor ?? 0, v.spec.boat?.thrust ?? 0);
}

// (the nitro firing, physics/nitro.js: a rushing hiss — noise through a band-pass, a bigger kit louder — on while it
// fires, eased in and out)
let nitroVoice = null;
function nitroSound(on) {
  const A = audioSystem();
  if (!A || (!on && !nitroVoice)) return;
  if (!nitroVoice) {
    const ctx = A.ctx, len = ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true }), f = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2600, Q: 0.7 }), g = new GainNode(ctx, { gain: 0 });
    src.connect(f).connect(g).connect(A.bus.engine); src.start();
    nitroVoice = { g, f };
  }
  const t = A.ctx.currentTime;
  nitroVoice.f.frequency.setTargetAtTime(on ? 1800 + 900 * on : 2600, t, 0.1);
  nitroVoice.g.gain.setTargetAtTime(on ? 0.05 * on : 0, t, on ? 0.05 : 0.15);
}

// (an outboard's buzz: two detuned saws through a low-pass, pitch and loudness with how hard it runs; a bigger motor lower)
let outboardVoice = null;
function outboardSound(run, thrust) {
  const A = audioSystem();
  if (!A || (!run && !outboardVoice)) return;
  if (!outboardVoice) {
    const ctx = A.ctx, g = new GainNode(ctx, { gain: 0 }), f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 2 });
    const o1 = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 60 }), o2 = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 61.5 });
    o1.connect(f); o2.connect(f); f.connect(g).connect(A.bus.engine); o1.start(); o2.start();
    outboardVoice = { g, f, o1, o2 };
  }
  const V = outboardVoice, t = A.ctx.currentTime, base = thrust > 5000 ? 42 : 58, hz = base * (1 + 2.2 * run);
  V.o1.frequency.setTargetAtTime(hz, t, 0.15); V.o2.frequency.setTargetAtTime(hz * 1.025, t, 0.15); V.f.frequency.setTargetAtTime(500 + 1600 * run, t, 0.15);
  V.g.gain.setTargetAtTime(run ? 0.05 + 0.12 * run : 0, t, 0.2);
}

function liveGaugesFrame(vis, b) {
  const now = performance.now(), dt = Math.min(0.25, (now - (vis.gaugesAt ?? now)) / 1000);
  vis.gaugesAt = now;
  const socket = vis.car?.sockets?.find(s => s.slot === 'gauges')?.name, att = socket ? vis.attached?.get(socket) : null, object = att?.object ?? null;
  if ((vis.liveGauges?.object ?? vis.gaugesTried ?? null) !== object) {
    vis.liveGauges?.dispose();
    vis.liveGauges = object ? createLiveGauges({ THREE, vis, socket, part: att.part, spec: shared.spec }) : null;
    vis.gaugesTried = object;
  }
  vis.liveGauges?.update(b, dt);
}

// A car's look, from its parts (garage/visual.js): the body with every fitted part's model on its
// socket, in its own paint (yours, unless one is given: an AI car's). details: its brake lights, its
// glass (nearly clear from the driver's seat) and the cockpit steering wheel; wheelVis: the pivot each
// wheel's rim and tyre hang from, and how it turns (modelRig)
async function carVisual({ paint } = {}) {
  const s = shared, session = s.session;
  const vis = await createCarVisual({ car: session.garage.car, finishes: session.db.finishes, models: s.models, paint: paint ?? session.paint });
  await vis.applyBuild(session.garage.build, session.garage.view);
  vis.fixedPaint = !!paint;
  // (your car shows its crash damage; the finer meshes for dents are worked out in the background; the
  // denting waits its turn in the frame's budget)
  vis.dentBudget = s.dents;
  if (!paint) { vis.setDamage(session.damage, session.db.damage); vis.warmDents(); }
  vis.wheelVis = Object.fromEntries(Object.entries(s.rig.wheels).map(([k, r]) => [k, { pivot: vis.wheels[k], rig: r }]));
  let taillamp = null, glass = null;
  vis.root.traverse(o => { if (!o.isMesh) return; if (/tail/i.test(o.material.name)) taillamp ??= o.material; if (/glass/i.test(o.material.name)) glass ??= o.material; });
  const sw = s.rig.steeringWheel && vis.root.getObjectByName(s.rig.steeringWheel.node);
  vis.details = {
    // (the lamps: the model's own glow when off, bright when braking)
    taillamp, lampOff: taillamp?.emissiveIntensity ?? 1, lampOn: taillamp ? 3 / Math.max(0.05, ...taillamp.emissive.toArray()) : 1,
    glass, glassOpacity: glass?.opacity ?? 1,
    steeringWheel: sw ? { node: sw, base: sw.quaternion.toArray(), sign: s.rig.steeringWheel.sign } : null,
  };
  if (!paint) addHeadlights(vis);
  s.visuals.add(vis);
  return vis;
}
const dropCar = vis => { vis.liveGauges?.dispose(); vis.dispose(); shared.visuals.delete(vis); };

const NO_TURN = [0, 0, 0, 1];
// Place a car's body and wheels part-way between two physics states
function placeCar(vis, a, b, alpha) {
  const lerp = (x, y) => x + (y - x) * alpha;
  vis.group.position.set(lerp(a.position[0], b.position[0]), lerp(a.position[1], b.position[1]), lerp(a.position[2], b.position[2]));
  vis.group.quaternion.set(a.rotation.x, a.rotation.y, a.rotation.z, a.rotation.w).slerp(new THREE.Quaternion(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w), alpha);
  // each wheel rides the suspension (its centre is mountHeight − length from its socket), steers and
  // spins forwards about the car's axle (see modelRig) — with the car's own spec: another player's, an NPC's or a police
  // car's wheels sit on their own mounts, at their own size, spacers and camber (vis.spec), not the player's
  const SP = vis.spec?.wheels ? vis.spec : shared.spec, W = SP.wheels;
  // (a soft or flat tyre is drawn its full size, so the wheel goes up by what it's sagged: the car sits
  // lower on it; a bent rim wobbles as it turns; a wheel torn off is somewhere else)
  b.wheels.forEach((wb, i) => {
    const wa = a.wheels[i], v = vis.wheelVis[wb.name];
    if (!v?.pivot || wb.off) return;
    const drop = (W.mountHeight?.[W.front.includes(wb.name) ? 'front' : 'rear'] ?? 0) - lerp(wa.length, wb.length) + (W.radius - (wb.radius ?? W.radius)), spin = lerp(wa.spin, wb.spin);
    const t = wheelTransform(v.rig, NO_TURN, lerp(wa.steerAngle, wb.steerAngle), spin, drop, W.offsets?.[wb.name] ?? 0, camberOf(SP, wb.name));
    let q = t.rotation;
    if (wb.bend) { const r = v.rig, f = [r.axle[1] * r.up[2] - r.axle[2] * r.up[1], r.axle[2] * r.up[0] - r.axle[0] * r.up[2], r.axle[0] * r.up[1] - r.axle[1] * r.up[0]]; q = quatMul(axisAngle(f, 1.5 * wb.bend / 1000 / (W.rimRadius ?? W.radius) * Math.sin(spin)), q); }
    v.pivot.quaternion.fromArray(q);
    v.pivot.position.fromArray(t.position);
    vis.setWheelSpin?.(wb.name, v.rig.axle, spin);           // (brake discs and calipers on the hub: they don't turn)
  });
}

// Aero parts fitted (a wing): its placeholder turned to the wing's angle
function syncParts(vis, s) {
  for (const p of s.aero.parts) {
    const socket = shared.spec.aeroParts?.find(a => a.part.slot === p.slot)?.socket;
    const wing = socket && vis.attached.get(socket)?.object?.userData.wing;
    if (wing) wing.rotation.x = (p.angle ?? 0) * Math.PI / 180;   // trailing edge up
  }
}

// The garage's debug console, for what's drawn (garage.help() lists everything)
function debugCommands(session) {
  const current = () => active ?? [...worlds.values()][0];
  session.debug('attached', () => { const w = current(); console.table(w.carVis.list()); console.log(`wheels: ${w.carVis.wheelRadius('FL')?.toFixed(4)} m tyre radius (the physics still rolls on ${shared.spec.wheels.radius} m until Step 4)`); },
    'garage.attached()               what\'s drawn on every socket (the part, its model, loaded / placeholder / made)');
  // (a knock as the crash sensor would report one: the crash goes the usual way — dents, damage and, online, the
  // other players see it)
  session.debug('bump', (strength = 9, side = 'front') => {
    const w = current(), z = side === 'rear' ? -2.1 : 2.1;
    w.sim.vehicle.sensor.events.push({ time: w.sim.time, point: [0, 0.55, z], normal: [0, 0, Math.sign(z)], yRange: [0.25, 0.9], extent: { min: [-0.8, 0.25, z - 0.05], max: [0.8, 0.9, z + 0.05] }, closing: strength, impulse: strength * 1200, strength, material: 'concrete', other: 'world', under: false });
    return `a ${strength} m/s knock at the ${side}`;
  }, 'garage.bump(9, "front")         a knock into a wall (front or rear): the crash as any — and, online, the others see it');
  session.debug('pileup', (n = 8, kmh = 60) => pileup(current(), n, kmh), 'garage.pileup(8, 60)            8 AI cars driving into each other 45 m ahead at 60 km/h (J takes them away): the effects with many cars');
  session.debug('crash', (kmh = 60, target = 'wall', side = 'front', angleDeg = 0) => crashTest(kmh, target, side, angleDeg), 'garage.crash(60, "wall", "front", 0)   the crash test: into the wall or barrier (front, rear or side on, at an angle) or along the guardrail');
  const attachAs = state => which => {
    const sockets = socketsFor(which), mode = shared.prefs.damage === 'full' ? 'full' : 'visual';
    const done = sockets.filter(sk => session.attach.set(sk, state, { mode, reason: 'debug' }));
    console.log(done.length ? `${state}: ${done.join(', ')}` : `Nothing detachable called "${which}" (${state === 'loose' ? 'mirrors and wings go straight off' : 'a socket, e.g. bonnet, or a part id'})`);
    return done;
  };
  // mechanical damage straight: garage.damage("toe", 2, "FL"), garage.damage("puncture", 0.02, "RR"), garage.damage("radiator", 0.01)
  session.debug('damage', (kind, value, corner) => {
    if (!kind) { console.log(`garage.damage(kind, value, corner): ${session.mechanical.kinds.join(', ')}; value null puts it right. E.g. garage.damage("toe", 2, "FL") (degrees, + points left), garage.damage("puncture", 0.02, "RR") (share of the pressure a second), garage.damage("radiator", 0.01) (coolant a second), garage.damage("bend", 6, "FR") (mm), garage.damage("gearbox", 0.7), garage.damage("wheelOff", 1, "FL")`); return null; }
    if (kind === 'wheelOff') {
      const socket = session.garage.car.model.sockets[corner];
      const ok = !!socket && session.attach.set(socket, value === 0 || value === null ? 'attached' : 'detached', { mode: 'full', reason: 'debug' });
      console.log(ok ? `${corner} wheel ${value === 0 || value === null ? 'back on' : 'torn off'}` : 'garage.damage("wheelOff", 1, "FL"): a corner, FL FR RL RR');
      return ok;
    }
    return session.mechanical.set(kind, value ?? null, corner).then(r => { console.log(r.ok ? `${kind}${corner ? ` ${corner}` : ''} → ${value ?? 'fine'}` : `✘ ${r.errors.join(' ')}`); return r; });
  }, 'garage.damage("toe", 2, "FL")        mechanical damage: toe, camber, ride, damper, bend, puncture, pressure, brakeLine (a corner); radiator, coolant, boost, gearbox, differential, clutch, exhaust; wheelOff');
  session.debug('report', () => { const rows = session.mechanical.report(active?.sim.vehicle.mechanical.snapshot()); console.table(rows.map(r => ({ system: r.system, corner: r.corner ?? '', state: r.state, level: r.level }))); return rows; },
    'garage.report()                 every system\'s mechanical state (I shows it on screen)');
  // try a drive layout on the car you're driving (the live spec, like the tuning panel: the garage's next change puts it back)
  session.debug('drive', (layout = 'RWD') => {
    const id = { FWD: 'fwd', AWD: 'awdPower', '4WD': 'fourWd' }[layout], S = shared.spec;
    if (layout !== 'RWD' && !id) { console.log('garage.drive("RWD" | "FWD" | "AWD" | "4WD")'); return null; }
    const made = id ? testCar(S, id) : null;
    S.drivetrain.layout = layout;
    if (made) for (const k of ['differential', 'frontDifferential', 'centreDifferential', 'transferCase']) if (made[k]) S[k] = made[k];
    if (layout === 'FWD') S.drivetrain.torqueSteer = made.drivetrain.torqueSteer;
    for (const w of worlds.values()) w.sim.retune();
    console.log(`${layout} on the live spec (${layout === '4WD' ? 'V: 2H / 4H / 4L, [ ] lock the front / rear' : layout === 'AWD' ? 'a viscous centre diff, 40% to the front' : layout === 'FWD' ? 'an open front diff, with torque steer' : 'as the garage built it, until its next change'}) — the garage's next change puts the car back`);
    return layout;
  }, 'garage.drive("AWD")             try a drive layout on the car: RWD, FWD (open diff, torque steer), AWD (viscous centre), 4WD (2H / 4H / 4L, lockers)');
  session.debug('loose', attachAs('loose'), 'garage.loose("bonnet")         shake a part loose (a socket or part id; the damage setting says if it costs performance)');
  session.debug('detach', attachAs('detached'), 'garage.detach("mirror_left")   tear a part off');
  session.debug('attach', (which = 'all') => { if (which === 'all') { const n = session.attach.reattachAll('debug'); console.log(`${n} part${n === 1 ? '' : 's'} back on`); return n; } return attachAs('attached')(which); }, 'garage.attach("all")           put loose and torn-off parts back on'); 
  session.debug('sockets', on => { const shown = current().carVis.showSockets(on); for (const w of worlds.values()) if (w !== current()) w.carVis.showSockets(shown); console.log(`socket gizmos ${shown ? 'on' : 'off'} (N)`); return shown; },
    'garage.sockets()                every socket as a labelled axis gizmo (on / off; or N)');
  session.debug('models', () => { const rows = shared.models.stats(); console.table(rows); console.log(`${rows.length} models, loaded ${rows.reduce((a, r) => a + r.loaded, 0)} times, ${rows.reduce((a, r) => a + r.inUse, 0)} copies in use by ${shared.visuals.size} cars`); return rows; },
    'garage.models()                 every model file: how many times it was loaded, how many copies are in use');
  session.debug('copies', async (n = 10) => {
    // n parked copies of your car beside it (0: none), then what that loaded
    const w = current();
    for (const v of shared.copies.splice(0)) dropCar(v);
    const p = w.car.position, q = w.car.quaternion, side = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
    for (let i = 0; i < n; i++) {
      const v = await carVisual();
      const at = p.clone().addScaledVector(side, 3.2 * (i + 1));
      v.group.position.set(at.x, w.heightAt(at.x, at.z), at.z);
      v.group.quaternion.copy(q);
      w.scene.add(v.group);
      shared.copies.push(v);
    }
    return window.garage.models();
  }, 'garage.copies(10)               park 10 copies of your car beside you (0: take them away) and show what that loaded');
}

// ---------- multiplayer (Phase 7 Step 1: play/multiplayer.js, docs/MULTIPLAYER.md) ----------
// ?mp joins this world's room (?mp=<name>: that room) with your account (development: ?player=A, a guest of this
// window's own); online it's on without ?mp (Phase 7 Step 5: play/multiplayer.js multiplayerOptions; ?mp=0 off); F8
// shows the network overlay, F9 (development) puts your car beside the nearest other player

// (nobody signed in: asked for with ?mp, a warning; on by itself online, a quiet word once — nothing while offline)
function notSignedIn(o, A) {
  if (!o.auto) shared.flash.show('Not online', 'warn', 4, 'Sign in (or play as a guest) to drive with other players');
  else if (A?.online && !shared.mpSignInSaid) { shared.mpSignInSaid = true; shared.flash.show('Sign in to play online', 'ok', 3, 'and race the other players'); }
}

async function startMultiplayer(w) {
  const o = multiplayerOptions();
  if (!o) return;
  // (one start at a time: another world while one's starting — that one's started after it)
  if (shared.mpStarting) { shared.mpAgain = true; return; }
  // (in a race: its own room draws the cars — free roam's comes back after)
  if (shared.mpS?.race && shared.mpS.phase && shared.mpS.phase !== 'lobby') return;
  // (Phase 7 Step 4: a baked real-world region — free roam, its zones and instances: play/roam.js; docs/FREE_ROAM.md)
  if (w.stream && regionIdOf(w) && !o.room) return startRoamHere(w, o);
  // (a room per world: players in different worlds have different coordinates — ?mp=<name> picks which of that
  // world's rooms)
  const room = `${o.room ?? 'free'}@${w.file}`.slice(0, 64);
  if (shared.mp && shared.mpRoom === room) return;
  if (shared.mp) { await shared.mp.leave(); shared.mp = null; shared.roam = null; }
  shared.mpStarting = true;
  try {
    const A = await accountNow();
    if (!A?.me && !o.player) { notSignedIn(o, A); return; }
    shared.mp = await joinMultiplayer({ account: A, world: room, look: mpLook(), adapter: mpAdapter(), player: o.player, netsim: o.netsim, serverNetsim: o.serverNetsim, debug: o.debug });
    shared.mpRoom = room; shared.mpParts = mpAttach(); shared.mpLookKey = null;
    globalThis.__krMp = shared.mp; globalThis.__krMpWorld = room;   // (the console and the browser tests)
    shared.mp.net.on('status', st => {
      if (st.status === 'offline' && st.message) shared.flash.show('Multiplayer', 'warn', 5, st.message);
      else if (st.status === 'reconnecting') shared.flash.show('Reconnecting…', 'warn', 2.5, 'the connection dropped: back in a moment');
      else if (st.status === 'online') shared.flash.show('Back online', 'ok', 1.5, '');
    });
    if (!shared.mpKeys) {
      shared.mpKeys = true;
      addEventListener('keydown', e => {
        if (e.code === 'F8') { e.preventDefault(); shared.mp?.overlay.toggle(); }
        if (e.code === 'F9' && devMode() && shared.mp) { e.preventDefault(); shared.flash.show('Multiplayer', 'ok', 2, shared.mp.toNearest()); }
      });
    }
    const n = shared.mp.net.players.size;
    shared.flash.show('Online', 'ok', 2.5, `room ${room}${o.player ? ` · you are Player ${o.player}` : ''} · ${n ? `${n} other player${n > 1 ? 's' : ''}` : 'nobody else yet'} · F8: who's here`);
  } catch (e) {
    shared.flash.show('Multiplayer', 'warn', 6, e?.message ?? String(e));
    console.warn('multiplayer:', e);
  } finally { shared.mpStarting = false; if (shared.mpAgain) { shared.mpAgain = false; if (active) void startMultiplayer(active); } }
}

// Free roam (Phase 7 Step 4: play/roam.js, docs/FREE_ROAM.md): in a baked region, the zones and their instances — other
// players on the roads and the maps, the free-roam screen (F6), challenges, meets, chat; you come back where you left
async function startRoamHere(w, o) {
  const region = regionIdOf(w), room = `roam:${region}`;
  if (shared.mp && shared.mpRoom === room) return;
  if (shared.mp) { await shared.mp.leave(); shared.mp = null; shared.roam = null; }
  shared.mpStarting = true;
  try {
    const A = await accountNow();
    if (!A?.me && !o.player) { notSignedIn(o, A); return; }
    // (the hub first: it places you in a zone's instance — with your party and friends — and joins friends)
    await startMpRaces();
    // (already starting — the page's own start of the race screens: wait for it)
    for (let k = 0; k < 150 && !shared.mpS; k++) await new Promise(r => setTimeout(r, 100));
    const S = shared.mpS;
    if (!S) throw new Error('The multiplayer hub isn\'t reachable.');
    const [roamCfg, mpCfg] = await Promise.all(['data/roam.json', 'data/multiplayer.json'].map(f => fetch(f, { cache: 'no-cache' }).then(r => r.json())));
    const G = mpRaceGame(), Ad = mpAdapter.cached ??= mpAdapter(), P = () => active?.stream?.projection;
    const R = await startRoam({ account: A, region, cfg: roamCfg, mpCfg, adapter: Ad, look: mpLook(), player: o.player, netsim: o.netsim, serverNetsim: o.serverNetsim, debug: o.debug, S, game: {
      regionId: () => regionIdOf(active),
      regionChosenAt: () => lastRealAt,
      // (just out of a garage: where you are is where you came out — not put back where you left off)
      justCameOut: () => Date.now() - (shared.cameOutAt ?? 0) < 60000,
      // (the world was built at this saved place already — buildWorld: no second trip there)
      startedThere: b => { const s0 = shared.startedAtSaved; if (!s0 || s0.region !== b.region) return false; shared.startedAtSaved = null; return Math.hypot(s0.pos[0] - b.pos[0], s0.pos[2] - b.pos[2]) < 50; },
      carPose() { const v = active?.sim.vehicle; if (!v) return null; const b = v.body, p = b.translation(), q = b.rotation(), l = b.linvel(); return { pos: Ad.toWorld([p.x, p.y, p.z]), headingDeg: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180 / Math.PI, speed: Math.hypot(l.x, l.z) }; },
      place: (pos, h) => Ad.place(pos, h),
      async switchRegion(id, { joinFriend } = {}) { shared.roamGoto = joinFriend ?? null; await switchWorld(regionFile(id)); },
      // (a region in this game: data/map/baked.json's inGame)
      hasRegion: id => !inGame || inGame.has(id),
      maps: () => active?.maps ?? null,
      latLonOf: (x, z) => P()?.toLatLon(x, z) ?? [0, 0], xzOf: (lat, lon) => P()?.toXZ(lat, lon) ?? [0, 0],
      say: (text, kind) => shared.flash.show(text, kind === 'warn' ? 'warn' : 'ok', 3),
      questsNear: () => shared.roamNear?.quests ?? [], meetsNear: () => shared.roamNear?.meets ?? [],
      sim: G.sim, simTime: G.simTime, carPhysics: G.carPhysics, toSim: G.toSim, toWorld: G.toWorld, contactHit: G.contactHit, contactEffect: G.contactEffect,
    } });
    // (the world changed while this was starting: not kept — the new world's free roam starts next)
    if (active !== w) { await R.leave(); return; }
    shared.roam = R; shared.mp = R.M; shared.mpRoom = room; shared.mpParts = mpAttach(); shared.mpLookKey = null;
    globalThis.__krMp = R.M; globalThis.__krRoam = R; globalThis.__krMpWorld = room;   // (the console and the browser tests)
    // (joining a friend in another region: beside them once this one's loaded)
    if (shared.roamGoto?.region === region) { const m = shared.roamGoto; shared.roamGoto = null; const h = (m.heading ?? 0) * Math.PI / 180; Ad.place([m.pos[0] - Math.cos(h) * 4, 0, m.pos[1] + Math.sin(h) * 4], m.heading ?? 0); }
    void roamNearLoop(w);
    if (!shared.mpKeys) {
      shared.mpKeys = true;
      addEventListener('keydown', e => {
        if (e.code === 'F8') { e.preventDefault(); shared.mp?.overlay.toggle(); }
        if (e.code === 'F9' && devMode() && shared.mp) { e.preventDefault(); shared.flash.show('Multiplayer', 'ok', 2, shared.mp.toNearest()); }
      });
    }
    shared.flash.show('Free roam', 'ok', 3, `${region} · zone ${R.RC.home}${o.player ? ` · you are Player ${o.player}` : ''} · F6: who's here, challenges, meets, settings`);
  } catch (e) {
    shared.flash.show('Multiplayer', 'warn', 6, e?.message ?? String(e));
    console.warn('free roam:', e);
  } finally { shared.mpStarting = false; if (shared.mpAgain) { shared.mpAgain = false; if (active) void startMultiplayer(active); } }
}
// quests and meet spots near the car (for challenges to a quest marker, racing one with the party, parking at a meet):
// asked of the content service every 10 s while free roam is on
async function roamNearLoop(w) {
  if (shared.roamNearOn) return;
  shared.roamNearOn = true;
  const content = (await worldContent()).service;
  while (shared.roam) {
    try {
      const pose = shared.roam && active?.stream ? (() => { const p = active.sim.vehicle.body.translation(), [x, z] = active.stream.toWorld(p.x, p.z), [lat, lon] = active.stream.projection.toLatLon(x, z); return { x, z, lat, lon }; })() : null;
      if (pose) {
        const items = (await content.query({ lat: pose.lat, lon: pose.lon, km: 3, view: 'published', kinds: ['quest', 'meet'], limit: 200 })).items.map(x => x.item ?? x);
        const P = active.stream.projection, at = it => P.toXZ(it.location.lat, it.location.lon);
        const near = items.map(it => { const [x, z] = at(it); return { it, x, z, d: Math.hypot(x - pose.x, z - pose.z) }; }).sort((a, b) => a.d - b.d);
        shared.roamNear = {
          quests: near.filter(n => n.it.kind === 'quest').map(n => ({ id: n.it.id, name: n.it.name, route: n.it.route ?? null, x: n.x, z: n.z, d: n.d })),
          meets: near.filter(n => n.it.kind === 'meet' && n.d < 150).map(n => ({ id: n.it.id, name: n.it.name, meet: { id: n.it.id, x: n.x, z: n.z, heading: n.it.location.heading ?? 0, spots: n.it.meet?.spots ?? 24 } })),
        };
      }
    } catch { /* next time */ }
    await new Promise(r => setTimeout(r, 10000));
  }
  shared.roamNearOn = false;
}

// Races (Phase 7 Step 2: play/mpScreens.js, play/mpRace.js; docs/MULTIPLAYER.md): F7 or the Multiplayer button opens the
// menu — a quick race, a private or custom lobby, a code, the lobby browser, friends and the party. ?mpauto (the browser
// tests): the autopilot drives your car in a race once it's GO
async function startMpRaces() {
  const o = multiplayerOptions();
  if (!o || shared.mpS || shared.mpRacesStarting) return;
  shared.mpRacesStarting = true;
  try {
    const A = await accountNow();
    if (!A?.me && !o.player) return;
    const Colyseus = await import('../net/vendor/colyseus.js');
    const cfg = await (await fetch('data/multiplayer.json', { cache: 'no-cache' })).json();
    const S = createMpSession({ transport: createColyseusTransport(Colyseus), getTicket: ticketGetter(A, o.player), look: mpLook(), netsim: o.netsim, serverNetsim: o.serverNetsim });
    const R = createMpRace({ S, game: mpRaceGame(), cfg, quests: shared.session.player.quests.config, autopilot: new URLSearchParams(location.search).has('mpauto') });
    const regions = await bakedRegions();
    const M = createMpScreens({ S, R, cfg, game: {
      currency: shared.session.db.economy?.currency ?? '$', region: globalThis.KR_SITE?.region ?? regionsFor(cfg.regions, globalThis.KR_SITE?.env)[0]?.id ?? 'local',
      routes: cfg.venues.routes.filter(r => regions.some(x => x.id === r.region)).map(r => ({ id: r.id, name: `${r.name} (${regions.find(x => x.id === r.region)?.name ?? r.region})` })),
      regionName: id => regions.find(x => x.id === id)?.name ?? id,
      self: () => `You are ${o.player ? `Player ${o.player}` : A?.me?.name ?? 'a guest'}`,
      say: (text, kind) => shared.flash.show(text, kind === 'bad' ? 'warn' : kind === 'info' ? 'ok' : kind, 3),
      // (out of the race: free roam's room again, where you are)
      leaveRace: () => { R.end(); if (active) void startMultiplayer(active); },
    } });
    Object.assign(shared, { mpS: S, mpRace: R, mpScreens: M });
    globalThis.__krMpS = S; globalThis.__krMpRace = R; globalThis.__krMpScreens = M;   // (the console and the browser tests)
    await S.hub('free roam').catch(e => console.warn(`multiplayer hub: ${e.message}`));
  } catch (e) { console.warn('multiplayer races:', e); }
  finally { shared.mpRacesStarting = false; }
}
// what a multiplayer race needs of the game (play/mpRace.js)
function mpRaceGame() {
  const A = () => mpAdapter.cached ??= mpAdapter();
  return {
    // to the venue: a real-world route's region (its course laid out in that world's frame), or a generated track built
    // here (its course and hash from what was built: the server checks the hash)
    async goTo(venue, stored, { onProgress }) {
      if (shared.mp) { await shared.mp.leave(); shared.mp = null; shared.mpRoom = null; shared.roam = null; }
      if (active?.quests?.active) active.quests.stop();
      if (venue.venue.kind === 'route') {
        if (!stored) throw new Error('The route didn\'t come with the race.');
        const file = regionFile(venue.frame.region);
        onProgress(`Going to ${venue.name}…`);
        if (active?.file !== file) await switchWorld(file);
        if (!active?.stream || regionIdOf(active) !== venue.frame.region) throw new Error(`The ${venue.frame.region} region isn't in this game.`);
        return { course: viewCourse(stored, active.stream.projection), hash: null };
      }
      onProgress(`Building ${venue.name}…`);
      await switchWorld(`track:${venue.venue.code}`);
      if (!active?.trackData) throw new Error('The track couldn\'t be built.');
      const course = eventCourse(active.trackData);
      return { course, hash: course.trackHash };
    },
    adapters: () => active.questGame.adapters(),
    // (a co-op police pursuit: the police in the room's hands — play/pursuitPlay.js net; docs/PURSUIT.md) a teammate's car
    // and a police car the room draws, by the race's connection; the search area and the police on the maps
    startCoopPursuit: ({ quest, course, session, net }) => {
      const carOf = id => shared.mpRace?.drawn?.car(id), netOf = uid => [...(shared.mpS?.race?.net.players.values() ?? [])].find(p => p.uid === uid)?.id;
      const rating = active.questGame.carSummary(shared.session.player.profile.currentCar)?.rating ?? null;
      return active.questGame.startPursuit({ quest, course, session, rating, net,
        peer: uid => { const c = carOf(netOf(uid)), p = c?.pose; if (!p) return null; const v = p.vel ?? [0, 0, 0]; return { x: p.pos[0], z: p.pos[2], vx: v[0], vz: v[2], speed: Math.hypot(v[0], v[2]) }; },
        remote: id => { const c = carOf(id); return c?.handle?.vis ? { vis: c.handle.vis, pose: c.pose } : null; } });
    },
    endCoopPursuit: P => active?.questGame.endPursuit(P),
    cinematic: async name => { shared.cinematics ??= await fetch('data/cinematics.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => ({})); return shared.cinematics[name] ?? null; },
    cinePose: () => active?.questGame.carPose(),
    pursuitMap: n => {
      const S = active?.stream, M = active?.maps;
      if (!S || !M?.setLines) return;
      const ll = (x, z) => { const [lat, lon] = S.projection.toLatLon(x, z); return [lon, lat]; }, f = [];
      if (!n) { M.setLines([]); return; }
      const C = n.cooldown;
      if (C && n.phase === 'cooldown') { const ring = []; for (let k = 0; k <= 48; k++) { const a = k / 48 * Math.PI * 2; ring.push(ll(C.x + Math.cos(a) * C.radius, C.z + Math.sin(a) * C.radius)); } f.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { kind: 'search', colour: '#ff9f1a' } }); }
      for (const u of n.units ?? []) if (u.pos && u.mode !== 'out') f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(u.pos[0], u.pos[2]) }, properties: { kind: 'police', colour: u.mode === 'block' ? '#4fc3f7' : '#ff3b4a' } });
      const drop = n.coop?.me?.drop;
      if (drop) f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(drop.x, drop.z) }, properties: { kind: 'pin', colour: '#1fb6ff' } });
      M.setLines(f);
    },
    dressing: course => createRouteDressing({ THREE, parent: active.stream.world, compiled: course, guides: course.guides, palette: paletteOf(shared.prefs?.palette), style: guideStyle(shared.prefs?.guides) }),
    drawCars: (net, { label }) => joinMultiplayer({ account: null, world: 'race', look: null, adapter: A(), net, label, spread: false }),
    localState() {
      const w = active, view = shared.mpView, v = w?.sim.vehicle;
      if (!w || !view || w.spawning) return null;
      const av = v.body.angvel();
      return localState({ snapshot: view.current, angvel: [av.x, av.y, av.z], tick: w.sim.stepCount, toWorld: A().toWorld, headlights: (w.light?.night ?? 0) > 0.3, ageMs: view.alpha * w.sim.dt * 1000 });
    },
    simTime: () => active?.sim.time ?? 0,
    car: () => { const id = shared.session.player.profile.currentCar; return { ...active.questGame.carSummary(id), instanceId: id }; },
    carNow: () => active.questGame.carNow(),
    // (watching: your own car out of sight, held where it is; the ground streamed round the car being watched)
    hideCar: on => { const w = active; if (!w?.car) return; const was = !w.car.visible; w.car.visible = !on; if (on && !was) rwOf(w).holdCar(w); else if (!on && was) rwOf(w).releaseCar(w); },
    focus: p => { if (active) active.streamFocus = p ?? null; },
    // (in a race: the physics keeps real time — the race is on the server's clock. A computer that draws slowly but
    // steps the physics quickly catches up every frame, up to a second of it, not 8 steps)
    realTime: on => { const st = shared.settings; st.normalMaxSteps ??= st.maxStepsPerFrame; st.maxStepsPerFrame = on ? Math.max(st.normalMaxSteps, Math.ceil(1 * st.stepHz)) : st.normalMaxSteps; shared.simFrameCap = on ? 1 : null; },
    toSim: p => A().toSim(p), toWorld: p => A().toWorld(p),
    carView: h => h?.vis?.group?.visible ? { pos: h.vis.group.position.toArray(), quat: h.vis.group.quaternion.toArray() } : null,
    tvCameras: () => active?.tvCams ?? null,
    say: (text, kind) => shared.flash.show(text, kind === 'bad' ? 'warn' : kind === 'info' ? 'ok' : kind, 3),
    // car-to-car contact (Phase 7 Step 3; docs/CONTACT.md): your car's physics, its box and mass, where it is
    sim: () => active?.sim ?? null,
    carPhysics: () => { const sp = active?.sim.vehicle.spec ?? shared.spec; return { box: sp.bodyCollider, mass: sp.mass }; },
    carPose() { const b = active.sim.vehicle.body, p = b.translation(), q = b.rotation(); return { position: [p.x, p.y, p.z], headingDeg: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180 / Math.PI }; },
    // a hit the race server agreed: your car's damage through the crash path (its sparks and knock already played)
    contactHit: (impact, { scale }) => { (shared.contactHits ??= []).push({ ...impact, agreedScale: scale, quiet: true }); },
    // where cars touched: sparks there, and the knock (yours, or two others' near enough to hear)
    contactEffect(e) {
      const w = active; if (!w?.fx) return;
      const p = w.sim.vehicle.body.translation(), y = p.y + 0.4, d = Math.hypot(e.point[0] - p.x, e.point[1] - p.z);
      if (d > 150) return;
      w.fx.play({ type: 'burst', effect: 'sparks', at: [e.point[0], y, e.point[1]], count: Math.round(10 + Math.min(50, (e.strength ?? 2) * 6)) });
      if (e.kind === 'hit') { const C = shared.session.db.damage.classes, st = e.strength ?? 2, cls = st < C.crunch ? 'tap' : st < C.crash ? 'crunch' : 'crash'; shared.audio?.crash.impact(cls, 'car', Math.max(0.1, Math.min(1, st / C.crash)) * (e.uid === mpUid() || e.other === mpUid() ? 1 : Math.max(0.15, 1 - d / 150))); }
    },
    // a ghost: drawn see-through (another player's car by its net id, or yours: 'me')
    setOpacity(id, a) {
      if (id === 'me') { if (active?.car) ghostLook(active.car, a); return; }
      const c = shared.mpRace?.drawn?.car(id); if (c?.handle?.vis) ghostLook(c.handle.vis.group, a);
    },
  };
}
const mpUid = () => shared.mpS?.myUid ?? null;
// a car's look made see-through (a: 0..1) — its own copies of its materials the first time, so no other car changes
function ghostLook(group, a) {
  if (Math.abs((group.userData.ghostA ?? 1) - a) < 0.01) return;
  group.userData.ghostA = a;
  group.traverse(o => {
    if (!o.isMesh || !o.material) return;
    if (!o.userData.ghostOwn) { o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); o.userData.ghostOwn = true; }
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      m.userData.ghostBase ??= { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite };
      const B = m.userData.ghostBase, solid = a > 0.99;
      m.transparent = solid ? B.transparent : true; m.opacity = B.opacity * (solid ? 1 : a); m.depthWrite = solid ? B.depthWrite : false;
      m.needsUpdate = true;
    }
  });
}

// your car's look for the others: the car, what's fitted, the paint, the engine's sound, its damage so far
function mpLook() {
  const s = shared.session, G = s.garage, parts = {};
  for (const [socket, id] of Object.entries(G.build.sockets)) if (id) parts[socket] = G.state.parts[id]?.partId ?? null;
  const W = shared.spec.wheels, C = shared.spec.suspension?.camber, r3 = v => Math.round(v * 1000) / 1000;
  const stance = { offsets: Object.fromEntries(Object.entries(W.offsets ?? {}).map(([k, v]) => [k, r3(v)])), camber: C ? { front: r3(C.front ?? 0), rear: r3(C.rear ?? 0) } : null };
  return lookOf({ carId: G.car.id, paint: s.paint ?? null, parts, engine: shared.spec.engine, damage: s.damage, name: null, stance });
}
const mpAttach = () => Object.fromEntries(Object.entries(shared.session.attach.states).filter(([, x]) => x?.state && x.state !== 'attached').map(([k, x]) => [k, x.state]));
const mpDents = () => { const d = shared.session.damage; return (d.shell?.dents?.length ?? 0) + Object.values(d.parts ?? {}).reduce((a, x) => a + (x?.length ?? 0), 0); };
const WHEEL_ORDER = ['FL', 'FR', 'RL', 'RR'];

// Another player's car's sound (play/multiplayer.js: the adapter's carSound): its engine and parts as its look has them
// (the same sound as theirs: its spec worked out here from its parts — garage/stats.js), heard through the voices
// for other cars (audio/voices.js: the nearest few in full), driven by its revs, throttle and gear and its wheels' slip
const remoteSpecs = new Map();
function remoteSpec(look, db) {
  const key = JSON.stringify([look.carId, look.parts, look.stance ?? null]);
  if (remoteSpecs.has(key)) return remoteSpecs.get(key);
  const car = db.cars[look.carId] ?? shared.session.garage.car;
  let spec = null;
  try {
    const parts = Object.entries(look.parts ?? {}).filter(([, id]) => id && db.parts[id]);
    const r = computeStats({ carId: car.id, sockets: Object.fromEntries(parts.map(([k]) => [k, k])) }, { ...db, owned: Object.fromEntries(parts.map(([k, id]) => [k, { instanceId: k, partId: id, condition: 100 }])) });
    spec = r.spec;
  } catch { /* (its parts aren't all here: its car's own engine below) */ }
  if (!spec) { const E = db.parts[car.sockets.find(x => x.slot === 'engine')?.stock?.[0]]?.engine; spec = { engine: E ?? shared.spec.engine, audio: null }; }
  // (its spacers' and camber's settings as its player has them — the look's stance: parts alone give their defaults)
  else if (look.stance) {
    const st = look.stance, num = v => typeof v === 'number' && Number.isFinite(v);
    spec = { ...spec, wheels: { ...spec.wheels, offsets: { ...spec.wheels.offsets } }, suspension: { ...spec.suspension, camber: { ...(spec.suspension.camber ?? {}) } } };
    for (const k of ['FL', 'FR', 'RL', 'RR']) if (num(st.offsets?.[k])) spec.wheels.offsets[k] = Math.max(-0.1, Math.min(0.1, st.offsets[k]));
    for (const a of ['front', 'rear']) if (num(st.camber?.[a])) spec.suspension.camber[a] = Math.max(-10, Math.min(10, st.camber[a]));
  }
  if (remoteSpecs.size > 64) remoteSpecs.clear();
  remoteSpecs.set(key, spec);
  return spec;
}
function remoteCarSound(G, look, id, db) {
  const spec = remoteSpec(look, db), h = G.voices.add(`mp:${id}`, spec), idle = spec.engine?.idleRpm ?? 900;
  const hurt = createRemoteDamage(G.A, () => h.voice?.extra);
  let lastEvents = null, dmg = damageSoundOf(null, spec.engine), leakSince = 0;
  return {
    // p: its pose (net/remote.js: pos, vel, rpm, throttle, gear…); wheels: its wheels (slip); simPos: where it's drawn
    // events: the crashes it's sent (a damaged engine misfires, a leaking radiator steams, a loose panel flaps:
    // play/multiplayer.js damageSoundOf; audio/remoteDamage.js)
    update(p, wheels, simPos, events = null) {
      const speed = Math.hypot(...(p.vel ?? [0, 0, 0])), ty = tyreSound(wheels, speed, null, G.cfg.tyres);
      if (events !== lastEvents) { lastEvents = events; const was = dmg; dmg = damageSoundOf(events, spec.engine); if (dmg.leak !== was.leak || dmg.coolant !== was.coolant) leakSince = performance.now(); }
      h.update({ engine: { ...remoteEngineInput(p, idle), misfire: dmg.misfire }, chassis: { speed, ...ty } }, { pos: simPos, vel: p.vel });
      hurt.update({ steam: remoteSteam(dmg, (performance.now() - leakSince) / 1000, speed), flap: dmg.loose, speed });
    },
    dispose() { hurt.dispose(); h.dispose(); },
  };
}

// how the game draws another player's car (play/multiplayer.js's adapter)
const mpLightPool = { vis: null, on: null, frame: -1, best: Infinity };
function mpAdapter() {
  const sn = shared.session, db = sn.db;
  const toWorld = p => { const S = active?.stream; if (!S) return [p[0], p[1], p[2]]; const [x, z] = S.toWorld(p[0], p[2]); return [x, p[1], z]; };
  const toSim = p => { const S = active?.stream; if (!S) return [p[0], p[1], p[2]]; const [x, z] = S.toSim(p[0], p[2]); return [x, p[1], z]; };
  return {
    toWorld, toSim, rules: db.damage, audio: () => shared.audio ?? null, carSound: (G, look, id) => remoteCarSound(G, look, id, db),
    // its own model, fitted with its parts, in its paint (garage/visual.js, as the NPCs' are made)
    async makeCar(look) {
      const car = db.cars[look.carId] ?? sn.garage.car;
      const vis = await createCarVisual({ car, finishes: db.finishes, models: shared.models, paint: look.paint ?? car.paint });
      const owned = Object.fromEntries(Object.entries(look.parts ?? {}).filter(([, id]) => id && db.parts[id]).map(([k, id]) => [k, { instanceId: k, partId: id, condition: 100 }]));
      await vis.applyBuild({ sockets: Object.fromEntries(Object.keys(owned).map(k => [k, k])) }, { parts: db.parts, owned });
      vis.fixedPaint = true;
      vis.spec = remoteSpec(look, db);                           // (its own wheels: placeCar)
      const glb = await glbOf(car.model.file), rig = modelRig(glb, car.model);
      vis.wheelVis = Object.fromEntries(Object.entries(rig.wheels ?? shared.rig.wheels).map(([k, r]) => [k, { pivot: vis.wheels[k], rig: r }]));
      let taillamp = null;
      vis.root.traverse(o => { if (o.isMesh && /tail/i.test(o.material?.name ?? '')) taillamp ??= o.material; });
      vis.details = { taillamp, lampOff: taillamp?.emissiveIntensity ?? 1, lampOn: taillamp ? 3 / Math.max(0.05, ...taillamp.emissive.toArray()) : 1, glass: null, glassOpacity: 1, steeringWheel: null };
      shared.visuals.add(vis);
      vis.group.visible = false;
      active?.scene.add(vis.group);
      await precompile(vis.group);
      return { vis, car };
    },
    dropCar(h) { if (mpLightPool.on === h.vis) { for (const l of mpLightPool.vis.headlights) { l.intensity = 0; l.removeFromParent(); l.target.removeFromParent(); } mpLightPool.on = null; } h.vis.group.removeFromParent(); dropCar(h.vis); },
    // (the overlay: whether it's really there to see — visible, in the scene being drawn)
    shown(h) { const g = h.vis.group; let o = g; while (o.parent) o = o.parent; return g.visible && !!active && o === active.scene; },
    // your car put down here (the world frame), facing headingDeg — the others see it jump, not slide
    place(pos, headingDeg) {
      const w = active; if (!w) return;
      shared.mp?.reset();
      if (w.stream) { rwOf(w).travelTo(w, { xz: [pos[0], pos[2]], heading: headingDeg }); return; }
      w.sim.resetCar({ position: [pos[0], w.heightAt(pos[0], pos[2]) + (w.sim.vehicle.spec.spawnHeight ?? 0.6), pos[2]], headingDeg });
    },
    // where it is, its wheels (turning, steering, on their suspension), its brake lights and headlights
    drawCar(h, p, wheels) {
      const vis = h.vis;
      if (!p) { vis.group.visible = false; return; }
      if (!vis.group.parent && active) active.scene.add(vis.group);
      vis.group.visible = true;
      // (the same objects every frame, filled in: thirty players' cars, sixty times a second, would be a lot of garbage)
      const front = shared.spec.wheels.front ?? ['FL', 'FR'], names = vis.wheelNames ??= WHEEL_ORDER.filter(n => vis.wheelVis[n]);
      const snap = vis.snapBuf ??= { position: null, rotation: { x: 0, y: 0, z: 0, w: 1 }, wheels: names.map(name => ({ name, length: 0.2, spin: 0, steerAngle: 0, bend: 0, off: false })), steering: { wheelAngle: 0 }, brakeLights: false };
      snap.position = p.pos;
      snap.rotation.x = p.rot[0]; snap.rotation.y = p.rot[1]; snap.rotation.z = p.rot[2]; snap.rotation.w = p.rot[3];
      for (let i = 0; i < names.length; i++) {
        const W = snap.wheels[i], name = names[i];
        W.length = wheels[i]?.length ?? 0.2; W.spin = wheels[i]?.spin ?? 0; W.steerAngle = front.includes(name) ? p.steer : 0;
        W.off = vis.partState?.(sn.garage.car.model.sockets?.[name]) === 'detached';
      }
      snap.steering.wheelAngle = p.steer * (shared.spec.steering?.ratio ?? 14); snap.brakeLights = !!(p.flags & 1);
      placeCar(vis, snap, snap, 1);
      updateCarDetails(vis, snap, snap, 1);
      // (headlights: one pair of lights for every other car, lighting the road ahead of the nearest with its lights on —
      // a light costs every pixel drawn, and a race has up to 15 other cars; made the first night they're needed)
      if (p.flags & 2) {
        const P = mpLightPool, frame = shared.renderer.info.render.frame, d = active ? active.camera.position.distanceTo(vis.group.position) : Infinity;
        if (P.frame !== frame) { P.frame = frame; P.best = Infinity; }
        if (d < P.best) {
          P.best = d;
          if (!P.vis) { P.vis = { group: new THREE.Group() }; addHeadlights(P.vis); }
          if (P.on !== vis) { for (const l of P.vis.headlights) vis.group.add(l, l.target); P.on = vis; }
          for (const l of P.vis.headlights) l.intensity = 60 * Math.max(0.2, active?.light?.night ?? 1);
        }
      } else if (mpLightPool.on === vis) for (const l of mpLightPool.vis.headlights) l.intensity = 0;
    },
    setDamage(h, view) { h.vis.setDamage(view, db.damage); },
    // (free roam: a car fading in or out at the edge of what's seen)
    setOpacity(h, a) { ghostLook(h.vis.group, a); },
    // a part loose (hanging where it settles) or torn off (gone from the car), or back on
    setPart(h, socket, state) {
      const v = h.vis;
      if (state === 'attached') v.reattachPart(socket);
      else if (state === 'loose') { if (v.loosenPart(socket)) { const m = v.restingPose(socket, db.parts, 1); if (m) v.setPartPose(socket, m); } }
      else if (state === 'detached') v.detachPart(socket);
    },
    listener(pos) { return active ? new THREE.Vector3(...pos).applyMatrix4(active.camera.matrixWorldInverse).toArray() : null; },
    screen(pos) {
      const c = active?.camera; if (!c) return null;
      const v = new THREE.Vector3(...pos);
      if (v.distanceTo(c.position) > 300) return null;
      v.project(c);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
      return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
    },
  };
}

// each frame: your car to the others (its state at the last physics step, and how old that is), the others drawn;
// your parts coming loose or off, and a new look (another car, parts, paint, a repair), sent as they happen
function mpFrame(w, view, seconds) {
  const M = shared.mp, v = w.sim.vehicle, b = view.current, A = mpAdapter.cached ??= mpAdapter();
  // (still landing — the real world's ground loading, the car held high above it: not in the world yet for the others)
  M.frame(seconds, () => { if (w.spawning) return null; const av = v.body.angvel(); return localState({ snapshot: b, angvel: [av.x, av.y, av.z], tick: w.sim.stepCount, toWorld: A.toWorld, headlights: (w.light?.night ?? 0) > 0.3 || !!shared.roam?.flashing, ageMs: view.alpha * w.sim.dt * 1000 }); });
  shared.roam?.frame(seconds);
  const now = mpAttach(), was = shared.mpParts ?? {};
  for (const [k, st] of Object.entries(now)) if (was[k] !== st) M.part(k, st);
  for (const k of Object.keys(was)) if (!now[k]) M.part(k, 'attached');
  shared.mpParts = now;
  shared.mpLookIn = (shared.mpLookIn ?? 0) - seconds;
  if (shared.mpLookIn <= 0) {
    shared.mpLookIn = 2;
    const l = mpLook(), key = JSON.stringify([l.carId, l.paint, l.parts, l.stance]), dents = mpDents();
    if (shared.mpLookKey && (key !== shared.mpLookKey || dents < (shared.mpDentCount ?? 0))) M.setLook(l);
    shared.mpLookKey = key; shared.mpDentCount = dents;
  }
}

const AI_PAINT = { colour: '#c8452f', finish: 'metallic' };
// A pile-up (garage.pileup(8, 60)): n AI cars on a ring 30 m round a point ahead of you, all driving into
// the middle at kmh — a big multi-car crash, to see the effects (and what they cost) with many cars at
// once. J takes them away
async function pileup(w, n = 8, kmh = 60) {
  const sim = w.sim, b = sim.vehicle.body, p = b.translation(), q = b.rotation();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)), centre = [p.x + fwd.x * 45, p.z + fwd.z * 45];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = centre[0] + Math.sin(a) * 30, z = centre[1] + Math.cos(a) * 30;
    const id = sim.addCar({ position: [x, w.heightAt(x, z), z], headingDeg: (a * 180 / Math.PI + 180) % 360, speed: kmh / 3.6 }, straightLine({ speed: kmh / 3.6 }));
    await aiCarVisual(w, id);
  }
  return `${n} cars driving into each other at ${kmh} km/h, 45 m ahead`;
}

// AI car: J puts one on the road ahead of you (or straight ahead), going your speed, then racing
// along the road the way you're going (physics/ai.js); J again takes it away
async function toggleAiCar(w) {
  const sim = w.sim;
  if (sim.cars.length) { for (const c of [...sim.cars]) sim.removeCar(c.id); return; }
  const b = sim.vehicle.body, p = b.translation(), q = b.rotation(), v = b.linvel();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  const speed = Math.max(0, v.x * fwd.x + v.z * fwd.z);
  let at, driver;
  if (w.roadLines.length) {
    // the road you're nearest, raced the way you're going along it
    let best = null;
    w.roadLines.forEach((line, r) => line.forEach((pt, i) => { const d = (pt.x - p.x) ** 2 + (pt.z - p.z) ** 2; if (!best || d < best.d) best = { d, r, i }; }));
    const road = w.track.roads[best.r], base = w.roadLines[best.r], forwards = fwd.x * base[best.i].tx + fwd.z * base[best.i].tz >= 0;
    const line = forwards ? base : reverseLine(base), m = line.length, i = forwards ? best.i : m - 1 - best.i;
    const ahead = line[road.closed ? (i + 8) % m : Math.min(m - 1, i + 8)];            // 16 m along the road
    at = { position: [ahead.x, w.heightAt(ahead.x, ahead.z), ahead.z], headingDeg: Math.atan2(ahead.tx, ahead.tz) * 180 / Math.PI, speed };
    driver = roadFollower(line, 2, { closed: !!road.closed });
  } else {
    at = { position: [p.x + fwd.x * 16, 0, p.z + fwd.z * 16], headingDeg: Math.atan2(fwd.x, fwd.z) * 180 / Math.PI, speed };
    driver = straightLine();
  }
  const id = sim.addCar(at, driver);
  await aiCarVisual(w, id);
}
// An AI car's look (a red one: its own paint) and its own crash damage — it drives on your car's spec,
// not its mechanical damage; a crash dents it as the same model as yours, by the same rules
async function aiCarVisual(w, id) {
  const sn = shared.session, c = w.sim.cars.find(x => x.id === id);
  c.vehicle.mechanical.enabled = false;
  const vis = await carVisual({ paint: AI_PAINT });
  w.scene.add(vis.group);
  w.others.set(id, vis);
  w.aiDamage.set(id, new CarDamage({ car: sn.garage.car, build: sn.garage.build, view: sn.garage.view, boxes: shared.damageBoxes, rules: sn.db.damage, mode: shared.prefs.damage === 'off' ? 'off' : 'visual' }));
}

function updateOtherCars(w, a, b, alpha, dt = 1 / 60) {
  const byId = new Map((a.others || []).map(o => [o.id, o]));
  for (const [id, vis] of w.others) {
    const ob = b.others?.find(o => o.id === id);
    if (!ob) { dropCar(vis); w.others.delete(id); w.aiDamage.delete(id); w.npcVoices?.get(id)?.h.dispose(); w.npcVoices?.delete(id); continue; }
    const oa = byId.get(id) || ob;
    placeCar(vis, oa, ob, alpha);
    updateCarDetails(vis, oa, ob, alpha);
    if (shared.audio) npcVoice(w, shared.audio, id, ob, dt);
  }
}
// An NPC's (an AI car's) sound: the same as yours, from its own physics and its own parts (its spec), heard through the
// voices for other cars (audio/voices.js: the nearest few in full, the far ones simply)
function npcVoice(w, G, id, ob, dt) {
  w.npcVoices ??= new Map();
  let v = w.npcVoices.get(id);
  if (!v || v.G !== G) {
    const car = w.sim.cars.find(c => c.id === id);
    if (!car) return;
    v = { G, spec: car.vehicle.spec, h: G.voices.add(`npc:${w.file ?? w.name}:${id}`, car.vehicle.spec), turbo: new TurboSpool(), surf: new Float32Array(SURFACES.length) };
    w.npcVoices.set(id, v);
  }
  const e = engineInput(ob.engine, v.spec.engine, { pedal: ob.throttle }), tu = turboInput(v.turbo, v.spec, dt, e.rpm, e.throttle);
  const speed = Math.abs(ob.speed ?? 0), ty = tyreSound(ob.wheels, speed, w.surfaces, G.cfg.tyres), sm = surfaceMix(ob.wheels, w.surfaces, G.cfg.surfaces, speed, v.surf);
  v.h.update({ engine: { ...e, spool: tu.spool, whistle: tu.whistle }, chassis: { speed, ...ty, surf: sm.surf, kerb: sm.kerb, kerbHz: sm.kerbHz } }, { pos: ob.position, vel: ob.velocity });
}
// (a world left: its NPCs' sounds go)
function dropNpcVoices(w) { for (const v of w.npcVoices?.values() ?? []) v.h.dispose(); w.npcVoices?.clear(); }

const liftText = F => F >= 0 ? `+${F.toFixed(0)} N lift` : `${(-F).toFixed(0)} N down`;
// (the drive layout, for the HUD: the diffs, the transfer case, what's locked)
function layoutText(e) {
  const L = e.locks ?? {}, lock = k => L[k] ? ' <b class="off">LOCKED</b>' : '';
  if (e.layout === 'AWD') return `AWD · centre ${e.centre.type} ${Math.round(e.centre.split * 100)}/${Math.round((1 - e.centre.split) * 100)}${lock('centre')} · front ${e.frontDiff.type}${lock('front')} · rear ${e.diffType}${lock('rear')}`;
  if (e.layout === '4WD') return `4WD <b>${e.transfer}</b> · front ${e.frontDiff.type}${lock('front')} · rear ${e.diffType}${lock('rear')}`;
  return `${e.layout ?? 'RWD'} · ${e.diffType} diff${lock(e.layout === 'FWD' ? 'front' : 'rear')}`;
}

// The car as the garage has it: its performance rating and class, mass, centre of mass (the marker
// with G) and the build's fingerprint
// (damage: the setting, the body and the last hit)
function crashLine() {
  const s = shared, d = s.session.damage, c = s.lastCrash, mode = { full: 'full', visual: 'visual only', off: 'off' }[s.prefs.damage ?? 'full'];
  const dents = (d.shell?.dents?.length ?? 0) + Object.values(d.parts).reduce((a, x) => a + x.length, 0), broken = d.shell?.broken?.length ?? 0;
  const last = c && performance.now() - c.at < 15000 ? ` · last hit <b>${c.strength.toFixed(1)}</b> m/s ${c.class} into ${c.material}: ${c.hit?.name ?? ''}${c.losses.length ? ` (${c.losses.map(l => `${l.target === 'engine' ? 'engine' : l.target === 'shell' ? 'body' : l.target.replace(/^socket_/, '')} −${Math.round(l.loss)}`).join(', ')})` : ''}${c.broken.length ? ` · broke ${c.broken.length}` : ''}` : '';
  const st = Object.entries(s.session.attach.states), short = k => k.replace(/^socket_/, '').replace(/_/g, ' ');
  const loose = st.filter(([, x]) => x.state === 'loose').map(([k]) => short(k)), off = st.filter(([, x]) => x.state === 'detached').map(([k]) => short(k));
  return `<div class="sub">damage <b>${mode}</b> · body ${Math.round(d.shell?.condition ?? 100)}% · ${dents} dent${dents === 1 ? '' : 's'}${broken ? ` · ${broken} window${broken > 1 ? 's' : ''} / lights broken` : ''}${loose.length ? ` · loose: <b class="off">${loose.join(', ')}</b>` : ''}${off.length ? ` · torn off: <b class="off">${off.join(', ')}</b>` : ''}${last}</div>`;
}
function garageLine() {
  const st = shared.session.stats, t = st.totals, S = shared.spec, c = S.centreOfMass;
  return `<div class="sub">garage: rating <b>${t?.rating ? `${t.rating.index} ${t.rating.class}` : '–'}</b> · <b>${Math.round(S.mass)}</b> kg · centre of mass ${c.map(x => (Math.abs(x) < 5e-4 ? 0 : x).toFixed(3)).join(', ')} (${t?.centreOfMassHeight != null ? `${(t.centreOfMassHeight * 1000).toFixed(0)} mm up` : ''}) · wheels ${t?.wheel?.label ?? ''} ${(S.wheels.radius * 1000).toFixed(0)} mm · build <b>${shared.session.fingerprint}</b>${shared.session.debugMode ? ' · <b class="off">DEBUG: garage changes while driving</b>' : ''}</div>`;
}
