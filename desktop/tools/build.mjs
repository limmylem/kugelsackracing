// Builds the installers (npm run dist:mac / dist:win / dist:linux; the desktop workflow runs this too).
//
// electron-builder looks for the app's dependencies up the folders, finds the repository's own package.json (the game's,
// with its workspaces) and fails on the game's packages. So the app is copied to a folder of its own outside the
// repository and built there; the installers come back to desktop/dist/.
//   node tools/build.mjs --mac|--win|--linux [more electron-builder options]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ogni-strada-build-'));
for (const f of ['package.json', 'package-lock.json', 'main.js', 'preload.js', 'launcher', 'build']) fs.cpSync(path.join(desktop, f), path.join(work, f), { recursive: true });

const out = path.join(desktop, 'dist');
const cli = path.join(desktop, 'node_modules', 'electron-builder', 'cli.js');
const r = spawnSync(process.execPath, [cli, '--projectDir', work, '--publish', 'never', `-c.directories.output=${out}`, ...process.argv.slice(2)], { stdio: 'inherit', cwd: work, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k))) });
fs.rmSync(work, { recursive: true, force: true });
process.exit(r.status ?? 1);
