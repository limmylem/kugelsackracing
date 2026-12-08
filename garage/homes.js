// Your own garages (docs/HOMES.md): the rules, pure — how many you may have at your level, what each costs, a garage's
// levels and what they unlock, its room inside and where its decorations can go. The player service keeps them
// (garage/player/service.js buyHome and the rest), garage/homeSite.js says where one may be built, play/homes.js puts
// them in the world and garage/homeDecor.js dresses the workshop inside. The settings: data/homes.json (db.homes).
//
// A garage in the save (profile.homes, a list):
//   { id, name, region, location: { lat, lon, alt, heading, altFrom: 'road' }, level, paid, built,
//     theme: { floor, walls, neon }, decor: { spotId: decorId } }
// What's bought for them all (profile.decor): { box: { decorId: count not on a spot }, themes: ['floor.checker', …] }

export const homesOf = db => db?.homes ?? null;
const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(n)));

// how many garages a player level lets you have (each slot's level reached), at most max
export function homesAllowed(cfg, level) {
  if (!cfg) return 0;
  return Math.min(cfg.max ?? 3, (cfg.slots ?? []).filter(s => level >= s.level).length);
}
// the next garage you could buy: { index, level, price, open (your level's there) } — null: you have them all
export function nextHome(cfg, profile, level) {
  if (!cfg) return null;
  const have = profile?.homes?.length ?? 0, s = cfg.slots?.[have];
  if (!s || have >= (cfg.max ?? 3)) return null;
  return { index: have, level: s.level, price: s.price, open: level >= s.level };
}
// a garage's level and the one after it (null: as high as it goes)
export const levelDef = (cfg, n) => cfg?.levels?.find(l => l.level === n) ?? cfg?.levels?.[0] ?? null;
export const nextLevel = (cfg, home) => cfg?.levels?.find(l => l.level === (home?.level ?? 1) + 1) ?? null;
export const maxLevel = cfg => Math.max(1, ...(cfg?.levels ?? []).map(l => l.level));
export const perksOf = (cfg, home) => new Set(levelDef(cfg, home?.level ?? 1)?.perks ?? []);
export const roomOf = (cfg, home) => cfg?.rooms?.[levelDef(cfg, home?.level ?? 1)?.room] ?? { width: 14, depth: 18 };
// the car spaces your garages add to the garage's (garage/shop.js capacity)
export const homeSpaces = (cfg, profile) => (profile?.homes ?? []).reduce((n, h) => n + (levelDef(cfg, h.level)?.cars ?? 0), 0);
// what a garage sells for: of everything paid for it (the garage and its upgrades)
export const homeSellValue = (cfg, home) => Math.floor((home?.paid ?? 0) * (cfg?.sellBack ?? 0.5));

// a name: trimmed, one line, not too long — null: none
export function cleanName(cfg, name) {
  const n = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return n ? n.slice(0, cfg?.nameMax ?? 22) : null;
}
export const defaultTheme = cfg => ({
  floor: Object.keys(cfg?.themes?.floor ?? { concrete: 1 })[0],
  walls: Object.keys(cfg?.themes?.walls ?? { workshop: 1 })[0],
  neon: Object.keys(cfg?.themes?.neon ?? { cyan: 1 })[0],
});
// a theme you may put on: bought (or free), and the garage's level is high enough → null, else why not
export function themeLock(cfg, profile, home, kind, id) {
  const t = cfg?.themes?.[kind]?.[id];
  if (!t) return 'There\'s no such theme.';
  if ((home?.level ?? 1) < t.level) return `Needs a level ${t.level} garage.`;
  if (kind === 'neon' && !perksOf(cfg, home).has('neon')) return 'Neon comes with a level 2 garage.';
  if (t.price > 0 && !(profile?.decor?.themes ?? []).includes(`${kind}.${id}`)) return 'Not bought yet.';
  return null;
}

