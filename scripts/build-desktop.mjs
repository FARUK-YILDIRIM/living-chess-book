// Builds the desktop app into dist-desktop/: the app's page in app/, and the program that opens it.
// Run with: npm run build:desktop, or npm run desktop to open it too. See ADR-0023.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { buildPage, checkContents, collectPackages } from './buildPage.mjs';
import { thirdPartyNotices } from './thirdPartyNotices.mjs';

// Paths are the repository's, wherever this is run from.
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const OUT = 'dist-desktop';
const PAGE = path.join(OUT, 'app');

fs.rmSync(OUT, { recursive: true, force: true });
const packages = new Set(await buildPage('desktop', PAGE));
checkContents(PAGE);

// Bundled whole, so that the app carries no node_modules. Electron itself is what runs it, and koffi is
// for a way of running Copilot's runtime that the app does not use.
await build({
  configFile: false,
  logLevel: 'warn',
  plugins: [collectPackages(packages)],
  ssr: { noExternal: true, external: ['electron', 'koffi'] },
  build: { ssr: 'desktop/main.ts', outDir: OUT, emptyOutDir: false, copyPublicDir: false, target: 'node24', rolldownOptions: { output: { entryFileNames: 'main.js' } } },
});

// What the packed app is called, and which file starts it.
const { name, version, description, license, homepage } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify({ name, version, description, license, homepage, author: 'Living Chess Book contributors', type: 'module', main: 'main.js', desktopName: 'living-chess-book.desktop' }, null, 2));

// The app is GPL-3.0-or-later, and its licence goes with every copy.
fs.copyFileSync('LICENSE', path.join(OUT, 'LICENSE'));
fs.writeFileSync(path.join(OUT, 'THIRD_PARTY_NOTICES.txt'), thirdPartyNotices([...packages]));
console.log(`Built ${OUT}/`);
