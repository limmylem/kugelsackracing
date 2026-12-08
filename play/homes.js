// Your own garages in the world (docs/HOMES.md): each one you own in this region, built beside its road like the map's
// garages (play/garageBuilding.js — in your name and colours, drawn and solid for you alone: nobody else sees it), and
// driving through it opens your garage, dressed as you left it. The My garages panel (the dock's tile): your garages,
// the ones your level has opened (data/homes.json slots) and building one — drive to an open stretch of road, see the
// building where it would stand (green: it fits; red: why not, garage/homeSite.js), build. Find a spot looks along the
// roads round you for the nearest place that fits and routes you there.
//
//   const H = createHomes({ THREE, RAPIER, w, shared, onGarage(item, side, building), busy(), travel(lat, lon, heading), guide })
//   H.frame(dt)   H.open() / H.close()   H.nearestTow(lat, lon) → { item, km, out } (a garage with the tows perk)   H.dispose()

import { createGarageBuilding, garageFrame, groundOf, inLane, DIMS } from './garageBuilding.js';
import { fitGarage } from './garageFit.js';
import { siteCheck, tileObstacles, OBSTACLE_CELL } from '../garage/homeSite.js';
import { homesAllowed, homesOf, nextHome, perksOf, levelDef } from '../garage/homes.js';
import { levelOf } from '../quest/rules.js';
import { t } from '../ui/i18n.js';

const BUILD_M = 900, DROP_M = 1300, CHECK_S = 0.3, SEARCH_M = 900;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const metres = (a, b) => { const k = Math.PI / 180, x = (b.lon - a.lon) * k * Math.cos((a.lat + b.lat) / 2 * k), y = (b.lat - a.lat) * k; return Math.hypot(x, y) * 6371000; };