// ---------- the room inside, and where things go ----------
// The workshop's room for a garage's level: x across (−width/2 … width/2), z from the back wall to the front (the roller
// door at z = 12: garage/garageScene.js DOOR). The middle is kept clear: the lift's bay, the ROADBOOK's stand and the
// way out through the door. Spots along the walls: on the floor a little out from them, on them at head height; the
// back wall's middle is for the garage's name. Each level has more of them (levels[].spots: half on the floor, half on
// the walls), the first the most in view.
export const FRONT = 12;
const CLEAR = { bayX: 3.6, bookX: 3.9, doorX: 3.4 };
export function spotLayout(room) {
  const W = room.width, back = FRONT - room.depth, floor = [], wall = [];
  const step = 2.6, sideX = W / 2 - 1.15, backZ = back + 1.15;
  // floor: the back row (not in front of the name), then down each side
  for (let x = -(W / 2 - 2.4); x <= W / 2 - 2.4 + 1e-6; x += step) if (Math.abs(x) > 1.2) floor.push({ x, z: backZ, rot: 0, wall: 'back' });
  for (let z = back + 2.9; z <= FRONT - 2.6; z += step) for (const s of [-1, 1]) {
    const x = s * sideX;
    if (Math.abs(x) < CLEAR.bayX && Math.abs(z) < 4) continue;
    if (Math.abs(x) < CLEAR.doorX && z > 0) continue;
    floor.push({ x, z, rot: s < 0 ? Math.PI / 2 : -Math.PI / 2, wall: s < 0 ? 'left' : 'right' });
  }
  // the walls, 3 m up: the back (either side of the name), the sides, the front either side of the door
  for (let x = -(W / 2 - 1.8); x <= W / 2 - 1.8 + 1e-6; x += 3.1) if (Math.abs(x) > 2.9) wall.push({ x, z: back + 0.06, y: 3.3, rot: 0, wall: 'back' });
  for (let z = back + 2.2; z <= FRONT - 1.8; z += 3.1) for (const s of [-1, 1]) wall.push({ x: s * (W / 2 - 0.06), z, y: 3.3, rot: s < 0 ? Math.PI / 2 : -Math.PI / 2, wall: s < 0 ? 'left' : 'right' });
  for (const s of [-1, 1]) if (W / 2 - 1.6 > 4.2) wall.push({ x: s * (W / 2 - 2), z: FRONT - 0.06, y: 3.3, rot: Math.PI, wall: 'front' });
  // (the most in view first: the garage's overview camera looks at the back and the left)
  const score = p => (p.wall === 'back' ? 0 : p.wall === 'left' ? 6 : p.wall === 'right' ? 9 : 20) + (p.z - back) * 0.5 + Math.abs(p.x) * 0.15;
  floor.sort((a, b) => score(a) - score(b)); wall.sort((a, b) => score(a) - score(b));
  return { width: W, depth: room.depth, back, floor, wall };
}
// the spots a garage has now: [{ id ('f1', 'w1', …), kind, x, y, z, rot }]
export function spotsOf(cfg, home) {
  const L = spotLayout(roomOf(cfg, home)), n = levelDef(cfg, home?.level ?? 1)?.spots ?? 8;
  const nf = Math.min(L.floor.length, Math.ceil(n / 2)), nw = Math.min(L.wall.length, n - Math.ceil(n / 2));
  return [
    ...L.floor.slice(0, nf).map((p, k) => ({ id: `f${k + 1}`, kind: 'floor', y: 0, ...p })),
    ...L.wall.slice(0, nw).map((p, k) => ({ id: `w${k + 1}`, kind: 'wall', ...p })),
  ];
}

// ---------- a garage's state checked (a save loaded: garage/player/profile.js) ----------
// what doesn't fit the game any more put right: bad places dropped, levels and themes in range, decorations on spots
// that are there and of the right kind (the rest back in the box)
export function cleanHomes(cfg, profile) {
  if (profile.homes === undefined && profile.decor === undefined) return;
  const decor = profile.decor && typeof profile.decor === 'object' ? profile.decor : {};
  const box = {};
  for (const [id, n] of Object.entries(decor.box ?? {})) if (cfg?.decor?.[id] && Number.isFinite(n) && n > 0) box[id] = clampInt(n, 1, 999);
  const themes = [...new Set((Array.isArray(decor.themes) ? decor.themes : []).filter(t => typeof t === 'string' && cfg?.themes?.[t.split('.')[0]]?.[t.split('.')[1]]))];
  const homes = [], seen = new Set();
  for (const h of Array.isArray(profile.homes) ? profile.homes : []) {
    const L = h?.location;
    if (!h || typeof h.id !== 'string' || seen.has(h.id) || !L || !Number.isFinite(L.lat) || !Number.isFinite(L.lon) || Math.abs(L.lat) > 90 || Math.abs(L.lon) > 180) continue;
    seen.add(h.id);
    const level = clampInt(Number.isFinite(h.level) ? h.level : 1, 1, maxLevel(cfg));
    const home = {
      id: h.id, name: cleanName(cfg, h.name) ?? 'My Garage', region: typeof h.region === 'string' ? h.region : null,
      location: { lat: L.lat, lon: L.lon, alt: Number.isFinite(L.alt) ? L.alt : 0, heading: Number.isFinite(L.heading) ? ((L.heading % 360) + 360) % 360 : 0, altFrom: 'road' },
      level, paid: Math.max(0, Number.isFinite(h.paid) ? Math.round(h.paid) : 0), built: typeof h.built === 'string' ? h.built : null,
      theme: { ...defaultTheme(cfg) }, decor: {},
    };
    for (const k of ['floor', 'walls', 'neon']) { const v = h.theme?.[k]; if (cfg?.themes?.[k]?.[v]) home.theme[k] = v; }
    const spots = new Map(spotsOf(cfg, home).map(s => [s.id, s]));
    for (const [spot, id] of Object.entries(h.decor ?? {})) {
      const d = cfg?.decor?.[id];
      if (!d) continue;
      if (spots.get(spot)?.kind === d.kind) home.decor[spot] = id; else box[id] = (box[id] ?? 0) + 1;
    }
    homes.push(home);
  }
  profile.homes = homes.slice(0, cfg?.max ?? 3);
  for (const h of homes.slice(cfg?.max ?? 3)) for (const id of Object.values(h.decor)) box[id] = (box[id] ?? 0) + 1;
  profile.decor = { box, themes };
}
