// Opens the desktop app as a reader would, and checks that it works: the sample book opens and is
// read, the engine runs, the helper answers, notes last, stopping stops, and nothing is sent anywhere.
//
//   node scripts/smoke-desktop.mjs                     dist-desktop/, with Electron from node_modules
//   node scripts/smoke-desktop.mjs --packed            the app in release/desktop/, from npm run package:desktop
//   node scripts/smoke-desktop.mjs path/to/program     one installed or packed elsewhere
//   node scripts/smoke-desktop.mjs --screenshot a.png  keeps a picture of the end
//   node scripts/smoke-desktop.mjs --download          also downloads GitHub's program from npm, about 100 MB
//
// It uses a throwaway folder for the app's data. On Linux it needs a display, such as from xvfb-run.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const args = process.argv.slice(2);
const shotAt = args.indexOf('--screenshot');
const [shot] = shotAt < 0 ? [] : args.splice(shotAt, 2).slice(1);
const downloadAt = args.indexOf('--download');
const isDownloading = downloadAt >= 0;
if (isDownloading) args.splice(downloadAt, 1);
const given = args[0] === '--packed' ? packedProgram() : args[0];
const program = given ? path.resolve(given) : createRequire(import.meta.url)('electron');
const STEP_MS = 40_000;
const DOWNLOAD_MS = 300_000;
const NPM = 'registry.npmjs.org';

function packedProgram() {
  const out = path.join('release', 'desktop');
  const folder = fs.readdirSync(out).find((name) => /-unpacked$|^mac/.test(name));
  const inside = { win32: ['Living Chess Book.exe'], darwin: ['Living Chess Book.app', 'Contents', 'MacOS', 'Living Chess Book'], linux: ['living-chess-book'] }[process.platform];
  return path.join(out, folder, ...inside);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'living-chess-book-smoke-'));
const home = path.join(profile, 'home');
fs.mkdirSync(home);
const netLog = path.join(profile, 'net-log.json');

/** A certificate of this run's own, so that a stand-in can take the place of OpenAI. Null without openssl. */
function makeCertificate() {
  const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(profile, name));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=api.openai.com', '-addext', 'subjectAltName=DNS:api.openai.com', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), file: cert };
  } catch {
    return null;
  }
}

// A packaged app trusts no certificate named from outside, so there the stand-in could not be used.
const certificate = given ? null : makeCertificate();
/** Node.js takes one file of certificates, and this computer may need one of its own to reach npm. */
function trustedToo() {
  const own = process.env.NODE_EXTRA_CA_CERTS;
  if (!certificate || !own) return certificate?.file ?? own;
  const both = path.join(profile, 'trusted.pem');
  fs.writeFileSync(both, `${fs.readFileSync(own, 'utf8')}\n${certificate.cert}`);
  return both;
}
const trusted = trustedToo();

/** The requests to the stand-in, which never answers. */
const waiting = [];
const standIn = https.createServer(certificate ?? {}, (request, response) => {
  const one = { isOpen: true };
  waiting.push(one);
  request.resume();
  response.on('close', () => (one.isOpen = false));
});
await new Promise((resolve) => standIn.listen(0, '127.0.0.1', resolve));

/**
 * Chromium's own log does not see what the helper asks for, since Node.js makes those requests. They
 * are sent through this instead, which notes where they would go, and lets none out of this computer.
 */
const asked = [];
const proxy = http.createServer((request, response) => {
  asked.push(request.url);
  response.writeHead(502).end();
});
proxy.on('connect', (request, socket) => {
  asked.push(request.url.replace(/:443$/, ''));
  socket.on('error', () => {});
  if (isLettingOut && request.url === `${NPM}:443`) {
    letOut(request.url, socket);
    return;
  }
  if (!certificate || request.url !== 'api.openai.com:443') {
    socket.end('HTTP/1.1 502 Not let out\r\n\r\n');
    return;
  }
  const tunnel = net.connect(standIn.address().port, '127.0.0.1', () => {
    socket.write('HTTP/1.1 200 OK\r\n\r\n');
    tunnel.pipe(socket).pipe(tunnel);
  });
  tunnel.on('error', () => socket.destroy());
  socket.on('close', () => tunnel.destroy());
});
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));

