// Your own garage's panel, in the garage (docs/HOMES.md): decorate it (a spot picked in the room, something from your
// box or the shop put there), style it (floor, walls, neon), level it up (more room, more spots, more car spaces and its
// perks), rename or sell it. Only in your own garages: the editors' garages on the maps stay as they are. Everything goes
// through the player service (garage/player/service.js buyDecor and the rest), which saves it; the room follows
// (garage/garage.js showHome).
//
//   openHomeUi({ scene, service, db, homeId, price(n), level })   closeHomeUi()   homeUiOpen()

import { t } from '../ui/i18n.js';
import { levelDef, maxLevel, nextLevel, perksOf, spotsOf, themeLock, homeSellValue } from './homes.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const PERKS = { sign: ['badge', 'Your name over the door'], neon: ['light', 'Neon in your colour'], tows: ['local_shipping', 'Tows bring you here'], travel: ['near_me', 'Drive here from anywhere in the region'],
  trophies: ['emoji_events', 'Your gold medals on a shelf'], turntable: ['autorenew', 'The showroom turntable'], gold: ['workspace_premium', 'Gold sign and gold neon'] };
const ROOMS = { small: 'Small workshop', medium: 'Bigger workshop', large: 'The full showroom' };
const ICONS = { toolchest: 'home_repair_service', tyres: 'tire_repair', drums: 'oil_barrel', cones: 'warning', plant: 'potted_plant', workbench: 'construction', sofa: 'weekend', fridge: 'kitchen', engine: 'settings',
  arcade: 'sports_esports', jukebox: 'music_note', trophycase: 'emoji_events', neonpillar: 'light', poster_jdm: 'image', poster_flag: 'sports_score', clock: 'schedule', pegboard: 'handyman', plates: 'pin', tv: 'tv',
  helmets: 'sports_motorsports', neon_ogni: 'fluorescent', neon_nitro: 'bolt', neon_open: 'nightlife', wing: 'flight', neon_crown: 'crown' };
const SWATCH = { concrete: '#3a3f45', checker: 'repeating-conic-gradient(#111 0 25%, #eee 0 50%) 0 0/16px 16px', epoxy_red: '#8e0f18', epoxy_blue: '#0f1d3d', diamond: 'linear-gradient(135deg,#9aa1a9,#5f666e)', carbon: 'repeating-linear-gradient(45deg,#111 0 4px,#333 4px 8px)', hex: '#101216',
  workshop: '#1e2328', brick: '#963e2c', white: '#eef0f2', stripes: 'linear-gradient(180deg,#23272c 40%,#e3121e 40% 52%,#fff 52% 56%,#1b3fa6 56% 64%,#23272c 64%)', midnight: '#0b1020', graffiti: 'linear-gradient(135deg,#ff3dbb,#2de2ff,#ffc83d)' };

