// The open world's weather (data/weather.json; docs/WEATHER.md): what the sky's doing, what the road's like, and what
// that does to a tyre's grip.
//
//   const F = forecast(cfg, { region, mode })      the weather, the same for everyone at the same moment
//   F.at(ms, { hours, altitude })                   → { kind, name, icon, cloud, fog, rain, snow, wind, gust, windDir,
//                                                       temp, lightning, next: { kind, name, icon, inMs }, blend }
//   const R = createRoad(cfg)                       the road's water, snow and ice, following the weather
//   R.settle(F, ms, opts)  R.step(dt, now)          (settle: the last hour's worked through, so a road's as it'd be)
//   wheelGrip(cfg, R, { surface, compound, width, speed, x, z, temp })
//                                                   → { grip (× the dry grip), rolling (added), aquaplane 0–1, ice 0–1, depth mm }
//
// Nothing here is random: the weather is worked out from the time (in spells of a few minutes, each kind leading to
// the kinds that follow it in real weather — rain to drizzle or a storm, not to a blizzard on a summer's day), so
// every player sees the same sky at the same moment without a server.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a || 1), 0, 1); return t * t * (3 - 2 * t); };

// (a 32-bit hash of numbers and words; and a little seeded generator)
export function hash(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= 0x9e; h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (weights, r) => {
  const list = Object.entries(weights).filter(([, w]) => w > 0), total = list.reduce((a, [, w]) => a + w, 0);
  if (!total) return null;
  let x = r * total;
  for (const [k, w] of list) { x -= w; if (x < 0) return k; }
  return list[list.length - 1][0];
};

// a smooth value noise in the plane (0–1), in cells `cell` metres across
export function noise2(x, z, cell, seed = 0) {
  const gx = x / cell, gz = z / cell, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const v = (i, j) => hash(seed, i, j) / 4294967296;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(v(ix, iz), v(ix + 1, iz), sx), lerp(v(ix, iz + 1), v(ix + 1, iz + 1), sx), sz);
}

const BLOCK_MIN = 360;        // (the spells are worked out six hours at a time)

// The season where a city is (0: the depth of winter, 1: high summer) for a date
export function seasonOf(ms, lat = 40) {
  const d = new Date(ms), start = Date.UTC(d.getUTCFullYear(), 0, 1), day = (ms - start) / 86400000;
  // (the north's warmest around 20 July, the south's around 20 January)
  const peak = lat >= 0 ? 201 : 20;
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * (day - peak) / 365.25);
}

