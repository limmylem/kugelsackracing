// Ogni Strada's desktop app (desktop/README.md): a launcher window — the server's status, the news, Play — and the
// game itself in its own window, the live game at ognistrada.com (the same game the browser gets, so it's always the
// newest build: nothing to update in the app when the game changes).
//
//   cd desktop && npm install && npm start          (try it; the installers are built by .github/workflows/desktop.yml)
//
// What the app does that a browser tab doesn't: its own window and icon, full screen with F11 (Mac: Ctrl+Cmd+F), no
// browser bar, sign-ins kept in its own storage, the microphone (voice chat), the mouse locked for driving, and links
// to other sites opened in the player's own browser.
'use strict';
const { app, BrowserWindow, Menu, ipcMain, net, screen, session, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const LIVE = 'https://ognistrada.com';
const LIVE_API = 'https://api.ognistrada.com/api/v1';
const PARTITION = 'persist:ognistrada';           // sign-ins, settings and the game's caches, kept between launches
const isMac = process.platform === 'darwin';

app.setName('Ogni Strada');
if (process.platform === 'win32') app.setAppUserModelId('com.ognistrada.launcher');
// The game's sounds and music start without a click first, as in an installed game
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- settings (in the app's own folder: userData/settings.json) ----------
const DEFAULTS = { server: LIVE, fullscreen: false, keepLauncher: false, bounds: null };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
function loadSettings() {
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { settings = { ...DEFAULTS }; }
  if (!validServer(settings.server)) settings.server = LIVE;
}
function saveSettings() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* not saved: defaults next time */ }
}
function validServer(s) {
  // https:// for a real server; http:// too, for a development server on this machine or the local network (npm start)
  try { return ['https:', 'http:'].includes(new URL(s).protocol); } catch { return false; }
}

// ---------- where the game is ----------
const gameUrl = () => settings.server.replace(/\/+$/, '') + '/';
const gameOrigin = () => new URL(gameUrl()).origin;
const apiBase = () => settings.server === LIVE ? LIVE_API : new URL(gameUrl()).origin + '/api/v1';
// The pages that open inside the app: the game's own address and its other addresses (api., tiles. …, as the admin
// pages); anything else is another site, opened in the player's browser.
function isGamePage(url) {
  try {
    const u = new URL(url), g = new URL(gameUrl());
    if (u.origin === g.origin) return true;
    const root = g.hostname.replace(/^www\./, '');
    return u.protocol === 'https:' && (u.hostname === root || u.hostname.endsWith('.' + root));
  } catch { return false; }
}
function openOutside(url) {
  try { const u = new URL(url); if (['https:', 'http:', 'mailto:'].includes(u.protocol)) shell.openExternal(url); } catch { /* not a link */ }
}

// ---------- the launcher window ----------
let launcher = null, game = null;
function createLauncher() {
  launcher = new BrowserWindow({
    width: 980, height: 620, minWidth: 820, minHeight: 540, show: false, resizable: true,
    title: 'Ogni Strada', backgroundColor: '#0b0d10', icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: isMac ? 'hiddenInset' : 'default', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  launcher.loadFile(path.join(__dirname, 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => launcher.show());
  launcher.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  launcher.webContents.on('will-navigate', (e, url) => { e.preventDefault(); openOutside(url); });
  launcher.on('closed', () => { launcher = null; if (!game) app.quit(); });
}

// ---------- the game window ----------
function gameSession() {
  const ses = session.fromPartition(PARTITION);
  if (ses.__ready) return ses;
  ses.__ready = true;
  // What the game may use, and only the game's own pages: the microphone (voice chat), the mouse lock, full screen,
  // copying a share link, notifications. Everything else is refused, as a careful browser would.
  const ALLOWED = new Set(['media', 'pointerLock', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'notifications', 'keyboardLock']);
  ses.setPermissionRequestHandler((wc, permission, done, details) => {
    const from = details?.requestingUrl || wc?.getURL() || '';
    if (!isGamePage(from) || !ALLOWED.has(permission)) return done(false);
    if (permission === 'media') return done(!(details.mediaTypes || []).includes('video')); // the microphone only
    done(true);
  });
  ses.setPermissionCheckHandler((wc, permission, origin, details) =>
    isGamePage(origin || wc?.getURL() || '') && ALLOWED.has(permission) && !(permission === 'media' && details?.mediaType !== 'audio'));
  // A photo saved from photo mode goes straight to the Pictures folder (or Downloads), as the browser would
  ses.on('will-download', (_e, item) => {
    const name = item.getFilename(), image = /\.(png|jpe?g|webp)$/i.test(name);
    const dir = app.getPath(image ? 'pictures' : 'downloads');
    item.setSavePath(uniquePath(path.join(dir, image ? 'Ogni Strada' : '', name)));
  });
  return ses;
}
function uniquePath(p) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (!fs.existsSync(p)) return p;
  const { dir, name, ext } = path.parse(p);
  for (let i = 2; ; i++) { const q = path.join(dir, `${name} (${i})${ext}`); if (!fs.existsSync(q)) return q; }
}

// The rules for every window the game opens (and the game's own): links to the game's own pages open in a new app
// window, other sites in the player's browser; a page never leaves the game's addresses.
const childWindow = { autoHideMenuBar: true, backgroundColor: '#0b0d10', icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false } };
function guard(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (isGamePage(url) || /^blob:|^data:image\//.test(url)) return { action: 'allow', overrideBrowserWindowOptions: childWindow };
    openOutside(url); return { action: 'deny' };
  });
  wc.on('did-create-window', w => guard(w.webContents));
  wc.on('will-navigate', (e, url) => { if (!isGamePage(url)) { e.preventDefault(); openOutside(url); } });
  wc.on('will-redirect', (e, url) => { if (e.isMainFrame !== false && !isGamePage(url)) { e.preventDefault(); openOutside(url); } });
}