const CSS = `
#homeUi { position: fixed; right: 14px; top: 76px; bottom: 14px; width: min(430px, calc(100vw - 28px)); z-index: 60; display: flex; flex-direction: column; color: #f2f4f7; font: 500 13px/1.35 Barlow, system-ui, sans-serif;
  background: linear-gradient(180deg, rgba(14,15,19,.96), rgba(9,10,12,.96)); border: 1px solid rgba(255,255,255,.1); border-radius: 16px; box-shadow: 0 20px 60px rgba(0,0,0,.55); overflow: hidden; animation: huIn .25s ease-out; }
@keyframes huIn { from { transform: translateX(30px); opacity: 0; } }
#homeUi::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: linear-gradient(90deg, #e3121e, var(--neon, #2de2ff)); }
#homeUi .hu-head { padding: 16px 18px 10px; display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; align-items: center; }
#homeUi .hu-kick { font: 800 10px "JetBrains Mono", monospace; letter-spacing: .16em; color: var(--neon, #2de2ff); text-transform: uppercase; }
#homeUi .hu-name { font: italic 900 26px/1 Saira, "Barlow Condensed", sans-serif; text-transform: uppercase; letter-spacing: .01em; display: flex; gap: 8px; align-items: center; min-width: 0; }
#homeUi .hu-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#homeUi .hu-name input { font: inherit; color: inherit; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.2); border-radius: 8px; padding: 2px 8px; width: 100%; text-transform: uppercase; }
#homeUi .hu-lv { grid-row: span 2; margin-right: 34px; display: grid; place-items: center; width: 62px; height: 62px; border-radius: 14px; background: radial-gradient(circle at 30% 25%, #ff4a36, #8e0611); box-shadow: 0 0 24px rgba(227,18,30,.45); }
#homeUi .hu-lv.gold { background: radial-gradient(circle at 30% 25%, #fff0a8, #b9831a); box-shadow: 0 0 24px rgba(255,200,61,.5); color: #2a1d00; }
#homeUi .hu-lv b { font: italic 900 28px/1 Saira, sans-serif; } #homeUi .hu-lv small { font: 800 8px "JetBrains Mono", monospace; letter-spacing: .14em; margin-top: -6px; }
#homeUi .hu-stars { color: #ffc83d; letter-spacing: 2px; font-size: 13px; }
#homeUi .hu-tabs { display: flex; gap: 4px; padding: 0 14px 10px; border-bottom: 1px solid rgba(255,255,255,.08); }
#homeUi .hu-tabs button { flex: 1; padding: 9px 6px; border-radius: 9px; border: 1px solid transparent; background: rgba(255,255,255,.04); color: #c3c8cf; font: 800 12px Barlow, sans-serif; letter-spacing: .06em; text-transform: uppercase; cursor: pointer; }
#homeUi .hu-tabs button.on { background: linear-gradient(180deg, rgba(227,18,30,.35), rgba(227,18,30,.12)); border-color: rgba(255,74,54,.6); color: #fff; }
#homeUi .hu-body { flex: 1; overflow: auto; padding: 12px 14px 16px; }
#homeUi .hu-sec { font: 800 10px "JetBrains Mono", monospace; letter-spacing: .14em; color: #8b929b; text-transform: uppercase; margin: 12px 2px 8px; display: flex; justify-content: space-between; }
#homeUi .hu-spots { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
#homeUi .hu-spot { position: relative; aspect-ratio: 1; border-radius: 10px; border: 1px dashed rgba(255,255,255,.18); background: rgba(255,255,255,.03); color: #8b929b; cursor: pointer; display: grid; place-items: center; text-align: center; padding: 4px; font: 700 9px Barlow, sans-serif; }
#homeUi .hu-spot.full { border-style: solid; border-color: rgba(255,255,255,.14); color: #f2f4f7; background: rgba(255,255,255,.06); }
#homeUi .hu-spot.on { border: 2px solid #ffc83d; box-shadow: 0 0 16px rgba(255,200,61,.35); }
#homeUi .hu-spot .ic { font-family: 'Material Symbols Outlined'; font-size: 24px; line-height: 1; display: block; width: 1em; height: 1em; overflow: hidden; margin: 0 auto 2px; white-space: nowrap; }
#homeUi .hu-spot > span { min-width: 0; overflow: hidden; }
#homeUi .hu-spot i { position: absolute; top: 3px; left: 5px; font: 800 8px "JetBrains Mono", monospace; font-style: normal; opacity: .6; }
#homeUi .hu-items { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
#homeUi .hu-item { display: grid; grid-template-columns: 34px 1fr; gap: 2px 8px; align-items: center; text-align: left; padding: 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.04); color: #f2f4f7; cursor: pointer; font: 600 12px Barlow, sans-serif; }
#homeUi .hu-item:hover:not(:disabled) { border-color: var(--neon, #2de2ff); background: rgba(45,226,255,.08); }
#homeUi .hu-item:disabled { opacity: .45; cursor: default; }
#homeUi .hu-item .ic { grid-row: span 2; width: 1em; height: 1em; overflow: hidden; white-space: nowrap; font-family: 'Material Symbols Outlined'; font-size: 26px; color: var(--neon, #2de2ff); text-align: center; }
#homeUi .hu-item small { color: #9be38f; font: 700 11px "JetBrains Mono", monospace; } #homeUi .hu-item small.lock { color: #ffb02e; } #homeUi .hu-item small.own { color: #2de2ff; }
#homeUi .hu-sw { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
#homeUi .hu-sw button { padding: 6px; border-radius: 10px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.04); color: #f2f4f7; cursor: pointer; font: 600 11px Barlow, sans-serif; text-align: left; }
#homeUi .hu-sw button.on { border: 2px solid #ffc83d; } #homeUi .hu-sw button:disabled { opacity: .45; cursor: default; }
#homeUi .hu-sw .chip { display: block; height: 34px; border-radius: 6px; margin-bottom: 5px; border: 1px solid rgba(255,255,255,.12); }
#homeUi .hu-sw small { display: block; font: 700 10px "JetBrains Mono", monospace; color: #9be38f; } #homeUi .hu-sw small.lock { color: #ffb02e; }
#homeUi .hu-ladder { display: grid; gap: 8px; }
#homeUi .hu-rung { display: grid; grid-template-columns: 44px 1fr; gap: 10px; padding: 10px; border-radius: 12px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03); }
#homeUi .hu-rung.done { border-color: rgba(93,255,106,.35); } #homeUi .hu-rung.next { border-color: #ffc83d; background: rgba(255,200,61,.07); }
#homeUi .hu-rung .n { width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center; font: italic 900 22px Saira, sans-serif; background: #22262c; }
#homeUi .hu-rung.done .n { background: #1f6b2b; } #homeUi .hu-rung.next .n { background: #ffc83d; color: #2a1d00; }
#homeUi .hu-rung ul { margin: 4px 0 0; padding: 0; list-style: none; display: grid; gap: 2px; color: #c3c8cf; font-size: 12px; }
#homeUi .hu-rung li .ic { font-family: 'Material Symbols Outlined'; font-size: 15px; vertical-align: -3px; margin-right: 4px; color: var(--neon, #2de2ff); }
#homeUi .hu-rung b { font: 800 13px Barlow, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
#homeUi .hu-btn { display: inline-flex; gap: 6px; align-items: center; justify-content: center; padding: 10px 14px; border-radius: 10px; border: 0; cursor: pointer; font: 800 13px Barlow, sans-serif; letter-spacing: .05em; text-transform: uppercase; color: #fff; background: linear-gradient(180deg, #ff4a36, #c40d18); box-shadow: 0 6px 18px rgba(227,18,30,.35); }
#homeUi .hu-btn:disabled { filter: grayscale(1); opacity: .5; cursor: default; box-shadow: none; }
#homeUi .hu-btn.ghost { background: rgba(255,255,255,.06); box-shadow: none; border: 1px solid rgba(255,255,255,.14); }
#homeUi .hu-btn.sm { padding: 6px 10px; font-size: 11px; }
#homeUi .hu-foot { padding: 10px 14px; border-top: 1px solid rgba(255,255,255,.08); display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; color: #8b929b; }
#homeUi .hu-x { overflow: hidden; white-space: nowrap; z-index: 2; position: absolute; top: 10px; right: 10px; width: 30px; height: 30px; border-radius: 8px; border: 0; background: rgba(255,255,255,.06); color: #fff; cursor: pointer; font-family: 'Material Symbols Outlined'; font-size: 18px; }
#homeUi .hu-msg { margin: 8px 0; padding: 8px 10px; border-radius: 9px; background: rgba(255,90,90,.12); color: #ffb3a8; font-size: 12px; }
#homeUi .hu-msg.ok { background: rgba(93,255,106,.1); color: #b8f5bd; }
@media (max-width: 760px) { #homeUi { top: auto; height: 58vh; left: 8px; right: 8px; width: auto; bottom: 8px; } }
`;