export function forecast(cfg, { region = 'default', mode = 'mixed', seed = 0 } = {}) {
  const K = cfg.kinds, S = cfg.spell, climate = cfg.climates[region] ?? cfg.climates.default;
  const kindsOf = Object.keys(K).filter(k => !k.startsWith('_'));
  const blocks = new Map();
  // which kinds come how often, and how likely each follows another (real seasons: the city's for the date)
  const weightsAt = ms => {
    if (mode === 'seasons') {
      const s = seasonOf(ms, climate.lat), out = {};
      for (const k of kindsOf) out[k] = lerp(climate.winter.weights[k] ?? 0, climate.summer.weights[k] ?? 0, s);
      return out;
    }
    return Object.fromEntries(kindsOf.map(k => [k, K[k].weight ?? 1]));
  };
  const nextOf = (kind, ms, r) => {
    const W = weightsAt(ms), N = K[kind]?.next ?? {}, sum = Object.values(W).reduce((a, b) => a + b, 0) || 1;
    // (the next kind: as the kind leads, × how common each is here — a little chance of any of them besides)
    const w = Object.fromEntries(kindsOf.map(k => [k, (W[k] / sum) * ((N[k] ?? 0) + 0.08)]));
    return pick(w, r) ?? pick(W, r) ?? 'clear';
  };
  // the spells of one six-hour block: [{ kind, start, end (minutes), strength 0–1 }] — its first spell following on
  // from the block before's (worked out from a block before that's own start: enough to make it a fair follow-on)
  const blockOf = (b, depth = 1) => {
    const key = `${b}:${depth}`;
    if (depth === 1 && blocks.has(key)) return blocks.get(key);
    const r = rng(hash(seed, region, mode, b)), t0 = b * BLOCK_MIN, ms0 = t0 * 60000;
    let kind = depth > 0 ? nextOf(blockOf(b - 1, depth - 1).at(-1).kind, ms0, r()) : (pick(weightsAt(ms0), r()) ?? 'clear');
    const out = [];
    for (let t = t0; t < t0 + BLOCK_MIN;) {
      const len = lerp(S.minMinutes, S.maxMinutes, r()), strength = lerp(K[kind].strength ?? 0.45, 1, r());
      out.push({ kind, start: t, end: Math.min(t0 + BLOCK_MIN, t + len), strength, seed: hash(seed, b, t) });
      t += len;
      kind = nextOf(kind, t * 60000, r());
    }
    // (a spell carried across the block's end: the block after starts with the same kind's next — fine, it changes)
    if (depth === 1) { blocks.set(key, out); if (blocks.size > 6) blocks.delete(blocks.keys().next().value); }
    return out;
  };
  const spellAt = tMin => {
    const b = Math.floor(tMin / BLOCK_MIN), list = blockOf(b), i = list.findIndex(s => tMin < s.end);
    const cur = list[i] ?? list.at(-1);
    const prev = i > 0 ? list[i - 1] : blockOf(b - 1).at(-1);
    const next = list[i + 1] ?? blockOf(b + 1)[0];
    return { cur, prev, next };
  };
  // a spell's own numbers (its kind's, at its strength)
  const params = (sp, ms, hours, altitude) => {
    const k = K[sp.kind], r = rng(sp.seed), st = sp.strength;
    let temp;
    if (mode === 'seasons') {
      const s = seasonOf(ms, climate.lat), high = lerp(climate.winter.high, climate.summer.high, s);
      // (the day's warmest about 3 pm, its coolest about 5 am; cloud keeps the day cooler and the night warmer)
      const day = 0.5 - 0.5 * Math.cos(2 * Math.PI * ((hours - 5 + 24) % 24) / 20) * ((hours - 5 + 24) % 24 < 20 ? 1 : -1);
      const swing = climate.swing * (1 - 0.5 * (k.cloud ?? 0));
      temp = high - swing * (1 - day) - (k.rain ? 2.5 : 0) - (k.snow ? 4 : 0) + (r() - 0.5) * 3;
    } else {
      const [lo, hi] = k.temp ?? [10, 20];
      const night = hours < 6 || hours > 20 ? 3 : 0;
      temp = lerp(lo, hi, r()) - night;
    }
    // (a hill's colder than the city below it: 6.5 °C a kilometre)
    temp -= 6.5 * Math.max(0, (altitude ?? climate.altitude ?? 0) - (climate.altitude ?? 0)) / 1000;
    const [w0, w1] = k.wind ?? [2, 5];
    let rain = (k.rain ?? 0) * st, snow = (k.snow ?? 0) * st, ice = k.ice ?? 0, kind = sp.kind;
    // what falls: snow below about freezing, rain above (a mm of rain's about a cm of snow)
    if (rain && temp <= 0.5) { snow += rain; rain = 0; }
    if (snow && temp > 1.5) { rain += snow; snow = 0; kind = kind === 'blizzard' ? 'storm' : 'rain'; }
    if (ice && temp > 1) { ice = 0; kind = 'clear'; }
    return { kind, cloud: k.cloud ?? 0, fog: k.fog ?? 0, rain, snow, ice, wind: lerp(w0, w1, r()), gust: k.gust ?? 0.3, temp, lightning: !!k.lightning && st > 0.5 };
  };
  return {
    region, mode,
    at(ms = Date.now(), { hours = 13, altitude = null } = {}) {
      if (mode === 'clear') return { kind: 'clear', name: K.clear.name, icon: K.clear.icon, cloud: 0, fog: 0, rain: 0, snow: 0, ice: 0, wind: 1.5, gust: 0.2, windDir: 0, temp: mode === 'clear' ? 20 : 20, lightning: false, blend: 1, next: null };
      const tMin = ms / 60000, { cur, prev, next } = spellAt(tMin);
      const a = params(prev, ms, hours, altitude), b = params(cur, ms, hours, altitude);
      const blend = smooth(0, S.blendSeconds / 60, tMin - cur.start);
      const mix = {};
      for (const key of ['cloud', 'fog', 'rain', 'snow', 'ice', 'wind', 'gust', 'temp']) mix[key] = lerp(a[key], b[key], blend);
      const kind = blend < 0.5 ? a.kind : b.kind;
      // the wind's direction: the block's, turning slowly (radians: where it blows toward, from +x toward +z)
      const windDir = (hash(seed, region, 'wind', Math.floor(tMin / BLOCK_MIN)) / 4294967296) * 2 * Math.PI + 0.6 * Math.sin(tMin / 47);
      const nk = params(next, next.start * 60000, hours, altitude).kind;
      return {
        kind, name: K[kind].name, icon: K[kind].icon, ...mix, windDir, lightning: blend < 0.5 ? a.lightning : b.lightning, blend,
        next: nk === kind ? null : { kind: nk, name: K[nk].name, icon: K[nk].icon, inMs: (next.start - tMin) * 60000 },
      };
    },
    // the wind now (m/s, world x and z): its mean, and its gusts (a few seconds each: three slow waves together)
    windAt(W, ms) {
      const s = ms / 1000, g = (Math.sin(s / 3.1 + 1.3) + Math.sin(s / 7.3 + 4.1) + Math.sin(s / 17.9 + 2.2)) / 3;
      const speed = W.wind * (1 + W.gust * (0.6 * g + 0.1));
      const dir = W.windDir + 0.15 * Math.sin(s / 11.3);
      return [Math.cos(dir) * speed, 0, Math.sin(dir) * speed];
    },
  };
}

