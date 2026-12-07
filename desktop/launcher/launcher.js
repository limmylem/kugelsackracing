// The launcher page (index.html): the server's status and the news from the game's API (asked through main.js, so
// no browser rules on another address get in the way), the options, and Play.
'use strict';
const $ = id => document.getElementById(id);
const L = window.launcher;
let live = 'https://ognistrada.com', server = live;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = s => { try { return new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

async function refreshStatus() {
  const el = $('status');
  el.className = 'status checking'; $('statusText').textContent = 'Checking the server…';
  const s = await L.status();
  el.className = 'status ' + s.state;
  $('statusText').textContent = s.note ? 'Game online' : { up: 'Server online', maintenance: 'Down for maintenance', down: 'Server having trouble', offline: 'Can\'t reach the server' }[s.state] || s.state;
  $('playNote').textContent = s.state === 'up' ? (server === live ? s.note || '' : `Playing on ${server}`) : s.message || '';
}

async function refreshNews() {
  const items = await L.news();
  $('news').innerHTML = items.length
    ? items.map(i => `<article class="item ${esc(i.kind)}"><h3>${esc(i.title)}</h3><p class="when">${esc(date(i.startsAt))}${i.version ? ' · ' + esc(i.version) : ''}</p><p>${esc((i.body || '').slice(0, 400))}</p></article>`).join('')
    : '<p class="empty">No news right now. See you on the road.</p>';
}

async function start() {
  const info = await L.info();
  live = info.live; server = info.settings.server;
  $('version').textContent = 'Launcher ' + info.version;
  $('fullscreen').checked = info.settings.fullscreen;
  $('keepLauncher').checked = info.settings.keepLauncher;
  $('server').value = server;
  if (server !== live) $('advanced').open = true;
  refreshStatus(); refreshNews(); checkUpdate();
}

async function checkUpdate() {
  const u = await L.update();
  if (!u) return;
  $('updateVersion').textContent = 'version ' + u.version;
  $('updateLink').onclick = e => { e.preventDefault(); L.open(u.url); };
  $('update').hidden = false;
}

$('play').onclick = async () => {
  $('play').disabled = true; $('play').textContent = 'Starting…';
  await L.play();
  setTimeout(() => { $('play').disabled = false; $('play').textContent = 'Play'; }, 1500);
};
$('fullscreen').onchange = e => L.set({ fullscreen: e.target.checked });
$('keepLauncher').onchange = e => L.set({ keepLauncher: e.target.checked });
$('saveServer').onclick = async () => {
  const r = await L.set({ server: $('server').value });
  const msg = $('serverMsg');
  if (!r.ok) { msg.className = 'hint err'; msg.textContent = r.error; return; }
  server = ($('server').value.trim() || live).replace(/\/+$/, ''); $('server').value = server;
  msg.className = 'hint ok'; msg.textContent = 'Saved.';
  refreshStatus(); refreshNews(); checkUpdate();
}

async function checkUpdate() {
  const u = await L.update();
  if (!u) return;
  $('updateVersion').textContent = 'version ' + u.version;
  $('updateLink').onclick = e => { e.preventDefault(); L.open(u.url); };
  $('update').hidden = false;
};
$('clear').onclick = async () => {
  $('clear').disabled = true;
  await L.clear();
  $('clear').textContent = 'Cleared'; setTimeout(() => { $('clear').disabled = false; $('clear').textContent = 'Clear the downloaded game files'; }, 2000);
};
document.querySelectorAll('[data-link]').forEach(a => a.onclick = e => { e.preventDefault(); L.open(live + a.dataset.link); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && document.activeElement === document.body) $('play').click(); });
L.onGameClosed(() => refreshStatus());
setInterval(refreshStatus, 60_000);
start();