let el = null, S = null;
export const homeUiOpen = () => !!el;
export function closeHomeUi() {
  if (!el) return;
  el.remove(); el = null;
  S?.scene.showSpots(false); S?.scene.focus?.('overview');
  S?.unlisten?.(); S = null;
}
export function openHomeUi({ scene, service, db, homeId, price, level }) {
  closeHomeUi();
  if (!document.getElementById('homeUiCss')) { const s = document.createElement('style'); s.id = 'homeUiCss'; s.textContent = CSS; document.head.appendChild(s); }
  el = document.createElement('aside'); el.id = 'homeUi'; el.setAttribute('aria-label', 'Your garage');
  document.body.appendChild(el);
  S = { scene, service, db, cfg: db.homes, homeId, price, level, tab: 'decorate', spot: null, msg: null, renaming: false, sellArmed: false };
  S.unlisten = service.on(() => render());
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[data-name]')) { e.preventDefault(); rename(e.target.value); } if (e.key === 'Escape') { e.stopPropagation(); if (S.renaming) { S.renaming = false; render(); } else closeHomeUi(); } });
  render();
}

const home = () => S.service.profile?.homes?.find(h => h.id === S.homeId) ?? null;
const money = () => S.service.unlimited ? Infinity : S.service.profile?.money ?? 0;
async function run(p, ok) {
  const r = await p;
  S && (S.msg = r?.ok ? (ok ? { ok: true, text: ok } : null) : { ok: false, text: r?.error ?? 'That didn\'t work.' });
  render();
  return r;
}
async function rename(name) { S.renaming = false; await run(S.service.renameHome(S.homeId, name)); }