// The road following the weather: water (mm), snow (cm), ice (the share of the road with ice on it)
export function createRoad(cfg) {
  const R = cfg.road;
  const road = {
    water: 0, snow: 0, ice: 0, temp: 15,
    // (dt seconds of weather W — sun: 0–1, how much sun reaches it)
    step(dt, W, sun = 1) {
      const Wt = R.water, Sn = R.snow, Ic = R.ice;
      this.temp = W.temp;
      const sunny = sun * (1 - W.cloud);
      // water: up toward what the rain keeps on it; then draining and drying
      const target = W.rain > 0 ? Math.min(Wt.maxMm, Wt.fill * W.rain ** Wt.power) : 0;
      if (target > this.water) this.water += (target - this.water) * Math.min(1, dt / (Wt.riseMinutes * 60));
      else {
        const dry = Wt.dryMmPerHour * (1 + Wt.dryPerDegree * Math.max(0, W.temp) + Wt.dryPerWind * W.wind + Wt.drySun * sunny);
        this.water = Math.max(target, this.water - (this.water - target) * Math.min(1, dt / (Wt.drainMinutes * 60)) - (W.temp > 0 ? dry * dt / 3600 : 0));
      }
      // snow: settles below about freezing, melts above (to water)
      if (W.snow > 0 && W.temp <= Sn.settleBelow) this.snow = Math.min(Sn.maxCm, this.snow + W.snow * dt / 3600);
      if (this.snow > 0 && W.temp > 0) {
        const melt = Math.min(this.snow, (Sn.meltCmPerHourPerDegree * W.temp + Sn.meltSun * sunny + 0.3 * W.rain) * dt / 3600);
        this.snow -= melt; this.water = Math.min(Wt.maxMm, this.water + melt * 0.3);
      }
      // ice: water left on the road freezing (and a cold clear night's black ice), thawing above freezing
      if (W.temp <= Ic.freezeBelow) {
        // (a film of 0.4 mm frozen covers the road; less, patches of it)
        const k = Math.min(1, dt / (Ic.freezeMinutes * 60)), frozen = this.water > 0.02 ? this.water * k : 0;
        this.water -= frozen; this.ice = Math.min(1, this.ice + frozen / 0.4);
        if ((W.ice ?? 0) > this.ice) this.ice += (W.ice - this.ice) * k;
      } else if (W.temp > Ic.thawAbove && this.ice > 0) {
        const k = Math.min(1, dt / (Ic.thawMinutes * 60)), gone = this.ice * k;
        this.ice -= gone; this.water = Math.min(Wt.maxMm, this.water + gone * 0.2);
      }
      if (this.ice < 1e-3) this.ice = 0;
      if (this.snow < 1e-3) this.snow = 0;
      if (this.water < 1e-3) this.water = 0;
      return this;
    },
    // the last hour worked through (a road met at the moment's as it would be: wet after rain, snow that's settled)
    settle(F, ms, opts = {}, sun = () => 1) {
      this.water = this.snow = this.ice = 0;
      for (let t = ms - 3600000; t <= ms; t += 30000) this.step(30, F.at(t, opts), sun(t));
      return this;
    },
  };
  return road;
}

