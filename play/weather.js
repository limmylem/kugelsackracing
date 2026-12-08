// The open world's weather in the game (physics/weather.js works it out; data/weather.json; docs/WEATHER.md): every
// car's tyres on the road it leaves (wet, standing water, snow, ice — sim.setWeather), the wind on the cars, the sky
// (cloud, a storm's lightning), the fog, rain and snow falling round the camera, the ground wet or white, its sounds,
// and a little panel on the screen saying what it's doing, what the road's like, and what's coming.
//
//   const WX = await createWorldWeather({ THREE, w, shared })   (the open world: a Map v3/v4/v5 region)
//   WX.frame(seconds)   each frame        WX.look   (the daylight's: cloud, flash, snow cover — testtrack/test-scene.js)
//   WX.force('snow')    (the console: kr.weather('snow') — that weather now, the road as it would be after a while of it)
//   WX.dispose()

import { forecast, createRoad, wheelGrip, typicalGrip } from '../physics/weather.js';
import { createRain, createSnow } from '../track/weather.js';
import { materials } from '../map/build/render/objects.js';
import { audioSystem } from '../audio/system.js';
import { t } from '../ui/i18n.js';
import { units } from '../ui/units.js';

let cfgP = null;
const config = () => cfgP ??= fetch('data/weather.json', { cache: 'no-cache' }).then(r => r.json());

// the region a world is (its manifest's folder: assets/map/<region>/…)
export const regionOf = manifest => /assets\/map\/([a-z0-9_-]+)\//i.exec(manifest ?? '')?.[1] ?? 'default';

// (the sound's voices, one for the game: rain and wind on the environment's bus)
let voice = null;
// (another world's on screen — a generated track, a test world: no open-world weather shown or heard)
export function weatherIdle() {
  const box = globalThis.document?.getElementById('weatherBox');
  if (box && box.style.display !== 'none') box.style.display = 'none';
  if (voice && !voice.idle) { const tt = voice.ctx.currentTime; voice.rainG.gain.setTargetAtTime(0, tt, 0.3); voice.windG.gain.setTargetAtTime(0, tt, 0.3); voice.idle = true; }
}