function onClick(e) {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled || !S) return;
  const [a, ...rest] = b.dataset.a.split(':'), arg = rest.join(':'), H = home();
  if (!H) return closeHomeUi();
  if (a !== 'sell') S.sellArmed = false;
  switch (a) {
    case 'close': return closeHomeUi();
    case 'tab': S.tab = arg; S.msg = null; if (arg !== 'decorate') { S.spot = null; S.scene.showSpots(false); S.scene.focus?.('overview'); } else S.scene.showSpots(true, S.spot); return render();
    case 'spot': S.spot = S.spot === arg ? null : arg; S.msg = null; S.scene.showSpots(true, S.spot); if (!S.spot) S.scene.focus?.('overview'); return render();
    case 'place': return run(S.service.placeDecor(S.homeId, S.spot, arg), 'Placed.');
    case 'buy': return run(S.service.buyDecor(arg, { homeId: S.homeId, spot: S.spot }), `${S.cfg.decor[arg]?.name ?? 'It'} bought and placed.`);
    case 'down': return run(S.service.placeDecor(S.homeId, S.spot, null), 'Back in your box.');
    case 'theme': { const [kind, id] = arg.split('.'); return run(S.service.setHomeTheme(S.homeId, { [kind]: id })); }
    case 'buytheme': { const [kind, id] = arg.split('.'); return run(S.service.buyTheme(kind, id).then(r => r.ok ? S.service.setHomeTheme(S.homeId, { [kind]: id }) : r), `${S.cfg.themes[kind][id].name} is yours.`); }
    case 'upgrade': return run(S.service.upgradeHome(S.homeId), 'Levelled up!').then(r => { if (r?.ok) S.scene.showSpots(S.tab === 'decorate', S.spot); });
    case 'rename': S.renaming = true; render(); el.querySelector('input[data-name]')?.focus(); return;
    case 'sell': if (!S.sellArmed) { S.sellArmed = true; return render(); } return run(S.service.sellHome(S.homeId)).then(r => { if (r?.ok) { closeHomeUi(); dispatchEvent(new CustomEvent('kr:home-sold')); } });
  }
}