// What the weather does to one tyre where it is: its grip (× the dry grip), the rolling resistance added, and how much
// it's aquaplaning, on ice, and how deep the water is under it
const OFFROAD = new Set(['gravel', 'dirt', 'grass', 'sand', 'verge', 'mud', 'snow']);
export function wheelGrip(cfg, road, { surface = 'tarmac', compound = 'road', width = 205, speed = 0, x = 0, z = 0, temp = road.temp } = {}) {
  const G = cfg.grip, C = G.compounds[compound] ?? G.compounds.road, A = cfg.aquaplaning, P = cfg.puddles;
  const off = OFFROAD.has(surface);
  const v = Math.abs(speed);
  let grip = 1, aquaplane = 0, ice = 0, depth = 0;
  // the water under it: the road's, deeper in some patches than others
  if (road.water > 0) {
    const n = noise2(x, z, P.cell, 7);
    depth = road.water * (P.min + (P.max - P.min) * n * n);
    const wet = smooth(0, G.wetMm, depth);
    const wf = G.wet[surface] ?? (off ? 0.7 : G.wet.paved);
    // (a damp road's a little slippery already; a wet one more; this tyre's compound worse or better at it)
    const loss = (1 - (wf >= 1 ? 1 : lerp(G.damp, wf, smooth(0.05, G.wetMm, depth)))) * (wf >= 1 ? 0 : C.wet);
    grip = wf > 1 ? lerp(1, wf, wet) : Math.max(0.15, 1 - loss * Math.min(1, depth / 0.05));
    // a wet road's grip falls with speed (the water's harder to clear from the tread)
    if (!off) grip *= 1 - G.speedLoss * wet * Math.min(1.5, v / G.speedRef);
    // aquaplaning: the tyre riding up on standing water
    if (!off && depth > A.fromMm) {
      const onset = A.onsetSpeed * C.aquaplane * (A.refMm / depth) ** A.depthPower * (A.refWidth / width) ** A.widthPower;
      aquaplane = smooth(onset, onset * A.fullAt, v) * Math.min(1, (depth - A.fromMm) / 0.6);
      grip *= 1 - A.loss * aquaplane;
    }
  }
  // snow on the ground
  const cover = smooth(0.3, 1.5, road.snow);
  if (cover > 0) grip = lerp(grip, Math.min(0.6, (off ? G.snowOffroad : G.snow) * C.snow), cover);
  // ice, in patches (black ice: more of the road as there's more of it)
  if (road.ice > 0) {
    const n = noise2(x, z, P.iceCell, 13);
    ice = smooth(1 - road.ice - 0.08, 1 - road.ice + 0.08, n) * (off ? 0.4 : 1) * (1 - cover * 0.6);
    if (ice > 0) grip = lerp(grip, G.ice * C.ice, ice);
  }
  // a performance tyre in the cold: harder, less grip
  if (temp < G.warmBelow) grip *= 1 - Math.min(G.coldMax, G.coldLoss * (C.cold ?? 0) * (G.warmBelow - temp));
  const rolling = (off ? 0.5 : 1) * cfg.rolling.perMmWater * depth + cfg.rolling.perCmSnow * road.snow;
  return { grip, rolling, aquaplane, ice, depth };
}

// The grip a driver can count on here, on the whole (for the NPCs' plans and the like): a road tyre on tarmac, slowly
export function typicalGrip(cfg, road) {
  let sum = 0, n = 0;
  for (let i = 0; i < 16; i++) { sum += wheelGrip(cfg, road, { speed: 20, x: i * 37.3, z: i * 11.9 }).grip; n++; }
  return sum / n;
}