/** Only for `--download`, and only to npm. Goes through this computer's own proxy, if it has one. */
let isLettingOut = false;
function letOut(address, socket) {
  const [host, port] = address.split(':');
  const own = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  const via = own ? new URL(own) : null;
  const tunnel = net.connect(Number(via ? via.port || 80 : port), via ? via.hostname : host, () => {
    // With a proxy, its own answer is the one the app gets.
    if (via) tunnel.write(`CONNECT ${address} HTTP/1.1\r\nHost: ${address}\r\n${via.username ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(via.username)}:${decodeURIComponent(via.password)}`).toString('base64')}\r\n` : ''}\r\n`);
    else socket.write('HTTP/1.1 200 OK\r\n\r\n');
    tunnel.pipe(socket).pipe(tunnel);
  });
  tunnel.on('error', () => socket.destroy());
  socket.on('close', () => tunnel.destroy());
}
const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
const { NO_PROXY: _a, no_proxy: _b, ...inherited } = process.env;
const environment = {
  ...inherited,
  // The helper keeps its file in the home folder, and a real one must not be touched.
  HOME: home,
  USERPROFILE: home,
  NODE_USE_ENV_PROXY: '1',
  // A made-up registration at GitHub, without which the Copilot plan is not offered.
  LIVING_CHESS_BOOK_GITHUB_CLIENT_ID: 'made-up',
  ...(trusted ? { NODE_EXTRA_CA_CERTS: trusted } : {}),
  ...Object.fromEntries(['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].map((name) => [name, proxyUrl])),
};

function open() {
  const child = spawn(
    program,
    [
      ...(given ? [] : ['.']),
      '--remote-debugging-port=0',
      `--user-data-dir=${path.join(profile, 'data')}`,
      `--log-net-log=${netLog}`,
      // Chromium's sandbox needs rights that a container and GitHub's Linux machines do not give.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ],
    { env: environment, stdio: ['ignore', 'inherit', 'pipe'] },
  );
  let errors = '';
  child.stderr.on('data', (chunk) => {
    errors += chunk;
  });
  const ended = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  return { child, ended, errors: () => errors };
}

async function until(what, check, limit = STEP_MS) {
  const start = Date.now();
  let last;
  while (Date.now() - start < limit) {
    last = await check().catch((cause) => cause);
    if (last && !(last instanceof Error)) return last;
    await wait(250);
  }
  throw new Error(`Gave up waiting for ${what}.${last instanceof Error ? ` ${last.message}` : ''}`);
}

/** Talks to the page over Chromium's own debugging protocol, which needs no package. */
async function connect() {
  const port = await until('the app to start', async () => fs.readFileSync(path.join(profile, 'data', 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const target = await until('the window', async () => {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return targets.find((one) => one.type === 'page' && one.url.startsWith('app://'));
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('The window could not be reached.'));
  });
  let id = 0;
  const waiting = new Map();
  const complaints = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)?.(message);
    else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') complaints.push(message.params.entry.text);
    else if (message.method === 'Runtime.exceptionThrown') complaints.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      waiting.set(id, (message) => (message.error ? reject(new Error(message.error.message)) : resolve(message.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send('Log.enable');
  await send('Runtime.enable');
  // The app hides the notebook in a narrow window, and the screens of GitHub's machines differ.
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 0, mobile: false });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { send, run, complaints, end: () => socket.close() };
}

/** Closes the app the way a reader does, so that a warning or a hang on the way out shows up here. */
async function close(page) {
  void page.send('Browser.close').catch(() => {});
  const code = await Promise.race([app.ended, wait(STEP_MS, 'late', { ref: false })]);
  page.end();
  if (code !== 0) throw new Error(code === 'late' ? 'The app did not close.' : `The app ended with ${code}.`);
}

const press = (page, label) => until(`the button "${label}"`, () => page.run(`(() => { const b = [...document.querySelectorAll('button')].find((one) => one.innerText.trim() === ${JSON.stringify(label)}); b?.click(); return Boolean(b); })()`));
const see = (page, text) => until(`"${text}"`, () => page.run(`document.body.innerText.includes(${JSON.stringify(text)})`));

/** Every host Chromium looked up or connected to, whatever for. */
function hostsReached() {
  const text = fs.readFileSync(netLog, 'utf8');
  const hosts = [...text.matchAll(/"(?:host|url|origin|destination)":\s*"(?:https?:\/\/)?([^"/]+)/g)].map((match) => match[1].replace(/:\d+$/, ''));
  return [...new Set(hosts)].filter((host) => /\./.test(host) && !/^(127\.|localhost)/.test(host));
}

let app;
const step = (text) => console.log(`  ok  ${text}`);
try {
  app = open();
  let page = await connect();
  await page.run(`localStorage.setItem('chess-coach.language', 'en'), true`);
  await page.send('Page.reload');
  await see(page, 'Try the sample book');
  step('the library opens');

  await press(page, 'Try the sample book');
  await see(page, 'Next: the diagram on page');
  const marks = await until('the moves on the page', () => page.run(`document.querySelectorAll('.page [class*="move"], .page button').length`));
  step(`the sample book is read, with ${marks} marks on its page`);

  await press(page, 'Engine');
  await until('the engine', () => page.run(`/depth \\d+/i.test(document.body.innerText)`));
  step('the engine runs');

  const ask = (route, init = '{}') => page.run(`fetch('/local-api/chatgpt${route}', { headers: { 'x-living-chess-book': '1' }, ...${init} }).then((reply) => reply.json())`);
  const status = await ask('/status');
  if (status.isSignedIn !== false || status.problem !== null) throw new Error(`The helper gave an odd answer: ${JSON.stringify(status)}`);
  step('the ChatGPT helper answers the app');

  await page.run(`(() => { const box = [...document.querySelectorAll('textarea')].find((one) => one.placeholder === 'Write a note'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(box, 'A note that lasts'); box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await press(page, 'Take note');
  await see(page, 'Notebook (1)');
  await wait(1000);
  if (shot) fs.writeFileSync(shot, Buffer.from((await page.send('Page.captureScreenshot')).data, 'base64'));
  if (page.complaints.length) throw new Error(`The page complained:\n${page.complaints.join('\n')}`);
  // After the look at the page's complaints, since a refusal is one.
  const refusal = await page.run(`fetch('/local-api/chatgpt/status').then((reply) => reply.status)`);
  if (refusal !== 403) throw new Error(`The helper answered a request without the app's header (${refusal}).`);
  await close(page);

  fs.rmSync(path.join(profile, 'data', 'DevToolsActivePort'), { force: true });
  const nothingAsked = () => {
    const reached = [...hostsReached(), ...asked];
    if (reached.length) throw new Error(`The app reached out to ${reached.join(', ')}.`);
  };
  nothingAsked();
  step('nothing was sent anywhere');

  // A made-up sign-in, to see what the app does with one. No request leaves this computer.
  const signIn = { subject: 's', email: null, clientId: 'c', accessToken: 'made-up', refreshToken: 'made-up', scopes: ['chatgpt.tokens.use.direct'], expiresAt: Date.now() + 86_400_000 };
  fs.writeFileSync(path.join(home, '.config', 'chess-coach', 'chatgpt-credentials.json'), JSON.stringify({ hostId: 'urn:uuid:smoke', accounts: [signIn], activeClientId: 'c' }));
  app = open();
  page = await connect();
  await see(page, 'in your notebook');
  step('the book and the note are there after a restart');
  if (!(await ask('/status')).isSignedIn) throw new Error('The helper did not see the sign-in.');
  await wait(1000);
  nothingAsked();
  step('nothing is sent on opening the app, even when signed in');

  // GitHub's program for a Copilot plan does not come with the app. See ADR-0026.
  const copilot = (route, method = 'GET') => page.run(`fetch('/local-api/copilot${route}', { method: '${method}', headers: { 'x-living-chess-book': '1' } }).then((reply) => reply.json())`);
  const onlyAsked = (host) => {
    const others = asked.filter((one) => one !== host);
    if (!asked.length || others.length) throw new Error(`The app should have asked only ${host}, and asked ${asked.join(', ') || 'no one'}.`);
    asked.length = 0;
  };
  const offer = await copilot('/status');
  if (!offer.isOffered || offer.program?.isHere !== false) throw new Error(`The GitHub Copilot plan is not offered as it should be: ${JSON.stringify(offer)}`);
  const downloaded = () =>
    until('the download', async () => {
      const { program } = await copilot('/status');
      return program.received === null && program;
    }, DOWNLOAD_MS);
  await copilot('/download', 'POST');
  const refused = await downloaded();
  if (refused.isHere || !refused.problem) throw new Error(`A download that was refused went unnoticed: ${JSON.stringify(refused)}`);
  onlyAsked(NPM);
  step("GitHub's program is asked for at npm only, and a refusal is told");

  if (isDownloading) {
    isLettingOut = true;
    await copilot('/download', 'POST');
    const start = Date.now();
    const { isHere, problem } = await downloaded();
    isLettingOut = false;
    if (!isHere) throw new Error(`GitHub's program was not downloaded: ${problem}`);
    onlyAsked(NPM);
    step(`GitHub's program is downloaded from npm, checked and unpacked, in ${Math.round((Date.now() - start) / 1000)} s`);
  } else {
    // The same package, as npm installed it for this project.
    const name = `${process.platform}-${process.arch}`;
    const installed = path.dirname(createRequire(import.meta.url).resolve(`@microsoft/copilot-sdk-${name}/package.json`));
    const folder = path.join(home, '.config', 'chess-coach', 'copilot-program');
    const { version } = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
    fs.mkdirSync(folder, { recursive: true });
    fs.symlinkSync(installed, path.join(folder, `${version}-${name}`), 'junction');
    fs.writeFileSync(path.join(folder, `${version}-${name}.complete`), '');
  }

  // Everything is refused on the way to GitHub, so this can only fail. That it got as far as asking
  // shows that GitHub's program is whole, and starts.
  fs.writeFileSync(path.join(home, '.config', 'chess-coach', 'copilot-credentials.json'), JSON.stringify({ account: { id: 'made-up', login: null, accessToken: 'made-up' } }));
  const { error } = await copilot('/models');
  if (!error) throw new Error("Copilot's runtime gave an answer that GitHub never sent.");
  onlyAsked('api.github.com');
  step("GitHub's program starts, and asks only GitHub");

  // Electron says that the page stopped waiting in one way only, which a new version could change. See W-7D41E2.
  if (certificate) {
    await page.run(`(() => { window.stop = new AbortController(); fetch('/local-api/chatgpt/read', { method: 'POST', signal: window.stop.signal, headers: { 'x-living-chess-book': '1', 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', system: 's', prompt: 'p', images: [], freeText: true }) }).catch(() => {}); return true; })()`);
    const request = await until('the helper to ask', async () => waiting[0]);
    await wait(500);
    if (!request.isOpen) throw new Error('The request to the model ended by itself.');
    await page.run(`window.stop.abort(), true`);
    await until('the request to the model to stop', async () => !request.isOpen);
    step('stopping in the page stops the request to the model');
  } else console.log(`  --  stopping was not tried, ${given ? 'as this is a packaged app' : 'as there is no openssl here'}`);
  const { program } = await copilot('/sign-out', 'POST');
  if (program.isHere || fs.existsSync(path.join(home, '.config', 'chess-coach', 'copilot-program'))) throw new Error("Signing out left GitHub's program behind.");
  step("signing out deletes GitHub's program");
  await close(page);
} catch (cause) {
  console.error(`  FAILED  ${cause.message}`);
  if (app?.errors()) console.error(app.errors().split('\n').slice(-20).join('\n'));
  process.exitCode = 1;
} finally {
  if (app && app.child.exitCode === null) app.child.kill();
  for (const server of [proxy, standIn]) {
    server.closeAllConnections();
    server.close();
  }
  await wait(500);
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  } catch (cause) {
    // Windows may hold a file a little longer, which says nothing about the app.
    console.log(`  --  ${profile} could not be deleted: ${cause.message}`);
  }
}
