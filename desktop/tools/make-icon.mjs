// The app's icon (build/icon.png, 1024 × 1024): the S emblem from the press kit's logo (press/logo.png) on a dark
// rounded square. electron-builder makes the Mac (.icns) and Windows (.ico) icons from it.
//   npm run icon      (run again only if the logo changes; the result is committed)
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), desktop = path.join(here, '..');
const logo = path.join(desktop, '..', 'press', 'logo.png');
const S = 1024, pad = 104, inner = S - 2 * pad;

// the emblem only: the logo's top part (the wordmark starts at y ≈ 600 of 880), trimmed to what's drawn
const emblem = await sharp(await sharp(logo).extract({ left: 0, top: 0, width: 1280, height: 560 }).png().toBuffer())
  .trim({ threshold: 1 }).resize(inner - 40, inner - 40, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();

const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
  <defs><radialGradient id="g" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="#2a2f37"/><stop offset="1" stop-color="#0b0d10"/></radialGradient></defs>
  <rect x="${pad}" y="${pad}" width="${inner}" height="${inner}" rx="${inner * 0.225}" fill="url(#g)"/>
  <rect x="${pad + 3}" y="${pad + 3}" width="${inner - 6}" height="${inner - 6}" rx="${inner * 0.225 - 3}" fill="none" stroke="#ffffff" stroke-opacity=".12" stroke-width="6"/>
</svg>`);

await sharp(bg).composite([{ input: emblem, gravity: 'center' }]).png().toFile(path.join(desktop, 'build', 'icon.png'));
await sharp(path.join(desktop, 'build', 'icon.png')).resize(256, 256).png().toFile(path.join(desktop, 'launcher', 'icon.png'));
console.log('build/icon.png and launcher/icon.png written');