const CSS = `
#homesPanel { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 62; width: min(760px, calc(100vw - 24px)); max-height: calc(100vh - 40px); overflow: auto; color: #f2f4f7;
  background: linear-gradient(180deg, rgba(16,17,21,.97), rgba(8,9,11,.97)); border: 1px solid rgba(255,255,255,.1); border-radius: 18px; box-shadow: 0 30px 80px rgba(0,0,0,.6); font: 500 13px/1.4 Barlow, system-ui, sans-serif; animation: hpIn .22s ease-out; }
@keyframes hpIn { from { transform: translate(-50%, -46%); opacity: 0; } }
#homesPanel::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 4px; border-radius: 18px 18px 0 0; background: linear-gradient(90deg, #e3121e, #ffc83d); }
#homesPanel header { padding: 22px 24px 8px; display: flex; align-items: flex-end; gap: 16px; }
#homesPanel h2 { margin: 0; font: italic 900 34px/0.95 Saira, "Barlow Condensed", sans-serif; text-transform: uppercase; letter-spacing: .01em; }
#homesPanel .k { font: 800 10px "JetBrains Mono", monospace; letter-spacing: .16em; color: #ffc83d; text-transform: uppercase; }
#homesPanel .x { overflow: hidden; white-space: nowrap; position: absolute; top: 14px; right: 14px; width: 34px; height: 34px; border: 0; border-radius: 9px; background: rgba(255,255,255,.07); color: #fff; cursor: pointer; font-family: 'Material Symbols Outlined'; font-size: 20px; }
#homesPanel .slots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding: 14px 24px; }
#homesPanel .slot { position: relative; min-height: 230px; border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,.1);
  background: linear-gradient(160deg, rgba(255,255,255,.06), rgba(255,255,255,.02)); }
#homesPanel .slot.own { border-color: rgba(255,200,61,.5); background: radial-gradient(120% 80% at 0% 0%, rgba(255,200,61,.16), transparent 60%), linear-gradient(160deg, #1b1712, #0f0f12); }
#homesPanel .slot.open { border: 1px dashed rgba(45,226,255,.6); background: radial-gradient(120% 80% at 50% 0%, rgba(45,226,255,.12), transparent 65%); }
#homesPanel .slot.locked { opacity: .7; }
#homesPanel .slot .no { font: 800 10px "JetBrains Mono", monospace; letter-spacing: .14em; color: #8b929b; }
#homesPanel .slot .ic { width: 1em; height: 1em; overflow: hidden; white-space: nowrap; font-family: 'Material Symbols Outlined'; font-size: 44px; line-height: 1; color: #ffc83d; }
#homesPanel .slot.open .ic { color: #2de2ff; } #homesPanel .slot.locked .ic { color: #5d636b; }
#homesPanel .slot h3 { margin: 0; font: italic 900 20px/1.05 Saira, sans-serif; text-transform: uppercase; overflow-wrap: anywhere; }
#homesPanel .slot .lv { display: inline-flex; gap: 6px; align-items: center; font: 800 11px "JetBrains Mono", monospace; color: #ffc83d; }
#homesPanel .slot p { margin: 0; color: #a9afb7; font-size: 12px; }
#homesPanel .slot .grow { flex: 1; }
#homesPanel .slot .row { display: flex; gap: 6px; flex-wrap: wrap; }
#homesPanel button.b { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 9px 12px; border-radius: 10px; border: 0; cursor: pointer; font: 800 12px Barlow, sans-serif; letter-spacing: .05em; text-transform: uppercase; color: #fff;
  background: linear-gradient(180deg, #ff4a36, #c40d18); box-shadow: 0 6px 18px rgba(227,18,30,.3); }
#homesPanel button.b.alt { background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.16); box-shadow: none; }
#homesPanel button.b.cy { background: linear-gradient(180deg, #2de2ff, #0f8fb0); color: #04141a; box-shadow: 0 6px 18px rgba(45,226,255,.3); }
#homesPanel button.b:disabled { filter: grayscale(1); opacity: .5; cursor: default; box-shadow: none; }
#homesPanel .tip { margin: 0 24px 20px; padding: 12px 14px; border-radius: 12px; background: rgba(255,255,255,.04); color: #a9afb7; font-size: 12px; display: flex; gap: 10px; }
#homesPanel .tip .ic { flex: none; width: 1em; height: 1em; overflow: hidden; white-space: nowrap; font-family: 'Material Symbols Outlined'; font-size: 20px; color: #2de2ff; }
#homesPanel .msg { margin: 0 24px 10px; padding: 9px 12px; border-radius: 10px; background: rgba(255,90,90,.12); color: #ffb3a8; }
#homesPanel .test { margin: 0 24px 12px; padding: 10px 12px; border-radius: 12px; border: 1px dashed rgba(255,200,61,.4); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: #d9dde2; }
#homesPanel .test .ic { flex: none; width: 1em; height: 1em; overflow: hidden; white-space: nowrap; font-family: 'Material Symbols Outlined'; font-size: 20px; color: #ffc83d; }
#homesPanel .test b { font: 800 11px "JetBrains Mono", monospace; letter-spacing: .12em; text-transform: uppercase; color: #ffc83d; }
#homesPanel .test input { width: 58px; padding: 7px 6px; border-radius: 8px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3); color: #fff; font: 800 14px "JetBrains Mono", monospace; text-align: center; }
#homesPanel .test button.b { padding: 7px 11px; }
#homesPanel .test .grow { flex: 1; }
#homesPanel .test small { flex-basis: 100%; color: #8b929b; }
@media (max-width: 700px) { #homesPanel .slots { grid-template-columns: 1fr; } #homesPanel .slot { min-height: 0; } }
#homeBuild { position: fixed; left: max(12px, calc(50% - 300px)); bottom: 118px; z-index: 46; width: min(480px, calc(100vw - 24px)); color: #f2f4f7; padding: 14px 16px 12px; border-radius: 14px;
  background: rgba(10,11,14,.93); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 16px 40px rgba(0,0,0,.5); font: 500 13px/1.35 Barlow, system-ui, sans-serif; }
#homeBuild::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; border-radius: 14px 0 0 14px; background: var(--st, #8b929b); }
#homeBuild .k { font: 800 10px "JetBrains Mono", monospace; letter-spacing: .16em; color: #ffc83d; text-transform: uppercase; display: flex; justify-content: space-between; }
#homeBuild .st { margin: 6px 0 10px; font-weight: 700; font-size: 14px; display: flex; gap: 8px; align-items: flex-start; }
#homeBuild .st .ic { flex: none; width: 1em; height: 1em; overflow: hidden; white-space: nowrap; font-family: 'Material Symbols Outlined'; font-size: 20px; color: var(--st, #8b929b); }
#homeBuild .row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
#homeBuild input { flex: 1; min-width: 140px; font: 700 13px Barlow, sans-serif; color: #fff; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.18); border-radius: 9px; padding: 8px 10px; text-transform: uppercase; }
#homeBuild button { padding: 8px 12px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.07); color: #fff; cursor: pointer; font: 800 12px Barlow, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
#homeBuild button.go { border: 0; background: linear-gradient(180deg, #5dff6a, #1f9e3a); color: #04140a; }
#homeBuild button:disabled { opacity: .45; cursor: default; }
body.garage-mode #homeBuild, body.kr-in-race #homeBuild, body.garage-mode #homesPanel { display: none !important; }
`;