// The window where it was last time, unless that screen isn't there any more
function onScreen(b) {
  if (!b || b.x == null || b.y == null) return false;
  return screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 20 && b.y < a.y + a.height - 100; });
}

function openGame() {
  if (game) { if (game.isMinimized()) game.restore(); game.focus(); return; }
  const b = settings.bounds, place = onScreen(b);
  game = new BrowserWindow({
    width: place ? b.width : 1600, height: place ? b.height : 900, x: place ? b.x : undefined, y: place ? b.y : undefined, minWidth: 960, minHeight: 600,
    show: false, title: 'Ogni Strada', backgroundColor: '#0b0d10', icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true, fullscreen: !!settings.fullscreen,
    webPreferences: {
      partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false,  // a race keeps its pace when the window is behind another
      spellcheck: false,
    },
  });
  gameSession();
  if (b?.maximized && !settings.fullscreen) game.maximize();
  game.once('ready-to-show', () => game.show());
  game.on('page-title-updated', e => e.preventDefault()); // the window keeps the game's name
  const wc = game.webContents;
  guard(wc);
  // No connection: a page that says so, with a button to try again
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3: a navigation replaced by another
    game.loadFile(path.join(__dirname, 'launcher', 'offline.html'), { query: { url: url || gameUrl(), why: desc } });
  });
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return;
    dialog.showMessageBox(game, { type: 'warning', buttons: ['Reload', 'Close'], defaultId: 0, message: 'The game stopped unexpectedly.', detail: `(${d.reason})` })
      .then(r => { if (!game) return; if (r.response === 0) game.loadURL(gameUrl()); else game.close(); });
  });
  const remember = () => {
    if (!game || game.isFullScreen() || game.isMinimized()) return;
    settings.bounds = { ...(game.isMaximized() ? settings.bounds || {} : game.getBounds()), maximized: game.isMaximized() };
  };
  game.on('resize', remember); game.on('move', remember);
  game.on('close', () => { remember(); saveSettings(); });
  game.on('closed', () => {
    game = null;
    if (launcher) { launcher.show(); launcher.focus(); launcher.webContents.send('game-closed'); }
    else app.quit();
  });
  game.loadURL(gameUrl());
  if (launcher && !settings.keepLauncher) launcher.hide();
  buildMenu();
}