export async function createWorldWeather({ THREE, w, shared }) {
  const cfg = await config();
  const region = regionOf(w.track?.mapV3?.manifest);
  const sim = w.sim;
  let mode = null, F = null, forced = null;
  const road = createRoad(cfg);
  const hours = () => shared.timeOverride ?? shared.prefs?.timeOfDay ?? 13;
  const altitude = () => (sim.vehicle.altitudeBase ?? 0) + (sim.vehicle.body?.translation().y ?? 0);
  const sunAt = () => 1 - (w.light?.night ?? 0);
  // the weather now: the forecast's, or one forced from the console
  const now = (ms = Date.now()) => {
    const W = F.at(ms, { hours: hours(), altitude: altitude() });
    if (!forced) return W;
    const K = cfg.kinds[forced];
    return { ...W, kind: forced, icon: K.icon, cloud: K.cloud ?? 0, fog: K.fog ?? 0, rain: K.rain ?? 0, snow: K.snow ?? 0, ice: K.ice ?? 0, wind: ((K.wind?.[0] ?? 2) + (K.wind?.[1] ?? 5)) / 2, gust: K.gust ?? 0.3, temp: ((K.temp?.[0] ?? 10) + (K.temp?.[1] ?? 20)) / 2, lightning: !!K.lightning, next: null };
  };
  const start = m => {
    mode = m; F = forecast(cfg, { region, mode });
    road.settle(F, Date.now(), { hours: hours(), altitude: altitude() }, sunAt);
  };
  // (the mode: the settings' — or the address's, ?weather=clear / seasons / mixed, or a kind: ?weather=snow; a browser
  // driven by the automated tests clear, unless the address says otherwise, so their races and timings stay the same)
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('weather');
  const fixed = cfg.modes.includes(asked) ? asked : cfg.kinds[asked] ? 'mixed' : globalThis.navigator?.webdriver ? 'clear' : null;
  const modeWanted = () => fixed ?? (cfg.modes.includes(shared.prefs?.weather) ? shared.prefs.weather : 'mixed');
  start(modeWanted());

  // every car's tyres: the weather where each is (in the world's own frame, so the puddles stay put as the world's
  // origin moves)
  const toWorld = (x, z) => w.stream ? w.stream.toWorld(x, z) : [x, z];
  const tyreAt = (x, z, surface, speed, compound, width) => { const [wx, wz] = toWorld(x, z); return wheelGrip(cfg, road, { surface, compound, width, speed, x: wx, z: wz }); };
  sim.setWeather(tyreAt, typicalGrip(cfg, road));

  // ---- the look ----
  const rain = createRain(THREE, w.scene, { rate: 0, max: 5200 });
  rain.setRate(0);
  const snow = createSnow(THREE, w.scene);
  const fog0 = { near: w.scene.fog.near, far: w.scene.fog.far };
  const M = materials(), ground = ['terrain', 'cover', 'paved', 'roofs'].map(k => M[k]).filter(Boolean), roads = ['roads', 'roadsV4', 'roadsV5', 'markings', 'paved'].map(k => M[k]).filter(Boolean);
  const keep = new Map([...ground, ...roads].map(m => [m, { colour: m.color.clone(), emissive: m.emissive?.clone() ?? null }]));
  const look = { key: '', cloud: 0, snowCover: 0, flash: 0, fog: 0 };
  let lastLook = '';
  function dress(W) {
    // the fog: a clear day's distance to a thick fog's ~150 m
    const f = Math.max(W.fog, Math.min(1, W.snow / 6) * 0.8);
    const far = fog0.far * Math.pow(150 / fog0.far, Math.pow(f, 0.8)), near = Math.min(fog0.near, far * (f > 0.05 ? 0.06 : 1));
    w.scene.fog.far = far; w.scene.fog.near = near;
    // the ground: wet (darker, a cool sheen), white with snow
    const wet = Math.min(1, road.water / 0.4), cover = Math.min(1, road.snow / 0.6), frost = road.ice * 0.25, day = sunAt();   // (grass and roofs go white before the road does)
    const key = `${Math.round(wet * 10)}:${Math.round(cover * 10)}:${Math.round(frost * 10)}:${Math.round(day * 5)}`;
    if (key !== lastLook) {
      lastLook = key;
      for (const [m, k] of keep) {
        const isRoad = roads.includes(m), white = Math.max(isRoad ? Math.min(1, road.snow / 1.5) * 0.85 : cover, frost), lit = 0.2 + 0.8 * day;
        m.color.copy(k.colour).multiplyScalar((isRoad ? 1 - 0.38 * wet : 1 - 0.15 * wet) * (1 - 0.72 * white));
        if (m.emissive) { m.emissive.copy(k.emissive ?? new THREE.Color(0)); m.emissive.r += (isRoad ? 0.045 : 0) * wet + 0.74 * white * lit; m.emissive.g += (isRoad ? 0.06 : 0) * wet + 0.77 * white * lit; m.emissive.b += (isRoad ? 0.085 : 0) * wet + 0.82 * white * lit; }
      }
    }
    look.cloud = W.cloud; look.snowCover = cover; look.fog = f;
    look.key = `${Math.round(W.cloud * 20)}:${Math.round(cover * 5)}:${Math.round(look.flash * 10)}`;
  }

  // ---- the sound: rain, wind, thunder ----
  function sound(W, wind, dt) {
    const A = audioSystem();
    if (!A) return;
    if (!voice) {
      const ctx = A.ctx, len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) { const x = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * x; d[i] = x * 0.6 + b * 3; }
      const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
      const rainF = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 3200, Q: 0.4 }), rainG = new GainNode(ctx, { gain: 0 });
      const windF = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 380, Q: 0.9 }), windG = new GainNode(ctx, { gain: 0 });
      src.connect(rainF).connect(rainG).connect(A.bus.environment);
      src.connect(windF).connect(windG).connect(A.bus.environment);
      src.start();
      voice = { ctx, rainG, windG, windF };
    }
    voice.idle = false;
    const tt = voice.ctx.currentTime, speed = Math.hypot(wind[0], wind[2]);
    voice.rainG.gain.setTargetAtTime(Math.min(0.5, 0.11 * Math.sqrt(W.rain) + 0.03 * Math.sqrt(W.snow * 0.3)), tt, 0.4);
    voice.windG.gain.setTargetAtTime(Math.min(0.5, 0.0009 * speed * speed), tt, 0.3);
    voice.windF.frequency.setTargetAtTime(220 + 30 * speed, tt, 0.3);
  }
  function thunder(delay, big) {
    const A = audioSystem();
    if (!A) return;
    const ctx = A.ctx, len = Math.round(ctx.sampleRate * 4), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = 0.985 * b + 0.015 * (Math.random() * 2 - 1); const k = i / len; d[i] = b * 6 * (k < 0.02 ? k / 0.02 : Math.exp(-3 * (k - 0.02))) * (1 + 0.6 * Math.sin(i / 2400)); }
    const src = new AudioBufferSourceNode(ctx, { buffer: buf }), f = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: big ? 260 : 160 }), g = new GainNode(ctx, { gain: big ? 0.9 : 0.5 });
    src.connect(f).connect(g).connect(A.bus.environment);
    src.start(ctx.currentTime + delay);
  }

  // ---- the panel: the weather, the road, what's coming ----
  const box = document.createElement('div');
  box.id = 'weatherBox';
  box.style.cssText = 'position:fixed;top:300px;right:12px;width:196px;box-sizing:border-box;z-index:21;color:#fff;background:rgba(10,14,20,.55);border-radius:10px;padding:6px 11px;font:13px/1.35 Barlow,system-ui,sans-serif;text-shadow:0 1px 2px #000a;pointer-events:none;text-align:center;font-size:12.5px';
  document.body.append(box);
  let shown = '', panelAt = 0, flashT = 0, nextBolt = 4 + Math.random() * 10;
  const ROAD = () => road.ice > 0.15 ? 'ice' : road.snow > 0.5 ? 'snow' : road.water > 1.2 ? 'flooded' : road.water > 0.25 ? 'wet' : road.water > 0.04 ? 'damp' : null;
  function panel(W, aquaplaning) {
    const U = units({ system: shared.prefs?.units ?? 'auto' }), r = ROAD();
    const lines = [`<b>${W.icon} ${t(`weather.kind.${W.kind}`)}</b> · ${U.temperature(W.temp).text}`];
    if (aquaplaning) lines.push(`<span style="color:#ff8a6a;font-weight:700">${t('weather.aquaplaning')}</span>`);
    else if (r) lines.push(`<span style="color:${r === 'ice' || r === 'flooded' ? '#ffb48a' : '#bfe0ff'}">${t(`weather.road.${r}`)}</span>`);
    if (W.next && !forced) lines.push(`<span style="opacity:.75">${`${W.next.icon} ` + t('weather.next', { kind: t(`weather.kind.${W.next.kind}`), minutes: Math.max(1, Math.round(W.next.inMs / 60000)) })}</span>`);
    const html = lines.join('<br>');
    if (html !== shown) { box.innerHTML = html; shown = html; }
    // (on the right, under the minimap and the place you're at — clear of the directions and the banners at the top
    // centre: play/turnHud.js)
    const under = w.whereBox?.getBoundingClientRect?.(), top = under && under.height ? Math.round(under.bottom + 8) : 300;
    if (box.style.top !== `${top}px`) box.style.top = `${top}px`;
  }

  const api = {
    region, look, road,
    get mode() { return mode; },
    get now() { return api.last; },
    last: null,
    frame(seconds) {
      const want = modeWanted();
      if (want !== mode) { forced = null; start(want); }
      const ms = Date.now(), W = api.last = now(ms);
      road.step(Math.min(seconds, 0.25), W, sunAt());
      // the wind on every car (gusting), the smoke and dust blown with it
      const wind = F.windAt(W, ms);
      for (const v of [sim.vehicle, ...(sim.cars ?? []).map(c => c.vehicle)]) if (v) { v.worldWind = [...wind]; v.wind = v.worldWind; }
      w.weatherWind = wind;
      // the NPCs' plans: the grip a driver can count on (every second or so)
      if ((api.typAt = (api.typAt ?? 0) - seconds) <= 0) { api.typAt = 1; sim.weatherGrip = typicalGrip(cfg, road); }
      // rain and snow falling
      rain.setRate(W.rain > 0.05 ? Math.min(5200, 260 * W.rain ** 0.75) : 0); rain.setWind(wind[0], wind[2]); rain.update(w.camera, seconds);
      snow.setRate(Math.min(1, W.snow / 6)); snow.setWind(wind[0], wind[2]); snow.update(w.camera, seconds);
      // a storm's lightning: a flash, the thunder after it (the nearer, the sooner and louder)
      if (W.lightning) {
        nextBolt -= seconds;
        if (nextBolt <= 0) { nextBolt = 6 + Math.random() * 22; flashT = 0.35; const km = 0.5 + Math.random() * 5; thunder(km / 0.343, km < 1.5); }
      }
      flashT = Math.max(0, flashT - seconds);
      look.flash = flashT > 0 ? (flashT > 0.25 || (flashT > 0.1 && flashT < 0.16) ? 1 : 0.3) : 0;
      dress(W);
      sound(W, wind, seconds);
      if ((panelAt -= seconds) <= 0) {
        panelAt = 0.25;
        const aqua = sim.vehicle.wheels?.some(x => x.grounded && x.aquaplane > 0.35);
        panel(W, aqua);
      }
      box.style.display = shared.panel?.open ? 'none' : '';
    },
    // (the console: that weather now, and the road as it'd be after a while of it — null: back to the forecast)
    force(kind = null) {
      forced = kind && cfg.kinds[kind] ? kind : null;
      if (forced) { const W = now(); road.water = road.snow = road.ice = 0; for (let i = 0; i < 40; i++) road.step(30, W, sunAt()); }
      else road.settle(F, Date.now(), { hours: hours(), altitude: altitude() }, sunAt);
      lastLook = '';
      return forced ?? mode;
    },
    // (for the tests and the console: the forecast's next few hours)
    outlook(hoursAhead = 3) { const out = []; for (let ms = Date.now(); ms < Date.now() + hoursAhead * 3600000; ms += 60000) { const W = F.at(ms, { hours: hours() }); if (out.at(-1)?.kind !== W.kind) out.push({ at: new Date(ms).toISOString(), kind: W.kind }); } return out; },
    dispose() {
      sim.setWeather(null);
      for (const v of [sim.vehicle, ...(sim.cars ?? []).map(c => c.vehicle)]) if (v) { v.worldWind = undefined; v.wind = v.spec?.aero?.wind ? [...v.spec.aero.wind] : [0, 0, 0]; }
      rain.dispose(); snow.dispose(); box.remove();
      w.scene.fog.near = fog0.near; w.scene.fog.far = fog0.far;
      for (const [m, k] of keep) { m.color.copy(k.colour); if (m.emissive && k.emissive) m.emissive.copy(k.emissive); }
      weatherIdle();
    },
  };
  if (cfg.kinds[asked]) api.force(asked);
  globalThis.kr ??= {};
  globalThis.kr.weather = kind => api.force(kind);
  globalThis.kr.weatherNow = () => ({ ...api.last, road: { water: road.water, snow: road.snow, ice: road.ice }, mode, region });
  return api;
}