export function createHomes({ THREE, RAPIER = null, w, shared, onGarage = null, busy = () => false, travel = null, guide = null }) {
  const S = w.stream, P = S.projection, session = shared.session, player = session.player, db = session.db, cfg = homesOf(db);
  const region = (w.track?.mapV3?.manifest ?? '').match(/assets\/map\/([^/]+)\//)?.[1] ?? null;
  const ground = groundOf(S), built = new Map();
  let panel = null, hud = null, placing = null, ghost = null, msg = null, disposed = false;
  if (!document.getElementById('homesCss')) { const s = document.createElement('style'); s.id = 'homesCss'; s.textContent = CSS; document.head.appendChild(s); }

  const money = n => `${db.economy?.currency ?? '$'}${Math.round(n).toLocaleString('en-GB')}`;
  const levelsCfg = () => player.quests?.config?.levels ? player.quests.config : { levels: { base: 400, growth: 0.25, max: 50 } };
  const level = () => levelOf(player.profile?.xp ?? 0, levelsCfg());
  // (for testing, in a game without an account: your level changed here — the server keeps it otherwise)
  const testing = !player.api && typeof player.setLevel === 'function';
  const setLevel = async L => { const r = await player.setLevel(L); if (!r.ok) msg = r.error; renderPanel(); };
  const homes = () => player.profile?.homes ?? [];
  const here = () => homes().filter(h => !h.region || h.region === region);
  const colourOf = h => perksOf(cfg, h).has('gold') ? '#ffc83d' : cfg?.themes?.neon?.[h.theme?.neon]?.colour ?? '#ffc83d';
  const itemOf = h => ({ id: `home:${h.id}`, kind: 'garage', home: true, homeId: h.id, name: h.name, level: h.level, colour: colourOf(h), location: h.location, updated: `${h.name}|${h.level}|${colourOf(h)}` });
  const carAt = () => { const p = w.sim.vehicle.body.translation(), [x, z] = S.toWorld(p.x, p.z), [lat, lon] = P.toLatLon(x, z); return { x, z, lat, lon }; };

  // ---------- your garages, built when near ----------
  function buildingsFrame() {
    const { x: wx, z: wz } = carAt(), want = new Map(here().map(h => [`home:${h.id}`, itemOf(h)]));
    for (const [id, g] of built) {
      const it = want.get(id), d = Math.hypot(g.building.frame.cx - wx, g.building.frame.cz - wz);
      if (!it || it.updated !== g.building.item.updated || d > DROP_M) { g.building.dispose(); built.delete(id); }
    }
    for (const [id, it] of want) {
      if (built.has(id)) continue;
      const [x, z] = P.toXZ(it.location.lat, it.location.lon);
      if (Math.hypot(x - wx, z - wz) < BUILD_M) built.set(id, { building: createGarageBuilding({ THREE, RAPIER, sim: w.sim, stream: S, item: it, ground }), was: null });
    }
    for (const g of built.values()) {
      g.building.settle?.();
      const F = g.building.frame, d = Math.hypot(F.cx - wx, F.cz - wz);
      if (d > 40) { g.was = false; continue; }
      const p = F.local(wx, wz), now = inLane(p);
      if (now && g.was === false && !busy() && !placing && onGarage) { g.was = true; onGarage(g.building.item, g.side ?? -1, g.building); continue; }
      if (!now) g.side = p.z > 0 ? -1 : 1;
      g.was = now;
    }
  }

  // ---------- where a garage may go: the map's roads, buildings and trees, and what else is near ----------
  const obstacles = new WeakMap();
  const T = S.manifest.grid?.tileSize ?? S.manifest.tileSize;
  function occupied(x, z) {
    const i = Math.floor(x / T), j = Math.floor(z / T), e = S.tiles.get(`${i}_${j}`), d = e?.data;
    if (!d) return false;
    let set = obstacles.get(d);
    if (!set) obstacles.set(d, set = tileObstacles(d, i, j, T));
    return set.has(`${Math.floor(x / OBSTACLE_CELL)},${Math.floor(z / OBSTACLE_CELL)}`);
  }
  function avoid(except = null) {
    const out = [];
    for (const it of w.content?.items ?? []) { const [x, z] = P.toXZ(it.location.lat, it.location.lon); out.push({ x, z, kind: it.kind === 'garage' ? 'garage' : 'marker', name: it.name }); }
    for (const h of here()) if (h.id !== except) { const [x, z] = P.toXZ(h.location.lat, h.location.lon); out.push({ x, z, kind: 'home', name: h.name }); }
    const sp = S.manifest.spawn?.xz; if (sp) out.push({ x: sp[0], z: sp[1], kind: 'spawn' });
    return out;
  }
  let N = null;
  const network = () => N ? Promise.resolve(N) : w.questGame?.network?.().then(n => (N = n)) ?? Promise.resolve(null);
  const check = (x, z, side = 0) => siteCheck({ x, z, side, N, ground, occupied, avoid: avoid(), cfg: cfg?.placement, fit: { fitGarage, dims: DIMS } });

  // ---------- building one: the place checked as you drive, the building shown where it would stand ----------
  function showGhost(site, ok) {
    if (!site) { if (ghost) ghost.visible = false; return; }
    if (!ghost) {
      ghost = new THREE.Group();
      const mat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.28, depthWrite: false });
      const line = c => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthTest: false });
      const foot = DIMS, x0 = 4.6, x1 = foot.SIDE + foot.COURT.x1, z0 = -(foot.LANE_END + foot.FAR), z1 = -z0;
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat('#5dff6a')); pad.rotation.x = -Math.PI / 2; pad.position.set((x0 + x1) / 2, 0.35, 0); ghost.add(pad);
      const body = new THREE.Mesh(new THREE.BoxGeometry(foot.SIDE + 18 - (foot.SIDE - 6.6), 6, 26), mat('#5dff6a')); body.position.set(((foot.SIDE - 6.6) + (foot.SIDE + 18)) / 2, 3.2, -0.75); ghost.add(body);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), line('#5dff6a')); edges.position.copy(body.position); ghost.add(edges);
      const rim = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, 0.4, z))), line('#5dff6a')); ghost.add(rim);
      ghost.renderOrder = 10; S.world.add(ghost);
    }
    const c = ok ? '#5dff6a' : '#ff4a3a';
    ghost.traverse(o => o.material?.color?.set(c));
    ghost.visible = true;
    ghost.position.set(site.x, site.h, site.z); ghost.rotation.y = -site.bearing * Math.PI / 180;
  }
  function startPlacing() {
    if (busy()) { msg = 'Finish what you\'re doing first.'; return renderPanel(); }
    const next = nextHome(cfg, player.profile, level());
    if (!next?.open) return;
    close();
    placing = { side: 0, t: CHECK_S, at: null, res: null, name: '', searching: false, found: null, price: next.price };
    hud = document.createElement('div'); hud.id = 'homeBuild'; document.body.appendChild(hud);
    hud.addEventListener('click', onHud); hud.addEventListener('input', e => { if (e.target.matches('input')) placing.name = e.target.value; });
    hud.addEventListener('keydown', e => e.stopPropagation());
    void network().then(() => { if (placing) placing.t = CHECK_S; });
    renderHud();
  }
  function stopPlacing() { placing = null; hud?.remove(); hud = null; showGhost(null); }
  function placingFrame(dt) {
    if (!placing) return;
    if (busy()) { stopPlacing(); return; }
    placing.t += dt;
    const c = carAt();
    if (placing.t < CHECK_S || (placing.at && Math.hypot(c.x - placing.at.x, c.z - placing.at.z) < 1 && placing.at.side === placing.side)) return;
    placing.t = 0; placing.at = { x: c.x, z: c.z, side: placing.side };
    placing.res = check(c.x, c.z, placing.side);
    const shown = placing.res.site ?? (placing.res.ok ? null : ghostTry(c));
    placing.shownSide = shown?.side ?? placing.shownSide ?? 1;
    showGhost(shown, placing.res.ok);
    renderHud();
  }
  // (a red building where it would stand, when the place can be worked out but doesn't fit)
  function ghostTry(c) { const n = N?.nearest(c.x, c.z, { reverseOneway: true, motorways: true, unpaved: true, tunnels: true }, 14); if (!n) return null; const p = N.pointOn(n.seg, n.s), lat = (c.x - n.x) * -p.dz + (c.z - n.z) * p.dx, s = placing.side || (lat < 0 ? -1 : 1), fx = s < 0 ? -p.dx : p.dx, fz = s < 0 ? -p.dz : p.dz; return { x: n.x, z: n.z, h: n.h, side: s, bearing: ((Math.atan2(fx, -fz) * 180 / Math.PI) + 360) % 360 }; }
  function renderHud() {
    if (!hud || !placing) return;
    const r = placing.res, ok = !!r?.ok, st = !r ? 'Looking at the road…' : ok ? (r.reason ?? 'This spot works.') : r.reason;
    hud.style.setProperty('--st', !r ? '#8b929b' : ok ? '#5dff6a' : '#ff4a3a');
    hud.innerHTML = `<div class="k"><span>${esc(t('homes.build.kick', { price: money(placing.price) }))}</span><span>${esc(region ?? '')}</span></div>
      <div class="st"><span class="ic">${!r ? 'hourglass_top' : ok ? 'check_circle' : 'block'}</span><span>${esc(st)}${placing.found ? `<br><small style="color:#2de2ff">${esc(placing.found)}</small>` : ''}</span></div>
      <div class="row"><input maxlength="${cfg?.nameMax ?? 22}" placeholder="${esc(t('homes.build.name'))}" value="${esc(placing.name)}" aria-label="${esc(t('homes.nameLabel'))}">
        <button class="go" data-h="build" ${ok && (player.unlimited || player.profile.money >= placing.price) ? '' : 'disabled'}>${ok && !player.unlimited && player.profile.money < placing.price ? `${esc(money(placing.price - player.profile.money))} more` : t('homes.build.here')}</button>
        <button data-h="side" ${r?.site?.oneway ? 'disabled' : ''}>${esc(t('homes.build.side'))}</button><button data-h="find" ${placing.searching ? 'disabled' : ''}>${esc(t(placing.searching ? 'homes.build.looking' : 'homes.build.find'))}</button><button data-h="cancel">${esc(t('homes.build.cancel'))}</button></div>`;
  }
  async function onHud(e) {
    const b = e.target.closest('[data-h]'); if (!b || b.disabled || !placing) return;
    const a = b.dataset.h;
    if (a === 'cancel') return stopPlacing();
    if (a === 'side') { placing.side = -(placing.shownSide ?? 1); placing.t = CHECK_S; placing.at = null; return; }
    if (a === 'find') return findSpot();
    if (a === 'build') {
      const r = placing.res; if (!r?.ok) return;
      const [lat, lon] = P.toLatLon(r.site.x, r.site.z);
      b.disabled = true;
      const res = await player.buyHome({ name: placing.name, region, location: { lat: Math.round(lat * 1e7) / 1e7, lon: Math.round(lon * 1e7) / 1e7, alt: Math.round(r.site.h * 100) / 100, heading: Math.round(r.site.bearing * 10) / 10 } });
      if (!res.ok) { placing.res = { ok: false, reason: res.error, site: r.site }; renderHud(); return; }
      stopPlacing();
      shared.flash?.show(res.home.name, 'ok', 3, 'your garage is built: drive in through the canopy');
      if (guide?.to?.()?.startsWith?.('homespot')) guide.clear();
    }
  }
  // the nearest place that fits, along the roads round you (the map that's loaded): routed to
  async function findSpot() {
    if (!placing || placing.searching) return;
    placing.searching = true; placing.found = null; renderHud();
    await network();
    const c = carAt(), seen = [], t0 = performance.now();
    let best = null, n = 0;
    const segs = N.segs.filter(sg => { const p = sg.points; for (let k = 0; k < p.length; k += 6) if (Math.hypot(p[k] - c.x, p[k + 1] - c.z) < SEARCH_M) return true; return false; });
    for (const sg of segs) {
      for (let q = 12; q < sg.length - 12; q += 15) {
        const p = N.pointOn(sg, q), d = Math.hypot(p.x - c.x, p.z - c.z);
        if (d > SEARCH_M || (best && d >= best.d)) continue;
        for (const side of [1, -1]) { const r = check(p.x, p.z, side); if (r.ok && (!best || d < best.d)) best = { d, r }; }
        if (++n % 40 === 0 && performance.now() - t0 > 6) { await new Promise(res => setTimeout(res, 0)); if (!placing) return; }
      }
      void seen;
    }
    if (!placing) return;
    placing.searching = false;
    if (!best) { placing.found = `Nothing fits within ${SEARCH_M} m here: try a quieter part of the map.`; renderHud(); return; }
    const [lat, lon] = P.toLatLon(best.r.site.x, best.r.site.z);
    placing.found = `A spot ${Math.round(best.d)} m away: follow the route on the map.`;
    if (guide) await guide.set({ id: `homespot:${Math.round(lat * 1e5)}`, kind: 'garage', name: 'Garage spot', location: { lat, lon } });
    renderHud();
  }

  // ---------- the panel: your garages, the ones your level has opened ----------
  function renderPanel() {
    if (!panel) return;
    const L = level(), have = homes(), max = cfg?.max ?? 3, open = homesAllowed(cfg, L), c = carAt(), maxL = levelsCfg().levels.max ?? 50;
    const slot = k => {
      const h = have[k], s = cfg.slots[k];
      if (h) {
        const same = !h.region || h.region === region, d = same ? metres(c, h.location) : null, perks = perksOf(cfg, h), def = levelDef(cfg, h.level);
        return `<div class="slot own"><span class="no">${esc(t('homes.slot', { n: k + 1 }))}</span><span class="ic">${'home_work'}</span><h3>${esc(h.name)}</h3><span class="lv">${esc(t('homes.lv', { n: h.level }))} · ${'★'.repeat(h.level)}</span>
          <p>${same ? `${d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`} away` : `In ${esc(h.region ?? 'another region')}`} · ${Object.keys(h.decor ?? {}).length}/${def?.spots ?? 0} spots dressed</p><span class="grow"></span>
          <div class="row">${same ? `<button class="b alt" data-p="route:${h.id}">${esc(t('homes.route'))}</button>` : ''}${same && perks.has('travel') ? `<button class="b cy" data-p="go:${h.id}">${esc(t('homes.go'))}</button>` : ''}</div>
          <p style="font-size:11px">${esc((perks.has('travel') ? '' : `${t('homes.travelAt')} `) + t('homes.driveIn'))}</p></div>`;
      }
      if (k < open && k === have.length) return `<div class="slot open"><span class="no">${esc(t('homes.slot', { n: k + 1 }))}</span><span class="ic">${'add_home_work'}</span><h3>${esc(t('homes.buildOne'))}</h3><p>${esc(t('homes.buildOneSub'))}</p><span class="grow"></span>
        <button class="b cy" data-p="build" ${region && (player.unlimited || player.profile.money >= s.price) ? '' : 'disabled'}>${player.unlimited || player.profile.money >= s.price ? `Build · ${esc(money(s.price))}` : `${esc(money(s.price))} · ${esc(money(s.price - player.profile.money))} more`}</button></div>`;
      return `<div class="slot locked"><span class="no">${esc(t('homes.slot', { n: k + 1 }))}</span><span class="ic">${'lock'}</span><h3>${esc(t('homes.levelN', { n: s.level }))}</h3><p>${k < open ? 'Build the one before it first.' : `Opens when you reach level ${s.level} (you're level ${L}).`}</p><span class="grow"></span><p>${esc(money(s.price))}</p></div>`;
    };
    panel.innerHTML = `<button class="x" data-p="close" aria-label="${esc(t('homes.close'))}">${'close'}</button>
      <header><div><div class="k">${esc(t('homes.owned', { n: L, have: have.length, max }))}</div><h2>${esc(t('homes.title'))}</h2></div></header>
      ${msg ? `<div class="msg">${esc(msg)}</div>` : ''}
      <div class="slots">${Array.from({ length: max }, (_, k) => slot(k)).join('')}</div>
      ${testing ? `<div class="test"><span class="ic">${'science'}</span><b>${esc(t('homes.test'))}</b><span class="grow"></span>
        <button class="b alt" data-p="lvl:-1" ${L <= 1 ? 'disabled' : ''} aria-label="-1">${'−'}</button><input type="number" min="1" max="${maxL}" value="${L}" data-lvl aria-label="${esc(t('homes.test'))}"><button class="b alt" data-p="lvl:+1" ${L >= maxL ? 'disabled' : ''} aria-label="+1">${'+'}</button>
        <button class="b alt" data-p="lvl:max" ${L >= maxL ? 'disabled' : ''}>${esc(t('homes.testMax'))}</button><small>${esc(t('homes.testTip'))}</small></div>` : ''}
      <div class="tip"><span class="ic">${'tips_and_updates'}</span><span>${esc(t('homes.tip'))}</span></div>`;
  }
  async function onPanel(e) {
    const b = e.target.closest('[data-p]'); if (!b || b.disabled) return;
    const [a, id] = b.dataset.p.split(':'), h = homes().find(x => x.id === id);
    msg = null;
    if (a === 'close') return close();
    if (a === 'build') return startPlacing();
    if (a === 'lvl') { const L = level(); return setLevel(id === 'max' ? levelsCfg().levels.max ?? 50 : L + Number(id)); }
    if (a === 'route' && h && guide) { await guide.set({ id: `home:${h.id}`, kind: 'garage', name: h.name, location: h.location }); close(); return; }
    if (a === 'go' && h && travel) {
      if (busy()) { msg = 'Finish what you\'re doing first.'; return renderPanel(); }
      const g = built.get(`home:${h.id}`), out = g?.building.exit?.(-1) ?? garageFrame(itemOf(h), P).out(-1);
      close(); await travel(out.lat, out.lon, 180 - out.bearing); return;
    }
  }
  function open() {
    if (!cfg) return;
    if (panel) return close();
    msg = null;
    panel = document.createElement('section'); panel.id = 'homesPanel'; panel.setAttribute('aria-label', 'My garages');
    document.body.appendChild(panel); panel.addEventListener('click', onPanel);
    panel.addEventListener('change', e => { if (e.target.matches('[data-lvl]')) setLevel(Number(e.target.value)); });
    renderPanel();
  }
  function close() { panel?.remove(); panel = null; }
  const onKey = e => { if (e.key === 'Escape' && panel) { close(); e.stopPropagation(); } };
  const onOpen = () => open();
  addEventListener('kr:homes', onOpen); addEventListener('keydown', onKey, true);
  const unlisten = player.on(({ what }) => { if (what === 'home' || what === 'quest' || what === 'dev') renderPanel(); });

  return {
    frame(dt) { if (disposed || !cfg) return; buildingsFrame(); placingFrame(dt); },
    open, close,
    get placing() { return !!placing; },
    check: (x, z, side) => check(x, z, side),
    network,
    // (a tow: your nearest garage with the tows perk, here — compared with the map's nearest)
    nearestTow(lat, lon) {
      let best = null;
      for (const h of here()) {
        if (!perksOf(cfg, h).has('tows')) continue;
        const km = metres({ lat, lon }, h.location) / 1000, g = built.get(`home:${h.id}`), it = itemOf(h);
        if (!best || km < best.km) best = { item: it, km, out: g?.building.exit?.(-1) ?? garageFrame(it, P).out(-1) };
      }
      return best;
    },
    show(on) { for (const g of built.values()) g.building.visible(on); if (!on) { close(); stopPlacing(); } },
    dispose() { disposed = true; close(); stopPlacing(); removeEventListener('kr:homes', onOpen); removeEventListener('keydown', onKey, true); unlisten(); for (const g of built.values()) g.building.dispose(); built.clear(); if (ghost) { S.world.remove(ghost); ghost.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); } },
  };
}
