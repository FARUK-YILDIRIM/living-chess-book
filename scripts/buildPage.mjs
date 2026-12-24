// Builds the app's page into a folder that is shipped to readers: the extension's or the desktop
// app's. Everything they have in common is here, and above all the check on what goes in.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { packageDirOf } from './thirdPartyNotices.mjs';

/** What the build itself puts in the folder. Anything else must be named by the caller. */
const BUILT = ['assets', 'engine', 'pdfjs', 'index.html', 'sample-book.pdf'];

/** A plugin that notes every package that goes into a bundle, read off the modules as they are built. */
export function collectPackages(bundled) {
  return {
    name: 'collect-packages',
    transform(_code, id) {
      const dir = packageDirOf(id);
      if (dir) bundled.add(dir);
      return null;
    },
  };
}

/** Builds the page, and returns the folders of the packages it carries. */
export async function buildPage(mode, outDir) {
  // The same assets as the web build: pdf.js's decoders and fonts, and both Stockfish builds.
  await import('./copy-pdf-assets.mjs');
  const bundled = new Set();
  const collect = collectPackages(bundled);
  await build({ mode, logLevel: 'warn', plugins: [collect], worker: { plugins: () => [collect] }, build: { outDir, emptyOutDir: true } });

  // pdf.js runs a PDF's own scripts in this sandbox, which the app never asks it to do.
  for (const file of ['quickjs-eval.js', 'quickjs-eval.wasm', 'LICENSE_QUICKJS', 'LICENSE_PDFJS_QUICKJS']) {
    fs.rmSync(path.join(outDir, 'pdfjs', 'wasm', file), { force: true });
  }
  if (![...bundled].some((dir) => dir.endsWith(`${path.sep}chess.js`))) throw new Error('No packages were seen in the bundle, so the notices would be incomplete.');
  // pdf.js's worker and Stockfish are copied as files rather than bundled, and Vite and Rolldown add
  // code of their own that is not read from a package, so these are named here.
  const copied = ['pdfjs-dist', 'stockfish', 'vite', 'rolldown'].map((name) => path.resolve('node_modules', name));
  return [...bundled, ...copied];
}

/** Everything in public/ is copied, so a book left there by mistake must stop the build. See ADR-0008. */
export function checkContents(dir, alsoAllowed = []) {
  const allowed = new Set([...BUILT, ...alsoAllowed]);
  const unexpected = fs.readdirSync(dir).filter((name) => !allowed.has(name) && name !== '.DS_Store');
  const books = fs.readdirSync(dir, { recursive: true }).filter((name) => String(name).toLowerCase().endsWith('.pdf') && name !== 'sample-book.pdf');
  if (unexpected.length || books.length) {
    console.error(`Not packed. These should not be in ${dir}: ${[...unexpected, ...books].join(', ')}`);
    process.exit(1);
  }
}
