import { app, BrowserWindow, dialog, net, protocol, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createChatGptApi } from '../server/chatgpt/helper.ts';
import { createCopilotApi } from '../server/copilot/helper.ts';
import { gitHubClientId } from '../server/copilot/registration.ts';
import { defaultCredentialDir } from '../server/chatgpt/credentials.ts';
import { answerAppRequest, type AppRequest, type LocalApi } from '../server/localApi.ts';
import { pickLanguage, translate, type Language } from '../src/app/i18n.ts';
import { APP_CSP, APP_ORIGIN, APP_SCHEME, DATA_FOLDER, fileForAddress, isAppPage, isWebLink } from './appAddress.ts';
import { setMenu } from './menu.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE_ROOT = path.join(HERE, 'app');
/** Long enough for a helper to finish what must not be cut short, and short enough not to look stuck. */
const QUIT_WAIT_MS = 5000;
/** All the app asks of the browser inside it: to keep books when space runs short, and to copy a sign-in code. */
const PERMISSIONS = ['persistent-storage', 'clipboard-sanitized-write'];

// A page served as a file has no storage of its own, and cannot start the workers the app needs.
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

// Named here, rather than after the app, so that a change of name cannot lose a reader's books.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), DATA_FOLDER));

let mainWindow: BrowserWindow | null = null;
let apis: LocalApi[] = [];

function openOutside(url: string): void {
  if (isWebLink(url)) void shell.openExternal(url).catch(() => {});
}

async function serve(request: AppRequest): Promise<Response> {
  const answer = await answerAppRequest(apis, request, APP_ORIGIN);
  if (answer) return answer;
  const file = request.method === 'GET' ? fileForAddress(request.url, PAGE_ROOT) : null;
  const found = file ? await net.fetch(pathToFileURL(file).href).catch(() => null) : null;
  if (!found?.ok) return new Response('Not found', { status: 404 });
  const headers = new Headers(found.headers);
  headers.set('content-security-policy', APP_CSP);
  headers.set('x-content-type-options', 'nosniff');
  return new Response(found.body, { status: 200, headers });
}

/** The page knows the language the reader chose. Until it has loaded, the computer's will do. */
async function pageLanguage(window: BrowserWindow): Promise<Language> {
  const chosen: unknown = await window.webContents.executeJavaScript('document.documentElement.lang').catch(() => null);
  return pickLanguage(typeof chosen === 'string' ? chosen : null, app.getLocale());
}

/** A browser asks by itself before a page with unfinished work closes. Electron only stays open. */
async function askBeforeLeaving(window: BrowserWindow, isQuitting: boolean): Promise<void> {
  const language = await pageLanguage(window);
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: translate(language, 'The book is still being prepared.'),
    detail: translate(language, 'If you close the app now, this work is lost, and starts over the next time.'),
    buttons: [translate(language, 'Keep the app open'), translate(language, 'Close anyway')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) return;
  window.destroy();
  if (isQuitting) app.quit();
}

/** A browser offers to load a page that crashed again. Here nothing would, and the window would stay empty. */
async function openPageAgain(window: BrowserWindow): Promise<void> {
  const language = pickLanguage(null, app.getLocale());
  await dialog.showMessageBox(window, {
    type: 'error',
    message: translate(language, 'The app stopped by mistake.'),
    detail: translate(language, 'Your books and notes are kept. A book that was still being prepared starts over.'),
    buttons: [translate(language, 'Open it again')],
    noLink: true,
  });
  if (!window.isDestroyed()) window.webContents.reload();
}

function createWindow(): void {
  const window = new BrowserWindow({
    title: 'Living Chess Book',
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 600,
    show: false,
    backgroundColor: '#f4f2ed',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = window;
  setMenu(pickLanguage(null, app.getLocale()), window, !app.isPackaged);
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    mainWindow = null;
  });

  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  // The window only ever shows the app, whatever is clicked on or dropped into it.
  webContents.on('will-navigate', (event) => {
    if (!isAppPage(event.url)) event.preventDefault();
  });
  webContents.on('will-attach-webview', (event) => event.preventDefault());

  let isAsking = false;
  webContents.on('will-prevent-unload', () => {
    const wasQuitting = isQuitting;
    // The window stays for now, so nothing is quitting until the reader says so.
    isQuitting = false;
    if (isAsking) return;
    isAsking = true;
    void askBeforeLeaving(window, wasQuitting).finally(() => {
      isAsking = false;
    });
  });

  webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') void openPageAgain(window);
  });

  void window.loadURL(`${APP_ORIGIN}/`);
}

let isQuitting = false;
let isReadyToQuit = false;

// Two copies would share one store of books, and each could undo what the other saved.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      // macOS keeps the app running with no window.
      if (app.isReady()) createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('before-quit', () => {
    isQuitting = true;
  });
  app.on('will-quit', (event) => {
    if (isReadyToQuit) return;
    event.preventDefault();
    const isLate = new Promise((resolve) => setTimeout(resolve, QUIT_WAIT_MS));
    void Promise.race([Promise.allSettled(apis.map((api) => api.close())), isLate]).then(() => {
      isReadyToQuit = true;
      // Not at once: until this event has ended, Electron takes itself to be quitting and ignores it.
      setImmediate(() => app.quit());
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) app.quit();
  });

  void app.whenReady().then(() => {
    const dir = defaultCredentialDir();
    // A packaged app carries it beside its own files, since a program cannot be started from inside them.
    const runtime = path.join(process.resourcesPath, 'copilot-runtime');
    apis = [
      createChatGptApi({ dir, openBrowser: openOutside }),
      createCopilotApi({
        dir,
        // Without the runtime, as in the apps for Windows and macOS, the plan is not offered. See ADR-0025.
        clientId: !app.isPackaged || existsSync(runtime) ? gitHubClientId() : '',
        appVersion: app.getVersion(),
        ...(app.isPackaged ? { packageDir: runtime } : {}),
      }),
    ];
    protocol.handle(APP_SCHEME, serve);
    // Chromium would fetch its spelling dictionaries from Google as it starts, which no reader agreed
    // to. Turning the checker off for the window alone does not stop that.
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(PERMISSIONS.includes(permission)));
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => PERMISSIONS.includes(permission));
    createWindow();
    app.on('activate', () => {
      if (!mainWindow) createWindow();
    });
  });
}
