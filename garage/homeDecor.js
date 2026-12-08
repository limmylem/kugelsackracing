// Your own garage's workshop, dressed (docs/HOMES.md): the room at its level's size (garage/homes.js roomOf) with your
// floor and walls, the neon in your colour, your garage's name over the back wall, your gold medals on a shelf, the
// showroom turntable, and every decoration on its spot (garage/homes.js spotsOf) — all made here, no models to load.
// The editors' garages on the maps keep the plain workshop (garage/garageScene.js #room). Things between the camera and
// the car step out of the way, like the lift's posts.
//
//   const D = createHomeDecor(THREE, scene)    D.set(home, cfg, { trophies })   D.clear()
//   D.showSpots(on, selected)   D.spot(id) → { x, y, z, kind } (where a spot is: the camera goes to look at it)
//   D.frame(dt, camera, target)

import { FRONT, perksOf, roomOf, spotsOf } from './homes.js';

const H = 7;     // m: the room's height (garage/garageScene.js)

// ---------- textures, drawn ----------
function canvasTex(THREE, w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// (a pseudo-random sequence, the same every time: the speckles and the street art don't change between visits)
const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// floors: a canvas a tile of the floor (metres it covers: m), and the material's feel
const FLOORS = {
  concrete: { m: 4, rough: 0.5, metal: 0.05, draw(g, w, h) { g.fillStyle = '#353a40'; g.fillRect(0, 0, w, h); const r = rng(7); for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); } g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h); } },
  checker: { m: 2, rough: 0.35, metal: 0.05, draw(g, w, h) { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111215' : '#e9eaec'; g.fillRect(i * w / 4, j * h / 4, w / 4, h / 4); } } },
  epoxy_red: { m: 3, rough: 0.22, metal: 0.15, draw(g, w, h) { g.fillStyle = '#8e0f18'; g.fillRect(0, 0, w, h); const r = rng(11); for (let i = 0; i < 1800; i++) { g.fillStyle = ['#ff5a5a', '#2a0306', '#ffd0d0', '#4a060c'][Math.floor(r() * 4)]; g.globalAlpha = 0.35; g.fillRect(r() * w, r() * h, 2, 2); } g.globalAlpha = 1; } },
  epoxy_blue: { m: 3, rough: 0.22, metal: 0.15, draw(g, w, h) { g.fillStyle = '#0f1d3d'; g.fillRect(0, 0, w, h); const r = rng(13); for (let i = 0; i < 1800; i++) { g.fillStyle = ['#5a8cff', '#050a1a', '#c8d8ff', '#1b2f63'][Math.floor(r() * 4)]; g.globalAlpha = 0.35; g.fillRect(r() * w, r() * h, 2, 2); } g.globalAlpha = 1; } },
  diamond: { m: 1.2, rough: 0.35, metal: 0.8, draw(g, w, h) { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#8d949c'); gr.addColorStop(1, '#5f666e'); g.fillStyle = gr; g.fillRect(0, 0, w, h); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.save(); g.translate((x + 0.5 + (y % 2) * 0.5) * w / 8, (y + 0.5) * h / 8); g.rotate((y % 2 ? 1 : -1) * 0.75); g.fillStyle = 'rgba(230,236,242,.55)'; g.fillRect(-11, -3, 22, 6); g.fillStyle = 'rgba(30,34,38,.45)'; g.fillRect(-11, 3, 22, 2); g.restore(); } } },
  carbon: { m: 0.8, rough: 0.3, metal: 0.3, draw(g, w, h) { const n = 16, s = w / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const on = ((i + Math.floor(j / 2)) % 2) === 0, gr = on ? g.createLinearGradient(i * s, 0, (i + 1) * s, 0) : g.createLinearGradient(0, j * s, 0, (j + 1) * s); gr.addColorStop(0, '#0d0e10'); gr.addColorStop(0.5, '#3a3d42'); gr.addColorStop(1, '#0d0e10'); g.fillStyle = gr; g.fillRect(i * s, j * s, s, s); } } },
  hex: { m: 2.4, rough: 0.3, metal: 0.2, glow: true, draw(g, w, h, neon) { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); const R = w / 6, dx = R * Math.sqrt(3); g.strokeStyle = neon ?? '#2de2ff'; g.lineWidth = 3; for (let row = -1; row < 6; row++) for (let col = -1; col < 5; col++) { const cx = col * dx + (row % 2 ? dx / 2 : 0), cy = row * R * 1.5; g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g[k ? 'lineTo' : 'moveTo'](cx + R * 0.92 * Math.cos(a), cy + R * 0.92 * Math.sin(a)); } g.closePath(); g.stroke(); } } },
};
// walls: a canvas for 8 m of wall, the room's full height (its bottom: the floor)
const WALLS = {
  workshop: (g, w, h) => { g.fillStyle = '#1e2328'; g.fillRect(0, 0, w, h); g.fillStyle = '#15191d'; g.fillRect(0, h - h * 1.2 / H, w, h * 1.2 / H); g.strokeStyle = 'rgba(255,255,255,.04)'; for (let x = 0; x < w; x += w / 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } g.fillStyle = '#b8932a'; g.fillRect(0, h - h * 1.22 / H, w, 3); },
  brick: (g, w, h) => { g.fillStyle = '#3b2a24'; g.fillRect(0, 0, w, h); const bw = w / 36 * 2, bh = h / 7 / 9; const r = rng(3); for (let y = 0, row = 0; y < h; y += bh, row++) for (let x = (row % 2) * -bw / 2; x < w; x += bw) { const v = 0.75 + r() * 0.3; g.fillStyle = `rgb(${Math.round(150 * v)},${Math.round(62 * v)},${Math.round(44 * v)})`; g.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3); } g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, h - h * 0.4 / H, w, h * 0.4 / H); },
  white: (g, w, h) => { g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, w, h); const s = w / 32; g.fillStyle = '#f2f3f5'; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) g.fillRect(x + 1, y + 1, s - 2, s - 2); g.fillStyle = '#1b1e22'; g.fillRect(0, h - h * 1.2 / H, w, h * 1.2 / H); g.fillStyle = '#e3121e'; g.fillRect(0, h - h * 1.26 / H, w, h * 0.06 / H); },
  stripes: (g, w, h) => { g.fillStyle = '#23272c'; g.fillRect(0, 0, w, h); const y = h - h * 2.6 / H; g.fillStyle = '#e3121e'; g.fillRect(0, y, w, h * 0.42 / H); g.fillStyle = '#f2f4f7'; g.fillRect(0, y + h * 0.5 / H, w, h * 0.14 / H); g.fillStyle = '#1b3fa6'; g.fillRect(0, y + h * 0.7 / H, w, h * 0.22 / H); g.fillStyle = '#16191d'; g.fillRect(0, h - h * 1.2 / H, w, h * 1.2 / H); },
  midnight: (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0b1020'); gr.addColorStop(1, '#151b30'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(120,150,255,.16)'; g.lineWidth = 2; for (let x = 0; x <= w; x += w / 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = h * 0.2; y < h; y += h / 3.5) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } },
  graffiti: (g, w, h) => { g.fillStyle = '#1d1f24'; g.fillRect(0, 0, w, h); const r = rng(29), cols = ['#ff3dbb', '#2de2ff', '#ffc83d', '#5dff6a', '#ff5a1f', '#8a5cff']; for (let i = 0; i < 26; i++) { g.fillStyle = cols[Math.floor(r() * cols.length)]; g.globalAlpha = 0.5 + r() * 0.4; g.beginPath(); g.ellipse(r() * w, h * (0.3 + r() * 0.5), 20 + r() * 70, 10 + r() * 40, r() * 3, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1; g.font = `italic 900 ${h * 0.11}px Saira, Arial Black, sans-serif`; g.textAlign = 'center'; for (const [t, x, c] of [['OGNI', 0.27, '#ffc83d'], ['STRADA', 0.72, '#ff3dbb']]) { g.lineWidth = 10; g.strokeStyle = '#0b0b0d'; g.strokeText(t, w * x, h * 0.58); g.fillStyle = c; g.fillText(t, w * x, h * 0.58); } g.fillStyle = '#111317'; g.fillRect(0, h - h * 1 / H, w, h / H); },
};

// ---------- the decorations: each a group, its foot on the floor (floor ones) or its back on the wall (wall ones),
// facing +z (out into the room) ----------
function decorBuilders(THREE, M, tex) {
  const B = new THREE.BoxGeometry(1, 1, 1), C = new THREE.CylinderGeometry(1, 1, 1, 24);
  const box = (g, m, w, h, d, x, y, z) => { const o = new THREE.Mesh(B, m); o.scale.set(w, h, d); o.position.set(x, y + h / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const cyl = (g, m, r, h, x, y, z, rb = r) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, rb, h, 24), m); o.position.set(x, y + h / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const torus = (g, m, R, r, x, y, z, rx = 0) => { const o = new THREE.Mesh(new THREE.TorusGeometry(R, r, 10, 28), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
  const panel = (g, t, w, h, x, y, z, glow = false) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: !glow, depthWrite: !glow })); o.position.set(x, y, z); g.add(o); return o; };
  // a neon word (glowing tubes drawn on a canvas)
  const neonWord = (word, colour, { w = 1024, h = 300, font = 'italic 900 150px Saira, Arial Black, sans-serif' } = {}) => canvasTex(THREE, w, h, (g) => {
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [blur, alpha] of [[40, 0.7], [18, 0.9], [6, 1]]) { g.shadowColor = colour; g.shadowBlur = blur; g.globalAlpha = alpha; g.strokeStyle = colour; g.lineWidth = 10; g.strokeText(word, w / 2, h / 2); }
    g.shadowBlur = 0; g.globalAlpha = 1; g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.strokeText(word, w / 2, h / 2);
  });
  const N = M.neon;
  return {
    toolchest(g) { box(g, M.red, 1.3, 1.05, 0.6, 0, 0.1, 0); for (let i = 0; i < 6; i++) { box(g, M.chrome, 1.1, 0.02, 0.02, 0, 0.25 + i * 0.15, 0.31); } box(g, M.red, 1.3, 0.55, 0.55, 0, 1.15, -0.02); box(g, M.dark, 1.32, 0.06, 0.62, 0, 1.12, 0); for (const x of [-0.55, 0.55]) for (const z of [-0.22, 0.22]) cyl(g, M.dark, 0.05, 0.1, x, 0, z); },
    tyres(g) { for (let i = 0; i < 4; i++) { const o = torus(g, M.rubber, 0.31, 0.11, 0.03 * (i % 2), 0.11 + i * 0.22, 0, Math.PI / 2); o.receiveShadow = true; } },
    drums(g) { for (const [x, z, c] of [[-0.33, 0, M.blue], [0.33, 0.05, M.red], [0, -0.45, M.yellow]]) { cyl(g, c, 0.29, 0.88, x, 0, z); for (const y of [0.28, 0.6]) torus(g, M.dark, 0.29, 0.015, x, y, z, Math.PI / 2); } },
    cones(g) { for (const [x, z] of [[-0.35, 0.1], [0.3, -0.05], [0, -0.4]]) { box(g, M.orange, 0.36, 0.03, 0.36, x, 0, z); cyl(g, M.orange, 0.025, 0.55, x, 0.03, z, 0.15); cyl(g, M.white, 0.09, 0.1, x, 0.28, z, 0.115); } },
    plant(g) { cyl(g, M.terracotta, 0.24, 0.42, 0, 0, 0, 0.18); cyl(g, M.dirt, 0.22, 0.02, 0, 0.42, 0); cyl(g, M.trunk, 0.04, 1.1, 0, 0.42, 0, 0.06); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, o = new THREE.Mesh(B, M.leaf); o.scale.set(0.16, 0.02, 0.8); o.position.set(Math.cos(a) * 0.32, 1.48 - 0.06, Math.sin(a) * 0.32); o.rotation.set(0.5, -a + Math.PI / 2, 0, 'YXZ'); o.castShadow = true; g.add(o); } },
    workbench(g) { box(g, M.wood, 1.7, 0.08, 0.75, 0, 0.88, 0); for (const x of [-0.78, 0.78]) for (const z of [-0.32, 0.32]) box(g, M.steel, 0.06, 0.88, 0.06, x, 0, z); box(g, M.steel, 1.6, 0.04, 0.65, 0, 0.25, 0); box(g, M.blue, 0.3, 0.2, 0.2, -0.5, 0.96, 0); cyl(g, M.chrome, 0.06, 0.3, 0.4, 0.96, 0.1); box(g, M.red, 0.5, 0.12, 0.25, 0.2, 0.25 + 0.04, 0); },
    sofa(g) { box(g, M.leather, 1.9, 0.42, 0.85, 0, 0.08, 0); box(g, M.leather, 1.9, 0.5, 0.22, 0, 0.5, -0.32); for (const x of [-0.88, 0.88]) box(g, M.leather, 0.18, 0.62, 0.85, x, 0.08, 0); box(g, M.leatherLight, 0.85, 0.12, 0.62, -0.44, 0.5, 0.08); box(g, M.leatherLight, 0.85, 0.12, 0.62, 0.44, 0.5, 0.08); for (const x of [-0.85, 0.85]) for (const z of [-0.35, 0.35]) cyl(g, M.chrome, 0.03, 0.08, x, 0, z); },
    fridge(g) { box(g, M.dark, 0.75, 1.75, 0.7, 0, 0, 0); const glass = box(g, M.glass, 0.6, 1.4, 0.02, 0, 0.22, 0.351); glass.castShadow = false; for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) cyl(g, [M.red, M.blue, M.yellow, M.green][(i + j) % 4], 0.03, 0.12, -0.22 + j * 0.11, 0.3 + i * 0.33, 0.12); const top = box(g, M.white, 0.7, 0.18, 0.02, 0, 1.52, 0.352); top.material = new THREE.MeshBasicMaterial({ map: tex.word('COLD DRINKS', '#e3121e', '#ffffff'), toneMapped: false }); },
    engine(g) { box(g, M.steel, 0.7, 0.05, 0.5, 0, 0, 0); box(g, M.steel, 0.06, 0.65, 0.06, 0, 0.05, 0); box(g, M.engine, 0.7, 0.45, 0.48, 0, 0.62, 0); box(g, M.red, 0.6, 0.1, 0.4, 0, 1.07, 0); for (let i = 0; i < 4; i++) box(g, M.chrome, 0.06, 0.06, 0.2, -0.24 + i * 0.16, 0.9, 0.3); cyl(g, M.dark, 0.13, 0.08, -0.38, 0.7, 0); },
    arcade(g) { box(g, M.dark, 0.85, 1.7, 0.95, 0, 0, -0.1); const s = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.5), new THREE.MeshBasicMaterial({ map: tex.screen(), toneMapped: false })); s.position.set(0, 1.28, 0.38); s.rotation.x = -0.25; g.add(s); const marq = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.2), new THREE.MeshBasicMaterial({ map: tex.word('TURBO RUN', '#ff3dbb', '#0b0b10'), toneMapped: false })); marq.position.set(0, 1.62, 0.36); g.add(marq); box(g, M.dark, 0.85, 0.12, 0.5, 0, 0.85, 0.4); cyl(g, M.rubber, 0.13, 0.04, 0, 0.98, 0.45); box(g, M.steel, 0.2, 0.35, 0.3, 0, 0, 0.75); box(g, N, 0.86, 0.03, 0.03, 0, 1.71, 0.37); },
    jukebox(g) { box(g, M.wood, 0.9, 1.1, 0.6, 0, 0, 0); const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.6, 24, 1, false, -Math.PI / 2, Math.PI), M.wood); arch.rotation.x = Math.PI / 2; arch.rotation.z = Math.PI / 2; arch.position.set(0, 1.1, 0); g.add(arch); const tube = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 24, Math.PI), N); tube.position.set(0, 1.1, 0.31); g.add(tube); box(g, M.glass, 0.6, 0.4, 0.02, 0, 0.55, 0.301); for (let i = 0; i < 5; i++) box(g, [N, M.yellow, M.red][i % 3], 0.08, 0.3, 0.02, -0.3 + i * 0.15, 0.1, 0.305); },
    trophycase(g) { box(g, M.wood, 1.2, 0.2, 0.5, 0, 0, 0); box(g, M.wood, 1.2, 0.1, 0.5, 0, 1.9, 0); const gl = box(g, M.glass, 1.16, 1.7, 0.46, 0, 0.2, 0); gl.castShadow = false; for (const y of [0.7, 1.3]) box(g, M.glass, 1.1, 0.02, 0.42, 0, y, 0); for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) { const x = -0.35 + i * 0.35, y = 0.2 + r * 0.6; cyl(g, M.gold, 0.06, 0.05, x, y, 0); cyl(g, M.gold, 0.02, 0.12, x, y + 0.05, 0); cyl(g, M.gold, 0.1, 0.16, x, y + 0.17, 0, 0.05); } },
    neonpillar(g) { cyl(g, M.dark, 0.25, 0.1, 0, 0, 0); for (let i = 0; i < 3; i++) { const o = cyl(g, N, 0.05, 2.4, Math.cos(i * 2.1) * 0.12, 0.1, Math.sin(i * 2.1) * 0.12); o.castShadow = false; } cyl(g, M.dark, 0.2, 0.08, 0, 2.5, 0); },
    poster_jdm(g) { panel(g, tex.poster(), 1.1, 1.55, 0, 0, 0.02); box(g, M.dark, 1.2, 1.65, 0.03, 0, -0.825, 0); },
    poster_flag(g) { panel(g, tex.flag(), 1.6, 1.0, 0, 0, 0.02); },
    clock(g) { cyl(g, M.dark, 0.38, 0.06, 0, 0, 0).rotation.x = Math.PI / 2; const face = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32), new THREE.MeshBasicMaterial({ map: tex.clock() })); face.position.z = 0.065; g.add(face); g.userData.hands = [0.18, 0.28].map((len, k) => { const h = new THREE.Mesh(B, k ? M.red : M.dark); h.scale.set(0.02, len, 0.01); h.geometry = B; const p = new THREE.Group(); p.position.z = 0.07; h.position.y = len / 2; p.add(h); g.add(p); return p; }); },
    pegboard(g) { box(g, M.peg, 1.8, 1.0, 0.03, 0, -0.5, 0); for (let i = 0; i < 7; i++) { const t = box(g, [M.chrome, M.red, M.chrome, M.blue, M.chrome, M.yellow, M.chrome][i], 0.05, 0.25 + (i % 3) * 0.1, 0.03, -0.75 + i * 0.25, -0.35, 0.04); t.rotation.z = (i % 2 ? 0.2 : -0.1); } cyl(g, M.chrome, 0.1, 0.03, 0.55, -0.4, 0.05).rotation.x = Math.PI / 2; },
    plates(g) { const words = ['OGNI 1', 'FAST 4U', 'NITRO', 'DRIFT', 'GT R1', 'SKID']; words.forEach((w, i) => { const p = panel(g, tex.plate(w, i), 0.52, 0.26, -0.58 + (i % 3) * 0.58, (i < 3 ? 0.18 : -0.18), 0.02); p.rotation.z = (i % 2 ? 0.04 : -0.05); }); },
    tv(g) { box(g, M.dark, 1.9, 1.1, 0.07, 0, -0.55, 0); const s = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshBasicMaterial({ map: tex.screen(1), toneMapped: false })); s.position.z = 0.04; g.add(s); },
    helmets(g) { box(g, M.wood, 1.8, 0.05, 0.32, 0, -0.45, 0.16); for (const [x, m] of [[-0.55, M.red], [0, M.white], [0.55, M.blue]]) { const o = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), m); o.position.set(x, -0.4 + 0.04, 0.17); o.castShadow = true; g.add(o); const v = new THREE.Mesh(new THREE.SphereGeometry(0.172, 20, 8, -0.9, 1.8, 1.0, 0.45), M.visor); v.position.copy(o.position); v.rotation.y = 0; g.add(v); } },
    neon_ogni(g, home) { panel(g, neonWord('OGNI STRADA', home.neonColour ?? '#2de2ff'), 2.4, 0.7, 0, 0, 0.03, true); },
    neon_nitro(g, home) { panel(g, neonWord('NITRO', '#2de2ff'), 1.8, 0.55, 0, 0, 0.03, true); },
    neon_open(g) { panel(g, neonWord('OPEN 24/7', '#ff3dbb', { w: 1024, h: 300, font: '900 140px "Barlow Condensed", Arial Black, sans-serif' }), 1.9, 0.56, 0, 0, 0.03, true); },
    wing(g) { box(g, M.carbon, 2.0, 0.08, 0.36, 0, -0.04, 0.22); for (const x of [-0.98, 0.98]) box(g, M.carbon, 0.04, 0.32, 0.44, x, -0.18, 0.22); for (const x of [-0.5, 0.5]) box(g, M.dark, 0.06, 0.22, 0.1, x, -0.26, 0.06); },
    neon_crown(g) { panel(g, tex.crown(), 1.3, 1.0, 0, 0, 0.03, true); },
  };
}