function render() {
  if (!el || !S) return;
  const H = home();
  if (!H) { closeHomeUi(); return; }
  const cfg = S.cfg, L = levelDef(cfg, H.level), perks = perksOf(cfg, H), gold = perks.has('gold'), neon = cfg.themes.neon[H.theme.neon]?.colour ?? '#2de2ff';
  el.style.setProperty('--neon', neon);
  const stars = '★'.repeat(H.level) + '☆'.repeat(maxLevel(cfg) - H.level);
  el.innerHTML = `<button class="hu-x" data-a="close" title="${esc(t('homes.close'))}" aria-label="${esc(t('homes.close'))}">${'close'}</button>
    <div class="hu-head"><div class="hu-kick">${esc(t('homes.yours'))} · ${esc(ROOMS[L.room] ?? '')}</div><div class="hu-lv ${gold ? 'gold' : ''}"><small>${esc(t('homes.level'))}</small><b>${H.level}</b></div>
      <div class="hu-name">${S.renaming ? `<input data-name maxlength="${cfg.nameMax ?? 22}" value="${esc(H.name)}" aria-label="${esc(t('homes.nameLabel'))}">` : `<span>${esc(H.name)}</span><button class="hu-btn ghost sm" data-a="rename" title="${esc(t('homes.rename'))}">${esc(t('homes.rename'))}</button>`}</div>
      <div class="hu-stars" aria-label="${esc(t('homes.levelOf', { n: H.level, max: maxLevel(cfg) }))}">${stars}</div></div>
    <nav class="hu-tabs">${[['decorate', t('homes.tab.decorate')], ['style', t('homes.tab.style')], ['upgrade', t('homes.tab.upgrade')]].map(([id, n]) => `<button class="${S.tab === id ? 'on' : ''}" data-a="tab:${id}">${n}</button>`).join('')}</nav>
    <div class="hu-body">${S.msg ? `<div class="hu-msg ${S.msg.ok ? 'ok' : ''}">${esc(S.msg.text)}</div>` : ''}${S.tab === 'decorate' ? decorate(H) : S.tab === 'style' ? style(H) : upgrade(H)}</div>
    <div class="hu-foot"><span>${esc(t('homes.dressed', { n: Object.keys(H.decor).length, of: spotsOf(cfg, H).length, cars: L.cars }))}</span>
      <button class="hu-btn ghost sm" data-a="sell">${esc(S.sellArmed ? t('homes.sellConfirm', { price: S.price(homeSellValue(cfg, H)) }) : t('homes.sell'))}</button></div>`;
  if (S.tab === 'decorate') S.scene.showSpots(true, S.spot);
}

function decorate(H) {
  const cfg = S.cfg, spots = spotsOf(cfg, H), box = S.service.profile.decor?.box ?? {};
  const card = s => { const id = H.decor[s.id], d = id && cfg.decor[id]; return `<button class="hu-spot ${d ? 'full' : ''} ${S.spot === s.id ? 'on' : ''}" data-a="spot:${s.id}" title="${esc(d?.name ?? t(s.kind === 'wall' ? 'homes.emptyWall' : 'homes.emptyFloor'))}"><i>${s.id.toUpperCase()}</i>${d ? `<span><span class="ic">${ICONS[id] ?? 'category'}</span>${esc(d.name)}</span>` : `<span><span class="ic" style="opacity:.5">${s.kind === 'wall' ? 'wallpaper' : 'add'}</span>${esc(t(s.kind === 'wall' ? 'homes.wall' : 'homes.floor'))}</span>`}</button>`; void 0; };
  let out = `<div class="hu-sec"><span>${esc(t('homes.floorSpots'))}</span><span>${spots.filter(s => s.kind === 'floor').length}</span></div><div class="hu-spots">${spots.filter(s => s.kind === 'floor').map(card).join('')}</div>
    <div class="hu-sec"><span>${esc(t('homes.wallSpots'))}</span><span>${spots.filter(s => s.kind === 'wall').length}</span></div><div class="hu-spots">${spots.filter(s => s.kind === 'wall').map(card).join('')}</div>`;
  const s = spots.find(x => x.id === S.spot);
  if (!s) return out + `<div class="hu-sec"><span>${esc(t('homes.pickSpot'))}</span></div>`;
  const here = H.decor[s.id], items = Object.entries(cfg.decor).filter(([, d]) => d.kind === s.kind);
  const owned = items.filter(([id]) => box[id] > 0);
  out += `<div class="hu-sec"><span>${s.id.toUpperCase()} · ${esc(t(s.kind === 'wall' ? 'homes.onWall' : 'homes.onFloor'))}</span>${here ? `<button class="hu-btn ghost sm" data-a="down">${esc(t('homes.takeDown'))}</button>` : ''}</div>`;
  if (owned.length) out += `<div class="hu-sec"><span>${esc(t('homes.box'))}</span></div><div class="hu-items">${owned.map(([id, d]) => `<button class="hu-item" data-a="place:${id}" ${H.level < d.level ? 'disabled' : ''}><span class="ic">${ICONS[id] ?? 'category'}</span>${esc(d.name)}<small class="own">${esc(H.level < d.level ? t('homes.needsLevel', { n: d.level }) : t('homes.inBox', { n: box[id] }))}</small></button>`).join('')}</div>`;
  out += `<div class="hu-sec"><span>${esc(t('homes.shop'))}</span></div><div class="hu-items">${items.map(([id, d]) => { const lock = H.level < d.level, poor = money() < d.price; return `<button class="hu-item" data-a="buy:${id}" ${lock || poor || here === id ? 'disabled' : ''}><span class="ic">${ICONS[id] ?? 'category'}</span>${esc(d.name)}${lock ? `<small class="lock">${esc(t('homes.needsLevel', { n: d.level }))}</small>` : `<small>${esc(S.price(d.price))}</small>`}</button>`; }).join('')}</div>`;
  return out;
}

