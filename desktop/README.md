# The Ogni Strada app (Mac and Windows)

Ogni Strada out of the browser: an app with its own icon that opens a **launcher** (the server's status, the news, a
big Play button) and then the **game in its own window**, full screen if you like. The game inside is the live game at
ognistrada.com, the same one the browser gets, so it's always the newest build: the app itself rarely needs updating.

## Download

From the repository's **Releases** page: <https://github.com/limmylem/kugelsackracing/releases/latest>

| Your computer | The file |
| --- | --- |
| Windows | `Ogni-Strada-Windows-Setup.exe` (installs it, with a desktop and Start-menu shortcut), or `Ogni-Strada-Windows-Portable.exe` (runs without installing) |
| Mac with Apple silicon (M1, M2, M3, M4…) | `Ogni-Strada-Mac-arm64.dmg` |
| Mac with an Intel chip | `Ogni-Strada-Mac-x64.dmg` |
| Linux | `Ogni-Strada-Linux.AppImage` |

Not sure which Mac? Apple menu → About This Mac: "Chip: Apple M…" is Apple silicon, "Processor: Intel" is Intel.

Direct links that always fetch the newest version:
- <https://github.com/limmylem/kugelsackracing/releases/latest/download/Ogni-Strada-Windows-Setup.exe>
- <https://github.com/limmylem/kugelsackracing/releases/latest/download/Ogni-Strada-Mac-arm64.dmg>
- <https://github.com/limmylem/kugelsackracing/releases/latest/download/Ogni-Strada-Mac-x64.dmg>

## First launch

The app isn't signed with an Apple or Microsoft developer certificate (Apple's costs US$99 a year; Windows' a few
hundred), so each system asks once whether you trust it.

**Windows:** "Windows protected your PC" → **More info** → **Run anyway**. The installer then installs it and starts it.

**Mac:** open the `.dmg` and drag **Ogni Strada** into **Applications**. The first time you open it the Mac says it
can't check the app: click **Done** (or OK), then open **System Settings → Privacy & Security**, scroll down to
"Ogni Strada was blocked…" and click **Open Anyway**, then **Open Anyway** again (your password may be asked). From then
on it opens like any other app. (On macOS 14 or older, right-click the app → **Open** → **Open** does the same.)

If the Mac says the app "is damaged", run this once in Terminal, then open it again:

```bash
xattr -dr com.apple.quarantine "/Applications/Ogni Strada.app"
```

## Using it

- **Play** opens the game. The launcher hides while you play and comes back when you close the game.
- **Online play is off for now** (since December 2026): the game runs without its server, so there's no sign-in and
  your progress is kept in the app on your computer. The launcher says so under Play.
- **Updates:** the game updates by itself: every update to the website is in the app the next time you press Play,
  the same moment it reaches browser players. When a newer version of the app itself is out, the launcher says so,
  with a download link (it asks GitHub's releases when it opens).
- **Full screen:** F11 on Windows, Ctrl+Cmd+F on Mac (or tick "Start in full screen" in the launcher).
- **Your sign-in** is kept between launches, in the app's own storage (separate from your browser's: sign in once).
- **Voice chat** asks for the microphone the first time, as the browser does.
- **Links to other sites** (the map's credits, the help pages) open in your normal browser.
- **Menu shortcuts:** Ctrl/Cmd+R reloads the game, Ctrl/Cmd+Shift+R reloads it fetching everything again, Ctrl/Cmd+L
  brings back the launcher. On Windows the menu bar shows when you press Alt.
- **Photos** saved from photo mode go to your Pictures folder, in "Ogni Strada".
- **Advanced → Game address:** point the app at a development server (`npm start` at the repository's root serves the
  game at `http://localhost:7690`) instead of the live game. **Clear the downloaded game files** empties the app's
  cache if the game looks broken after an update; the sign-in stays.

## For developers

Everything is in `desktop/`, its own small npm package (not one of the repository's workspaces):

| File | What it is |
| --- | --- |
| `main.js` | The app: the launcher and game windows, which pages open in the app and which in the browser, what the game may use (microphone, mouse lock, full screen…), the menu, the settings (`settings.json` in the app's data folder) |
| `preload.js` | The launcher page's only way to the app: status, news, play, settings |
| `launcher/` | The launcher page (`index.html`, `launcher.css`, `launcher.js`), the "can't reach the game" page, the logo and backdrop (from `press/`) |
| `build/icon.png` | The app's icon, made from the press kit's logo by `npm run icon` (`tools/make-icon.mjs`) |
| `build/after-pack.cjs` | Gives the Mac app an ad-hoc signature, without which Apple-silicon Macs won't open it |

```bash
cd desktop && npm install && npm start
```

On Linux as root (a container), add `-- --no-sandbox`. The installers are built by `.github/workflows/desktop.yml` on
GitHub's Mac, Windows and Linux machines whenever `desktop/` changes on `main` (or by hand: Actions → desktop → Run
workflow), and published as the release `launcher-v<version>`. To publish a new version of the app, raise `version` in
`desktop/package.json`; a push without a new version replaces that version's files.

Building one yourself: `npm run dist:mac` (on a Mac), `npm run dist:win` (on Windows), `npm run dist:linux`; the files
land in `desktop/dist/`.

### Later, if wanted

- **Signing** (no more first-launch warnings): an Apple Developer ID (US$99 a year) with notarization, and a Windows
  code-signing certificate. Both cost money: ask the owner first.
- **Installing a new app version by itself**: for now the launcher only says a new version is out (`launcher:update`
  in `main.js`); installing it silently (electron-updater, from these same releases) needs the app to be signed on Mac.