export function createHomeDecor(THREE, scene) {
  const root = new THREE.Group(); root.name = 'home'; root.visible = false; scene.add(root);
  let built = null, disposables = [], spotMarks = null, sel = null, t = 0, spots = [], movers = [];
  const own = x => { disposables.push(x); return x; };
  const std = (color, o = {}) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...o }));
  const word = (text, fg, bg) => own(canvasTex(THREE, 512, 128, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = 'italic 900 70px Saira, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); }));
  const tex = {
    word,
    screen: (k = 0) => own(canvasTex(THREE, 512, 288, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, k ? '#1b3fa6' : '#2a0b3d'); gr.addColorStop(1, k ? '#0b1020' : '#ff3dbb'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#16181c'; g.beginPath(); g.moveTo(w * 0.42, h * 0.45); g.lineTo(w * 0.58, h * 0.45); g.lineTo(w * 0.9, h); g.lineTo(w * 0.1, h); g.fill(); g.strokeStyle = '#ffc83d'; g.lineWidth = 4; g.setLineDash([18, 16]); g.beginPath(); g.moveTo(w / 2, h * 0.47); g.lineTo(w / 2, h); g.stroke(); g.setLineDash([]); g.fillStyle = '#fff'; g.font = 'italic 900 44px Saira, Arial Black, sans-serif'; g.textAlign = 'center'; g.fillText(k ? 'LIVE · RACE CAM' : 'INSERT COIN', w / 2, h * 0.25); })),
    poster: () => own(canvasTex(THREE, 400, 560, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#120a2a'); gr.addColorStop(0.6, '#ff3dbb'); gr.addColorStop(1, '#ffb02e'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd36b'; g.beginPath(); g.arc(w / 2, h * 0.55, w * 0.28, 0, Math.PI * 2); g.fill(); g.fillStyle = '#120a2a'; for (let i = 0; i < 7; i++) g.fillRect(0, h * 0.55 + i * 14, w, 5); g.fillStyle = '#0b0b10'; g.fillRect(w * 0.12, h * 0.7, w * 0.76, h * 0.08); g.fillRect(w * 0.22, h * 0.64, w * 0.5, h * 0.07); g.fillStyle = '#fff'; g.font = 'italic 900 64px Saira, Arial Black, sans-serif'; g.textAlign = 'center'; g.fillText('NIGHT', w / 2, h * 0.16); g.fillText('RUN', w / 2, h * 0.28); g.font = '700 22px Barlow, Arial, sans-serif'; g.fillText('OGNI STRADA · STREET SERIES', w / 2, h * 0.93); })),
    flag: () => own(canvasTex(THREE, 480, 300, (g, w, h) => { const s = w / 12; for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f5'; const y = j * s * 0.78 + Math.sin(i / 2) * 8; g.fillRect(i * s, y, s, s * 0.78 + 1); } })),
    clock: () => own(canvasTex(THREE, 256, 256, (g, w) => { g.fillStyle = '#f2f3f5'; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill(); g.fillStyle = '#111'; for (let i = 0; i < 12; i++) { g.save(); g.translate(w / 2, w / 2); g.rotate(i * Math.PI / 6); g.fillRect(-3, -w * 0.46, 6, i % 3 ? 14 : 26); g.restore(); } g.fillStyle = '#e3121e'; g.font = 'italic 900 28px Saira, Arial Black, sans-serif'; g.textAlign = 'center'; g.fillText('OGNI', w / 2, w * 0.68); })),
    plate: (text, i) => own(canvasTex(THREE, 256, 128, (g, w, h) => { const bg = ['#f5f3e6', '#ffd23a', '#f5f3e6', '#1b3fa6', '#f5f3e6', '#111'][i % 6], fg = ['#111', '#111', '#1b3fa6', '#fff', '#c8101a', '#ffd23a'][i % 6]; g.fillStyle = '#222'; g.fillRect(0, 0, w, h); g.fillStyle = bg; g.fillRect(5, 5, w - 10, h - 10); g.fillStyle = fg; g.font = '900 58px "Barlow Condensed", Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 3); })),
    crown: () => own(canvasTex(THREE, 512, 400, (g, w, h) => { const c = '#ffc83d'; g.strokeStyle = c; g.lineJoin = 'round'; g.beginPath(); g.moveTo(w * 0.15, h * 0.75); g.lineTo(w * 0.2, h * 0.3); g.lineTo(w * 0.36, h * 0.55); g.lineTo(w * 0.5, h * 0.18); g.lineTo(w * 0.64, h * 0.55); g.lineTo(w * 0.8, h * 0.3); g.lineTo(w * 0.85, h * 0.75); g.closePath(); for (const [b, a] of [[40, 0.7], [16, 0.9], [4, 1]]) { g.shadowColor = c; g.shadowBlur = b; g.globalAlpha = a; g.lineWidth = 12; g.stroke(); } g.shadowBlur = 0; g.globalAlpha = 1; g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); })),
  };

  function clear() {
    showSpots(false);
    for (const o of [...root.children]) root.remove(o);
    for (const d of disposables) d.dispose?.();
    disposables = []; built = null; spots = []; movers = [];
    root.visible = false;
  }

  // the room for a garage, as it is now (cfg: data/homes.json; trophies: the gold medals to show)
  function set(home, cfg, { trophies = 0 } = {}) {
    clear();
    if (!home) return;
    root.visible = true;
    const room = roomOf(cfg, home), W = room.width, D = room.depth, back = FRONT - D, mid = FRONT - D / 2, perks = perksOf(cfg, home);
    const neonColour = cfg.themes?.neon?.[home.theme?.neon]?.colour ?? '#2de2ff';
    const hasNeon = perks.has('neon');
    // the floor: its theme, a tile every m metres
    const F = FLOORS[home.theme?.floor] ?? FLOORS.concrete;
    const ftex = own(canvasTex(THREE, 512, 512, (g, w, h) => F.draw(g, w, h, neonColour)));
    ftex.repeat.set(W / F.m, D / F.m);
    const fmat = std('#ffffff', { map: ftex, roughness: F.rough, metalness: F.metal, ...(F.glow ? { emissive: new THREE.Color(neonColour), emissiveMap: ftex, emissiveIntensity: 0.55 } : {}) });
    const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(W, D)), fmat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.001, mid); floor.receiveShadow = true; root.add(floor);
    // the walls, each facing in (from outside the room you see through it); the ceiling
    const wallTex = len => { const tx = own(canvasTex(THREE, 512, 448, WALLS[home.theme?.walls] ?? WALLS.workshop)); tx.repeat.set(len / 8, 1); return tx; };
    const wall = (len, x, z, rot) => { const m = std('#ffffff', { map: wallTex(len), roughness: 0.85, metalness: 0.02 }); const o = new THREE.Mesh(own(new THREE.PlaneGeometry(len, H)), m); o.position.set(x, H / 2, z); o.rotation.y = rot; o.receiveShadow = true; root.add(o); return o; };
    wall(W, 0, back, 0); wall(D, -W / 2, mid, Math.PI / 2); wall(D, W / 2, mid, -Math.PI / 2); wall(W, 0, FRONT, Math.PI);
    const ceil = new THREE.Mesh(own(new THREE.PlaneGeometry(W, D)), std('#101316', { roughness: 0.95 })); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, mid); root.add(ceil);
    const strip = own(new THREE.MeshBasicMaterial({ color: '#e9eef2' }));
    for (const x of [-2.2, 0, 2.2]) { const m = new THREE.Mesh(own(new THREE.PlaneGeometry(0.18, D - 1)), strip); m.rotation.x = Math.PI / 2; m.position.set(x, H - 0.02, mid); root.add(m); }
    // the neon: strips along the top of the walls and round the floor, in your colour, and their light
    const neonM = own(new THREE.MeshBasicMaterial({ color: neonColour, toneMapped: false }));
    if (hasNeon) {
      const tube = (w, d, x, y, z) => { const o = new THREE.Mesh(own(new THREE.BoxGeometry(w, 0.05, d)), neonM); o.position.set(x, y, z); root.add(o); };
      for (const y of [H - 0.45, 0.04]) { tube(W - 0.3, 0.05, 0, y, back + 0.08); tube(0.05, D - 0.3, -W / 2 + 0.08, y, mid); tube(0.05, D - 0.3, W / 2 - 0.08, y, mid); }
      for (const x of [-W / 2 + 1.5, W / 2 - 1.5]) { const L = new THREE.PointLight(neonColour, 9, 13, 2); L.position.set(x, 4.5, back + 1.5); root.add(L); }
    }
    // your garage's name over the back wall: painted (level 1), neon, or gold letters (the gold perk)
    const gold = perks.has('gold');
    const signTex = own(canvasTex(THREE, 1400, 300, (g, w, h) => {
      const name = String(home.name ?? 'My Garage').toUpperCase();
      let size = 170; g.textAlign = 'center'; g.textBaseline = 'middle';
      const font = s => `italic 900 ${s}px Saira, 'Barlow Condensed', Arial Black, sans-serif`;
      g.font = font(size); while (size > 40 && g.measureText(name).width > w * 0.9) g.font = font(size -= 6);
      if (gold) { const gr = g.createLinearGradient(0, h * 0.2, 0, h * 0.8); gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.45, '#ffc83d'); gr.addColorStop(0.55, '#b9831a'); gr.addColorStop(1, '#ffe28a'); g.shadowColor = '#ffb02e'; g.shadowBlur = 30; g.fillStyle = gr; g.fillText(name, w / 2, h / 2); g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = '#5a3a05'; g.strokeText(name, w / 2, h / 2); }
      else if (hasNeon) { for (const [b, a] of [[44, 0.7], [18, 0.9], [6, 1]]) { g.shadowColor = neonColour; g.shadowBlur = b; g.globalAlpha = a; g.strokeStyle = neonColour; g.lineWidth = 11; g.strokeText(name, w / 2, h / 2); } g.shadowBlur = 0; g.globalAlpha = 1; g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(name, w / 2, h / 2); }
      else { g.fillStyle = '#16191d'; g.fillRect(0, h * 0.12, w, h * 0.76); g.fillStyle = '#e3121e'; g.fillRect(0, h * 0.8, w, h * 0.08); g.fillStyle = '#f2f4f7'; g.fillText(name, w / 2, h / 2 - 6); }
    }));
    const sign = new THREE.Mesh(own(new THREE.PlaneGeometry(Math.min(W - 6, 9), Math.min(W - 6, 9) * 300 / 1400)), own(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: !(gold || hasNeon), depthWrite: false })));
    sign.position.set(0, 4.7, back + 0.05); root.add(sign);
    // the garage's level, a plate under the name
    const lvTex = own(canvasTex(THREE, 256, 96, (g, w, h) => { g.fillStyle = gold ? '#ffc83d' : '#e3121e'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 18); g.fill(); g.fillStyle = gold ? '#2a1d00' : '#fff'; g.font = '900 56px "Barlow Condensed", Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`LEVEL ${home.level}`, w / 2, h / 2 + 2); }));
    const lv = new THREE.Mesh(own(new THREE.PlaneGeometry(1.2, 0.45)), own(new THREE.MeshBasicMaterial({ map: lvTex, transparent: true }))); lv.position.set(0, 3.6, back + 0.05); root.add(lv);
    // your gold medals, cups on a shelf under the name (the trophies perk)
    if (perks.has('trophies')) {
      const shelf = new THREE.Mesh(own(new THREE.BoxGeometry(4.6, 0.06, 0.34)), std('#2b2016', { roughness: 0.6 })); shelf.position.set(0, 2.35, back + 0.17); shelf.castShadow = true; root.add(shelf);
      const goldM = std('#ffc83d', { metalness: 0.95, roughness: 0.22 }), n = Math.min(12, trophies);
      for (let i = 0; i < n; i++) {
        const x = -2.1 + (n > 1 ? i * 4.2 / (n - 1) : 2.1), g = new THREE.Group(); g.position.set(x, 2.38, back + 0.18); root.add(g);
        const s = 0.8 + (i % 3) * 0.18, a = new THREE.Mesh(own(new THREE.CylinderGeometry(0.06 * s, 0.07 * s, 0.05, 16)), goldM); a.position.y = 0.025; g.add(a);
        const b = new THREE.Mesh(own(new THREE.CylinderGeometry(0.015, 0.02, 0.1 * s, 8)), goldM); b.position.y = 0.05 + 0.05 * s; g.add(b);
        const c = new THREE.Mesh(own(new THREE.CylinderGeometry(0.09 * s, 0.04 * s, 0.13 * s, 16)), goldM); c.position.y = 0.1 * s + 0.12 * s; c.castShadow = true; g.add(c);
      }
      if (!n) { const none = new THREE.Mesh(own(new THREE.PlaneGeometry(2.4, 0.3)), own(new THREE.MeshBasicMaterial({ map: word('WIN GOLD TO FILL ME', '#ffc83d', '#16191d'), transparent: true }))); none.position.set(0, 2.6, back + 0.06); root.add(none); }
    }
    // the showroom turntable round the bay (the turntable perk): a ring of lights turning slowly
    if (perks.has('turntable')) {
      const ring = new THREE.Mesh(own(new THREE.RingGeometry(3.2, 3.55, 64)), std('#15171a', { metalness: 0.7, roughness: 0.3 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; root.add(ring);
      const spin = new THREE.Group(); spin.position.y = 0.01; root.add(spin);
      const dotM = own(new THREE.MeshBasicMaterial({ color: gold ? '#ffc83d' : neonColour, toneMapped: false })), dotG = own(new THREE.BoxGeometry(0.22, 0.02, 0.08));
      for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2, d = new THREE.Mesh(dotG, dotM); d.position.set(Math.cos(a) * 3.37, 0, Math.sin(a) * 3.37); d.rotation.y = -a; spin.add(d); }
      movers.push(dt => { spin.rotation.y += dt * 0.35; });
      const spot = new THREE.SpotLight('#ffffff', 22, 14, 0.5, 0.6, 1.4); spot.position.set(0, 6.6, 0.5); spot.target.position.set(0, 0, 0); root.add(spot, spot.target);
    }
    // the decorations on their spots
    const M = {
      red: std('#c8101a', { roughness: 0.4, metalness: 0.3 }), blue: std('#1b3fa6', { roughness: 0.45, metalness: 0.3 }), yellow: std('#f2b705', { roughness: 0.45 }), green: std('#2f9e44', { roughness: 0.5 }), orange: std('#ff6a1a', { roughness: 0.5 }),
      white: std('#eef0f2', { roughness: 0.5 }), dark: std('#1c1f23', { roughness: 0.6, metalness: 0.2 }), chrome: std('#d7dde3', { roughness: 0.15, metalness: 1 }), steel: std('#7c838b', { roughness: 0.4, metalness: 0.7 }),
      rubber: std('#151617', { roughness: 0.9 }), wood: std('#6b4a2c', { roughness: 0.7 }), leather: std('#2a1610', { roughness: 0.45 }), leatherLight: std('#4a2a1c', { roughness: 0.45 }),
      glass: std('#a9d6ff', { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.3 }), terracotta: std('#b0532c', { roughness: 0.8 }), dirt: std('#3a2a1a', { roughness: 1 }), trunk: std('#5a4026', { roughness: 0.9 }), leaf: std('#2f7d3a', { roughness: 0.7, side: THREE.DoubleSide }),
      engine: std('#3d4248', { roughness: 0.35, metalness: 0.8 }), gold: std('#ffc83d', { metalness: 0.95, roughness: 0.22 }), peg: std('#c7b28d', { roughness: 0.85 }), carbon: std('#202226', { roughness: 0.3, metalness: 0.4 }), visor: std('#111418', { roughness: 0.1, metalness: 0.6 }),
      neon: neonM,
    };
    const make = decorBuilders(THREE, M, tex), ctx = { neonColour };
    spots = spotsOf(cfg, home);
    for (const s of spots) {
      const id = home.decor?.[s.id], fn = id && make[id];
      if (!fn) continue;
      const g = new THREE.Group(); g.name = `decor:${s.id}`;
      g.position.set(s.x, s.kind === 'wall' ? s.y : 0, s.z); g.rotation.y = s.rot;
      fn(g, ctx);
      g.traverse(o => { if (o.geometry && !disposables.includes(o.geometry)) disposables.push(o.geometry); if (o.material && !disposables.includes(o.material)) disposables.push(o.material); });
      g.userData.spot = s; root.add(g);
      if (g.userData.hands) movers.push(() => { const d = new Date(), [h, m] = g.userData.hands; h.rotation.z = -((d.getHours() % 12) + d.getMinutes() / 60) * Math.PI / 6; m.rotation.z = -d.getMinutes() * Math.PI / 30; });
    }
    built = { W, D, back, mid };
  }

  // the spots, marked (for decorating): rings on the floor, frames on the walls; the one picked lit and pulsing
  function showSpots(on, selected = null) {
    sel = selected;
    if (spotMarks) { root.remove(spotMarks); spotMarks.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); spotMarks = null; }
    if (!on || !built) return;
    spotMarks = new THREE.Group(); root.add(spotMarks);
    for (const s of spots) {
      const pick = s.id === selected, colour = pick ? '#ffc83d' : '#2de2ff';
      const m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: pick ? 0.95 : 0.45, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
      const o = s.kind === 'floor' ? new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 40), m) : new THREE.Mesh(new THREE.RingGeometry(0.75, 0.84, 4, 1), m);
      if (s.kind === 'floor') { o.rotation.x = -Math.PI / 2; o.position.set(s.x, 0.02, s.z); }
      else { o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.rot, Math.PI / 4); o.translateZ(0.04); }
      o.userData.pick = pick; spotMarks.add(o);
    }
  }

  // where a spot is (the camera's target when it's picked)
  const spot = id => spots.find(s => s.id === id) ?? null;

  const v = new THREE.Vector3();
  function frame(dt, camera, target) {
    if (!built) return;
    t += dt;
    for (const f of movers) f(dt);
    if (spotMarks) for (const o of spotMarks.children) if (o.userData.pick) o.material.opacity = 0.6 + 0.35 * Math.sin(t * 6);
    // (in the way: a decoration between the camera and the car, or on the wall the camera's beyond, hidden)
    const cx = camera.position.x, cz = camera.position.z, out = { left: cx < -built.W / 2 + 0.3, right: cx > built.W / 2 - 0.3, back: cz < built.back + 0.3, front: cz > FRONT - 0.3 };
    for (const g of root.children) {
      const s = g.userData?.spot; if (!s) continue;
      let hide = out[s.wall];
      if (!hide) {
        v.set(s.x, s.kind === 'wall' ? s.y : 0.8, s.z);
        const ax = target.x - cx, az = target.z - cz, L2 = ax * ax + az * az || 1, k = ((v.x - cx) * ax + (v.z - cz) * az) / L2;
        if (k > 0 && k < 0.85) { const px = cx + ax * k, pz = cz + az * k; hide = Math.hypot(v.x - px, v.z - pz) < 1.1 && camera.position.y < 3.5; }
      }
      g.visible = !hide;
    }
  }

  return { set, clear, showSpots, spot, frame, get group() { return root; }, get room() { return built; } };
}