function style(H) {
  const cfg = S.cfg, owned = new Set(S.service.profile.decor?.themes ?? []);
  return [['floor', 'Floor'], ['walls', 'Walls'], ['neon', 'Neon']].map(([kind, title]) => {
    const list = Object.entries(cfg.themes[kind]);
    return `<div class="hu-sec"><span>${title}</span></div><div class="hu-sw">${list.map(([id, t]) => {
      const why = themeLock(cfg, S.service.profile, H, kind, id), on = H.theme[kind] === id, bought = !t.price || owned.has(`${kind}.${id}`);
      const levelLock = H.level < t.level || (kind === 'neon' && !perksOf(cfg, H).has('neon'));
      const act = on ? '' : !why ? `data-a="theme:${kind}.${id}"` : !bought && !levelLock ? `data-a="buytheme:${kind}.${id}"` : '';
      const chip = kind === 'neon' ? `background:#0b0c10;box-shadow:inset 0 0 0 2px ${t.colour}, 0 0 12px ${t.colour}` : `background:${SWATCH[id] ?? '#333'}`;
      return `<button class="${on ? 'on' : ''}" ${act} ${!act && !on ? 'disabled' : ''}><span class="chip" style="${chip}"></span>${esc(t.name)}<small class="${levelLock ? 'lock' : ''}">${on ? 'In use' : levelLock ? (kind === 'neon' && H.level < 2 ? 'Garage level 2' : `Garage level ${t.level}`) : bought ? 'Use' : esc(S.price(t.price))}</small></button>`;
    }).join('')}</div>`;
  }).join('');
}

function upgrade(H) {
  const cfg = S.cfg, next = nextLevel(cfg, H), lv = S.level();
  const words = (L, prev) => {
    const out = [], p = new Set(prev?.perks ?? []);
    if (!prev || L.room !== prev.room) out.push(['open_in_full', `${ROOMS[L.room]} (${cfg.rooms[L.room].width} m wide)`]);
    out.push(['dashboard_customize', `${L.spots} decoration spots`]);
    if (!prev || L.cars !== prev.cars) out.push(['garage', `${L.cars} more car space${L.cars === 1 ? '' : 's'} in your garage`]);
    for (const k of L.perks) if (!p.has(k)) out.push(PERKS[k] ?? ['star', k]);
    return out.map(([ic, t]) => `<li><span class="ic">${ic}</span>${esc(t)}</li>`).join('');
  };
  const rungs = cfg.levels.map((L, i) => { const state = L.level <= H.level ? 'done' : L.level === H.level + 1 ? 'next' : ''; return `<div class="hu-rung ${state}"><div class="n">${L.level}</div><div><b>${L.level === 1 ? 'Built' : state === 'done' ? 'Unlocked' : `${esc(S.price(L.cost))} · player level ${L.playerLevel}`}</b><ul>${words(L, cfg.levels[i - 1])}</ul></div></div>`; }).join('');
  const btn = next ? `<div style="display:flex;gap:10px;align-items:center;margin:4px 0 12px"><button class="hu-btn" data-a="upgrade" ${lv < next.playerLevel || money() < next.cost ? 'disabled' : ''}>${esc(t('homes.levelBtn', { n: next.level, price: S.price(next.cost) }))}</button><span style="color:#8b929b;font-size:12px">${lv < next.playerLevel ? `You need to be level ${next.playerLevel} (you're ${lv})` : money() < next.cost ? `${esc(S.price(next.cost - money()))} more needed` : 'More room, more spots, more perks'}</span></div>` : '<div class="hu-msg ok">As big as it gets: the full showroom.</div>';
  return btn + `<div class="hu-ladder">${rungs}</div>`;
}
