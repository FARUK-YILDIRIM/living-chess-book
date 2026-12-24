// Builds the browser extension into dist-extension/ for Chrome and Edge, and dist-extension-firefox/
// for Firefox, and packs each for its store into release/. Run with: npm run build:extension.
// See ADR-0021 and ADR-0022.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPage, checkContents } from './buildPage.mjs';
import { extensionManifest, ICON_SIZES } from './extensionManifest.mjs';
import { thirdPartyNotices } from './thirdPartyNotices.mjs';

// Paths are the repository's, wherever this is run from.
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const OUT = 'dist-extension';
const OUT_FIREFOX = 'dist-extension-firefox';
const RELEASE = 'release';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const manifest = extensionManifest(version);

const packages = await buildPage('extension', OUT);

fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
fs.copyFileSync('extension/background.js', path.join(OUT, 'background.js'));
// The app is GPL-3.0-or-later, and its licence goes with every copy.
fs.copyFileSync('LICENSE', path.join(OUT, 'LICENSE'));
fs.writeFileSync(path.join(OUT, 'THIRD_PARTY_NOTICES.txt'), thirdPartyNotices(packages));

const source = await loadImage('desktop/icon.png');
fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
for (const size of ICON_SIZES) {
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(source, 0, 0, size, size);
  fs.writeFileSync(path.join(OUT, 'icons', `icon-${size}.png`), canvas.toBuffer('image/png'));
}

checkContents(OUT, ['icons', 'background.js', 'manifest.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']);

// Firefox gets the same files with its own manifest, so that what was checked above is what it ships.
fs.rmSync(OUT_FIREFOX, { recursive: true, force: true });
fs.cpSync(OUT, OUT_FIREFOX, { recursive: true, filter: (from) => path.basename(from) !== '.DS_Store' });
fs.writeFileSync(path.join(OUT_FIREFOX, 'manifest.json'), `${JSON.stringify(extensionManifest(version, 'firefox'), null, 2)}\n`);

// A store takes a zip with the manifest at its root.
fs.mkdirSync(RELEASE, { recursive: true });
for (const [dir, name] of [
  [OUT, `living-chess-book-${version}.zip`],
  [OUT_FIREFOX, `living-chess-book-firefox-${version}.zip`],
]) {
  const zip = path.resolve(RELEASE, name);
  fs.rmSync(zip, { force: true });
  try {
    execFileSync('zip', ['-qr', '-X', zip, '.', '-x', '*.DS_Store'], { cwd: dir });
    console.log(`Built ${dir}/ and ${path.relative('.', zip)}`);
  } catch (cause) {
    if (cause?.code !== 'ENOENT') throw cause;
    console.log(`Built ${dir}/. No zip tool was found, so pack that folder by hand for a store.`);
  }
}