// ---------- the menu (hidden on Windows until Alt; its shortcuts work either way) ----------
function buildMenu() {
  const toggleFull = () => { const w = BrowserWindow.getFocusedWindow() || game; if (w) w.setFullScreen(!w.isFullScreen()); };
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Game', submenu: [
        { label: 'Play', accelerator: 'CmdOrCtrl+Enter', click: openGame },
        { label: 'Back to the Launcher', accelerator: 'CmdOrCtrl+L', click: () => { if (launcher) { launcher.show(); launcher.focus(); } else createLauncher(); } },
        { type: 'separator' },
        { label: 'Reload the Game', accelerator: 'CmdOrCtrl+R', click: () => game?.webContents.reload() },
        { label: 'Reload, Fetching Everything Again', accelerator: 'CmdOrCtrl+Shift+R', click: () => game?.webContents.reloadIgnoringCache() },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit', label: 'Quit Ogni Strada' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View', submenu: [
        { label: 'Full Screen', accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11', click: toggleFull },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'toggleDevTools', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I' },
      ],
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      { label: 'Ogni Strada Website', click: () => shell.openExternal(LIVE + '/about/') },
      { label: 'Server Status', click: () => shell.openExternal(LIVE + '/site/status.html') },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- what the launcher asks for (preload.js) ----------
async function getJson(url) {
  const r = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  let body = null; try { body = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, body };
}
ipcMain.handle('launcher:info', () => ({ version: app.getVersion(), platform: process.platform, settings: { server: settings.server, fullscreen: settings.fullscreen, keepLauncher: settings.keepLauncher }, live: LIVE, playing: !!game }));
ipcMain.handle('launcher:status', async () => {
  // (a game built with no server — tools/build-site.mjs --no-server, its site/config.js saying "server":false — plays
  // on its own: online play is off, and there's no API to ask)
  try {
    const r = await net.fetch(gameUrl() + 'site/config.js', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (r.ok && /"server"\s*:\s*false/.test(await r.text())) return { state: 'up', note: 'Online play is off for now: your progress is kept on this computer.' };
  } catch { /* the API's answer below says what's wrong */ }
  try {
    const { status, body } = await getJson(apiBase() + '/status');
    if (!body) return { state: 'down', message: `The server answered ${status}.` };
    if (body.maintenance?.on) return { state: 'maintenance', message: body.maintenance.message || 'Down for maintenance.' };
    return { state: body.ok ? 'up' : 'down', message: body.ok ? '' : 'The server is having trouble.', version: body.version };
  } catch (e) {
    return { state: 'offline', message: 'Check your internet connection, then try again.' };
  }
});
ipcMain.handle('launcher:news', async () => {
  try { const { body } = await getJson(apiBase() + '/news'); return (body?.items || []).slice(0, 6); } catch { return []; }
});
// A newer launcher on GitHub? The game itself updates on its own (it loads from the live site); only this app needs
// a download now and then. Releases are tagged launcher-v<version> (.github/workflows/desktop.yml).
const RELEASES = 'https://api.github.com/repos/limmylem/kugelsackracing/releases?per_page=30';
const newer = (a, b) => { const p = v => v.split('.').map(n => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
ipcMain.handle('launcher:update', async () => {
  try {
    const { body } = await getJson(RELEASES);
    const best = (Array.isArray(body) ? body : [])
      .filter(r => !r.draft && !r.prerelease && /^launcher-v\d+\.\d+\.\d+$/.test(r.tag_name || ''))
      .map(r => ({ version: r.tag_name.slice('launcher-v'.length), url: r.html_url }))
      .reduce((a, r) => (!a || newer(r.version, a.version) ? r : a), null);
    return best && newer(best.version, app.getVersion()) && /^https:\/\/github\.com\//.test(best.url) ? best : null;
  } catch { return null; }
});
ipcMain.handle('launcher:play', () => { openGame(); return true; });
ipcMain.handle('launcher:set', (_e, patch) => {
  if (typeof patch?.fullscreen === 'boolean') settings.fullscreen = patch.fullscreen;
  if (typeof patch?.keepLauncher === 'boolean') settings.keepLauncher = patch.keepLauncher;
  if (typeof patch?.server === 'string') {
    const s = patch.server.trim() || LIVE;
    if (!validServer(s)) return { ok: false, error: 'That isn\'t a web address (it starts with https://).' };
    settings.server = s.replace(/\/+$/, '');
  }
  saveSettings();
  return { ok: true };
});
ipcMain.handle('launcher:open', (_e, url) => openOutside(url));
ipcMain.handle('launcher:clear', async () => {
  const ses = gameSession();
  await ses.clearCache();
  await ses.clearStorageData({ storages: ['cachestorage', 'serviceworkers', 'shadercache'] });
  return true;
});

// ---------- start ----------
app.on('second-instance', () => {
  const w = game || launcher;
  if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
});
app.whenReady().then(() => {
  // Look like the browser the game is made for (Chrome), plus the app's name at the end: no "Electron" in it
  app.userAgentFallback = app.userAgentFallback.split(' ').filter(t => !/^Electron\//.test(t) && !t.endsWith('/' + app.getVersion())).join(' ') + ` OgniStradaDesktop/${app.getVersion()}`;
  loadSettings();
  buildMenu();
  createLauncher();
  // --play: straight into the game (a desktop shortcut can use it)
  if (process.argv.includes('--play')) openGame();
});
app.on('activate', () => { if (!launcher && !game) createLauncher(); else (game || launcher).show(); });
app.on('window-all-closed', () => app.quit());
// Nothing else is ever loaded in the app's windows: no webviews, no new sessions
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', e => e.preventDefault());
});
