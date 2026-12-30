// Packaging of the acaOS cockpit. Three artifacts under out/:
//
//   out/acaOS-win32-x64/            the application folder (npm run package)
//   out/make/squirrel.x64/          the Windows installer, Squirrel-based
//   out/make/zip/                   the portable zip of the app folder
//
// asar stays OFF on purpose: the cockpit reads the acaOS project next to it
// (config/, data/, acaBrain/...) through plain fs calls, and the packaged
// binary is pointed at the real project with ACAOS_ROOT at launch
// (acaOS.cmd). Packing the sources into an archive would buy nothing and
// complicate every read. The same three artifacts electron-forge produces,
// without forge: its current dependency tree pulls a git-hosted package
// that npm 12 refuses to fetch.
//
// Usage: node scripts/make.cjs [package|installer|zip|make]
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { packager } = require('@electron/packager');
const { createWindowsInstaller } = require('electron-winstaller');

const desktop = path.resolve(__dirname, '..');
const out = path.join(desktop, 'out');
const { version } = require(path.join(desktop, 'package.json'));

const APP_NAME = 'acaOS';

async function packageApp() {
  const paths = await packager({
    dir: desktop,
    out,
    name: APP_NAME,
    executableName: APP_NAME,
    platform: 'win32',
    arch: 'x64',
    asar: false,
    overwrite: true,
    // The app folder serves the packaged binary only: build artifacts and
    // test captures stay out. node_modules is pruned to production deps.
    ignore: [/^\/out\b/, /^\/\.ui-review\b/, /^\/tests\b/],
  });
  console.log('packaged: ' + paths.join(', '));
  return paths;
}

// electron-winstaller ships the 7-Zip build that Squirrel 2.x zips with as
// 7z-x64.exe/dll, while Squirrel looks for plain 7z.exe/dll next to itself
// and dies on "Can't load module 7z.dll" otherwise. Idempotent alias, so
// `npm run make` works on a fresh install.
function ensureSquirrelZipTools() {
  const vendor = path.join(path.dirname(require.resolve('electron-winstaller/package.json')), 'vendor');
  for (const ext of ['.exe', '.dll']) {
    const alias = path.join(vendor, '7z' + ext);
    const real = path.join(vendor, '7z-x64' + ext);
    if (fs.existsSync(real) && !fs.existsSync(alias)) fs.copyFileSync(real, alias);
  }
}

async function makeInstaller(appDirectory) {
  ensureSquirrelZipTools();
  const outputDirectory = path.join(out, 'make', 'squirrel.x64');
  await createWindowsInstaller({
    appDirectory,
    outputDirectory,
    exe: APP_NAME + '.exe',
    name: APP_NAME,
    authors: 'acaFly',
    description: 'Local acaOS cockpit: goals, vault, tasks.',
    setupExe: APP_NAME + '-Setup-' + version + '.exe',
    noMsi: true,
  });
  console.log('installer: ' + outputDirectory);
}

function makeZip(appDirectory) {
  const zipDir = path.join(out, 'make', 'zip');
  fs.mkdirSync(zipDir, { recursive: true });
  const target = path.join(zipDir, APP_NAME + '-win32-x64-' + version + '.zip');
  // PowerShell Compress-Archive: no extra dependency for a zip that only
  // has to travel, not to install.
  execFileSync('powershell.exe', [
    '-NoProfile', '-Command',
    'Compress-Archive -Force -Path ' + JSON.stringify(appDirectory + '\\*') +
    ' -DestinationPath ' + JSON.stringify(target),
  ], { stdio: 'inherit' });
  console.log('zip: ' + target);
}

async function main() {
  const step = process.argv[2] || 'make';
  if (step === 'package') return void (await packageApp());
  const paths = await packageApp();
  const appDirectory = paths[0];
  if (step === 'installer') return void (await makeInstaller(appDirectory));
  if (step === 'zip') return void makeZip(appDirectory);
  await makeInstaller(appDirectory);
  makeZip(appDirectory);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
