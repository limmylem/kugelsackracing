// electron-builder's afterPack hook (package.json "build"): the Mac app gets an ad-hoc signature. The app isn't signed
// with an Apple Developer ID (that costs US$99 a year), and an Apple-silicon Mac won't open an app with no signature at
// all ("is damaged"); with an ad-hoc one it opens after the first-launch steps in desktop/README.md.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  console.log(`  • ad-hoc signed ${path.basename(app)}`);
};
