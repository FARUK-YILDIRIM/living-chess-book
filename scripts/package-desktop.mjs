// Packs dist-desktop/ into what a reader installs, for the system and processor this runs on:
// an installer for Windows, a disk image for macOS, and an AppImage and a .deb for Linux.
//
//   npm run package:desktop                    builds the app first, then packs it into release/desktop/
//   node scripts/package-desktop.mjs --dir     only the unpacked app, for trying it
//
// Nothing is published. A build is signed only if the certificates electron-builder looks for are
// given, as docs/releasing-desktop.md describes. See ADR-0025.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, Platform } from 'electron-builder';

// Paths are the repository's, wherever this is run from.
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const APP = 'dist-desktop';
const OUT = path.join('release', 'desktop');
if (!fs.existsSync(path.join(APP, 'main.js'))) throw new Error('Run npm run build:desktop first.');

const isDirOnly = process.argv.includes('--dir');
const isSigned = Boolean(process.env.CSC_LINK || process.env.CSC_NAME);
/**
 * GitHub Copilot's runtime goes only into the Linux app. For Windows and macOS it holds a library of
 * Microsoft's whose licence does not let us pass it on. See ADR-0025.
 */
const runtime = process.platform !== 'linux' ? null : path.dirname(createRequire(import.meta.url).resolve(`@microsoft/copilot-sdk-${process.platform}-${process.arch}/package.json`));

fs.rmSync(OUT, { recursive: true, force: true });
await build({
  publish: 'never',
  targets: isDirOnly ? Platform.current().createTarget('dir') : Platform.current().createTarget(),
  config: {
    appId: 'org.livingchessbook.app',
    productName: 'Living Chess Book',
    copyright: 'Living Chess Book contributors. GPL-3.0-or-later.',
    electronVersion: JSON.parse(fs.readFileSync('node_modules/electron/package.json', 'utf8')).version,
    directories: { app: APP, output: OUT, buildResources: 'desktop' },
    // The app is bundled whole. Without this, the packages it was built with would be packed too.
    files: ['**/*', '!**/node_modules{,/**/*}', '!LICENSE', '!THIRD_PARTY_NOTICES.txt'],
    npmRebuild: false,
    // The app looks for no new versions, so it carries no address to look at.
    publish: null,
    extraResources: [
      ...(runtime ? [{ from: runtime, to: 'copilot-runtime' }, { from: 'scripts/licences/copilot-runtime.txt', to: 'COPILOT_RUNTIME_LICENCE.txt' }] : []),
      // Electron's licence and Chromium's are put there by electron-builder.
      { from: path.join(APP, 'LICENSE'), to: 'LICENSE.txt' },
      { from: path.join(APP, 'THIRD_PARTY_NOTICES.txt'), to: 'THIRD_PARTY_NOTICES.txt' },
    ],
    // What Electron allows for the sake of developers, and which would let another program run its own
    // code under this app's name.
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
    },
    artifactName: 'living-chess-book-${version}-${os}-${arch}.${ext}',
    icon: 'desktop/icon.png',
    win: { target: 'nsis' },
    // The helper left out is for updates, which this app does not make.
    nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, packElevateHelper: false, include: 'desktop/installer.nsh' },
    mac: {
      target: 'dmg',
      category: 'public.app-category.board-games',
      // A Mac with an Apple processor runs nothing that is not signed at all, so a build without a
      // certificate gets a signature that names no one.
      ...(isSigned ? { notarize: true } : { identity: '-', hardenedRuntime: false, notarize: false }),
    },
    // The default is an older one, which needs a library that Linux systems no longer come with.
    toolsets: { appimage: '1.0.3' },
    linux: {
      target: ['AppImage', 'deb'],
      executableName: 'living-chess-book',
      // The name in dist-desktop/package.json, by which Linux ties the window to its icon.
      syncDesktopName: true,
      category: 'Game;BoardGame;',
      synopsis: 'Turn a chess book PDF you own into an interactive book',
      maintainer: 'Living Chess Book <FARUK-YILDIRIM@users.noreply.github.com>',
    },
  },
});

console.log(`\nPacked into ${OUT}/. To try it: node scripts/smoke-desktop.mjs --packed`);
